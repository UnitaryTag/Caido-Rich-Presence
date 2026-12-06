import { spawn } from "child_process";
import { randomBytes } from "crypto";
import { accessSync, readdirSync } from "fs";
import { createConnection, type Socket } from "net";
import { platform, tmpdir } from "os";

import { encodePowerShellCommand, utf8Encode } from "./base64";
import { log } from "./log";

/** A raw byte channel to the Discord desktop client. */
export type Transport = {
  readonly name: string;
  /** Process ID Discord should tie the activity to, when known. */
  readonly pid: number | undefined;
  write(bytes: Uint8Array): void;
  close(): void;
  onData(listener: (bytes: Uint8Array) => void): void;
  onClose(listener: (reason: string) => void): void;
};

const CONNECT_TIMEOUT_MS = 2000;

/** Remembered across reconnects: once the runtime refuses named pipes, skip straight to the bridge. */
let namedPipesUnsupported = false;

export async function openTransport(): Promise<Transport> {
  if (platform() === "win32") {
    if (!namedPipesUnsupported) {
      try {
        return await openSocket("\\\\?\\pipe\\discord-ipc-0", "named-pipe");
      } catch (error) {
        namedPipesUnsupported = true;
        log(
          `direct named pipe unavailable (${String(error)}), using PowerShell bridge`,
        );
      }
    }
    return openPowerShellBridge();
  }

  const errors: string[] = [];
  for (const path of unixSocketCandidates()) {
    try {
      return await openSocket(path, "unix-socket");
    } catch (error) {
      errors.push(`${path}: ${String(error)}`);
    }
  }
  throw new Error(
    errors.length === 0
      ? "Discord is not running (no discord-ipc socket found)"
      : `Could not connect to Discord: ${errors.join("; ")}`,
  );
}

// ---------------------------------------------------------------------------
// Unix sockets / direct named pipe

function unixSocketCandidates(): string[] {
  const bases = new Set<string>();
  try {
    bases.add(tmpdir().replace(/\/$/, ""));
  } catch {
    // ignore
  }
  bases.add("/tmp");
  // XDG_RUNTIME_DIR is usually /run/user/<uid>; the runtime has no documented
  // process.env, so look at what exists there instead.
  try {
    for (const entry of readdirSync("/run/user")) {
      bases.add(`/run/user/${String(entry)}`);
    }
  } catch {
    // not Linux, or not readable
  }

  const subdirs = [
    "",
    "/app/com.discordapp.Discord", // Flatpak
    "/snap.discord", // Snap
    "/.flatpak/dev.vencord.Vesktop/xdg-run", // Vesktop
  ];

  const paths: string[] = [];
  for (const base of bases) {
    for (const sub of subdirs) {
      for (let i = 0; i < 10; i++) {
        const path = `${base}${sub}/discord-ipc-${i}`;
        try {
          accessSync(path);
          paths.push(path);
        } catch {
          // does not exist
        }
      }
    }
  }
  return paths;
}

type SocketTarget = string | { port: number; host: string };

function describe(target: SocketTarget): string {
  return typeof target === "string" ? target : `${target.host}:${target.port}`;
}

function openSocket(target: SocketTarget, name: string): Promise<Transport> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const dataListeners: Array<(bytes: Uint8Array) => void> = [];
    const closeListeners: Array<(reason: string) => void> = [];
    let closed = false;

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      reject(error instanceof Error ? error : new Error(String(error)));
    };

    const emitClose = (reason: string) => {
      if (closed) return;
      closed = true;
      for (const listener of closeListeners) listener(reason);
    };

    let socket: Socket;
    try {
      socket =
        typeof target === "string"
          ? createConnection(target)
          : createConnection(target.port, target.host);
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }

    const timer = setTimeout(
      () => fail(new Error(`Timed out connecting to ${describe(target)}`)),
      CONNECT_TIMEOUT_MS,
    );

    socket.on("error", (error: Error) => {
      if (!settled) {
        fail(error);
      } else {
        emitClose(error.message);
      }
    });
    socket.on("close", () => emitClose("Discord closed the connection"));
    socket.on("data", (data: Uint8Array) => {
      for (const listener of dataListeners) listener(new Uint8Array(data));
    });
    socket.on("connect", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        name,
        pid: currentPid(),
        write: (bytes) => {
          socket.write(bytes);
        },
        close: () => {
          try {
            socket.end();
            socket.destroy();
          } catch {
            // ignore
          }
          emitClose("closed");
        },
        onData: (listener) => dataListeners.push(listener),
        onClose: (listener) => closeListeners.push(listener),
      });
    });
  });
}

function currentPid(): number | undefined {
  const proc = (globalThis as { process?: { pid?: unknown } }).process;
  return typeof proc?.pid === "number" ? proc.pid : undefined;
}

// ---------------------------------------------------------------------------
// Windows fallback. Caido's runtime cannot open named pipes, and writes to a
// child process's stdin do not arrive, so a tiny PowerShell process owns the
// Discord pipe and relays it over a one-shot TCP listener on 127.0.0.1:
//
//   plugin --TCP (token first)--> bridge --named pipe--> Discord
//
// The bridge prints "PORT <n>" on stdout, accepts the first connection that
// starts with the random token it was given, then relays raw bytes both ways
// and exits as soon as either side closes.

const BRIDGE_SOURCE = `
using System;
using System.IO.Pipes;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

public static class CaidoDiscordBridge {
  static void Say(string line) {
    lock (typeof(CaidoDiscordBridge)) {
      Console.Out.WriteLine(line);
      Console.Out.Flush();
    }
  }

  public static void Run(string token) {
    NamedPipeClientStream pipe = null;
    for (int i = 0; i < 10 && pipe == null; i++) {
      try {
        var candidate = new NamedPipeClientStream(".", "discord-ipc-" + i, PipeDirection.InOut, PipeOptions.Asynchronous);
        candidate.Connect(300);
        pipe = candidate;
      } catch { }
    }
    if (pipe == null) {
      Say("ERR Discord is not running (no discord-ipc pipe found)");
      return;
    }

    var listener = new TcpListener(IPAddress.Loopback, 0);
    listener.Start();
    Say("PORT " + ((IPEndPoint)listener.LocalEndpoint).Port);

    TcpClient client = null;
    var deadline = DateTime.UtcNow.AddSeconds(15);
    var expected = Encoding.ASCII.GetBytes(token);
    while (client == null && DateTime.UtcNow < deadline) {
      if (!listener.Pending()) { Thread.Sleep(20); continue; }
      var candidate = listener.AcceptTcpClient();
      try {
        candidate.ReceiveTimeout = 3000;
        var stream = candidate.GetStream();
        var got = new byte[expected.Length];
        int read = 0;
        while (read < got.Length) {
          int n = stream.Read(got, read, got.Length - read);
          if (n <= 0) break;
          read += n;
        }
        int diff = read ^ expected.Length;
        for (int i = 0; i < expected.Length && i < read; i++) diff |= got[i] ^ expected[i];
        if (diff == 0) {
          candidate.ReceiveTimeout = 0;
          client = candidate;
        } else {
          candidate.Close();
        }
      } catch {
        candidate.Close();
      }
    }
    listener.Stop();
    if (client == null) {
      Say("ERR plugin did not connect to the bridge");
      return;
    }
    Say("OK");

    var net = client.GetStream();
    var fromDiscord = new Thread(() => {
      var buffer = new byte[65536];
      try {
        while (true) {
          int n = pipe.Read(buffer, 0, buffer.Length);
          if (n <= 0) break;
          net.Write(buffer, 0, n);
          net.Flush();
        }
      } catch { }
      Say("CLOSED");
      Environment.Exit(0);
    });
    fromDiscord.IsBackground = true;
    fromDiscord.Start();

    var chunk = new byte[65536];
    try {
      while (true) {
        int n = net.Read(chunk, 0, chunk.Length);
        if (n <= 0) break;
        pipe.Write(chunk, 0, n);
        pipe.Flush();
      }
    } catch { }
    Say("CLOSED");
    Environment.Exit(0);
  }
}
`;

function bridgeScript(token: string): string {
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -Language CSharp -TypeDefinition @'
${BRIDGE_SOURCE}
'@
[CaidoDiscordBridge]::Run('${token}')
`;
}

const BRIDGE_START_TIMEOUT_MS = 20000;
/** Longest stdout line accepted from the bridge; it only prints short status lines. */
const MAX_BRIDGE_LINE = 4096;

/**
 * Prefer the absolute path of Windows PowerShell so a powershell.exe planted in
 * the working directory or earlier on PATH is never picked up.
 */
function powerShellPath(): string {
  const candidates = [
    String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`,
    String.raw`C:\Windows\Sysnative\WindowsPowerShell\v1.0\powershell.exe`,
  ];
  for (const candidate of candidates) {
    try {
      accessSync(candidate);
      return candidate;
    } catch {
      // not there
    }
  }
  return "powershell.exe";
}

function randomToken(): string {
  const bytes = randomBytes(24);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

function openPowerShellBridge(): Promise<Transport> {
  return new Promise((resolve, reject) => {
    const token = randomToken();
    const exe = powerShellPath();
    log(`starting PowerShell bridge (${exe})`);
    const child = spawn(
      exe,
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-EncodedCommand",
        encodePowerShellCommand(bridgeScript(token)),
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    let settled = false;
    let pending = "";
    let stderr = "";
    let link: Transport | undefined;
    const closeListeners: Array<(reason: string) => void> = [];
    let closed = false;

    const kill = () => {
      try {
        child.kill();
      } catch {
        // ignore
      }
    };

    const emitClose = (reason: string) => {
      if (closed) return;
      closed = true;
      for (const listener of closeListeners) listener(reason);
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      link?.close();
      kill();
      reject(new Error(message));
    };

    const timer = setTimeout(
      () => fail("Timed out starting the PowerShell bridge"),
      BRIDGE_START_TIMEOUT_MS,
    );

    const connectToBridge = async (port: number) => {
      try {
        link = await openSocket(
          { port, host: "127.0.0.1" },
          "powershell-bridge",
        );
      } catch (error) {
        fail(`Could not reach the PowerShell bridge: ${String(error)}`);
        return;
      }
      link.onClose((reason) => {
        kill();
        emitClose(reason);
      });
      link.write(utf8Encode(token));
      log(`connected to bridge on port ${port}`);
    };

    const handleLine = (line: string) => {
      if (line.startsWith("PORT ")) {
        const port = Number(line.slice(5));
        if (!Number.isInteger(port) || port <= 0 || port > 65535) {
          fail(`PowerShell bridge reported a bad port: ${line}`);
          return;
        }
        void connectToBridge(port);
      } else if (line === "OK") {
        if (settled || link === undefined) return;
        settled = true;
        clearTimeout(timer);
        log(`bridge relaying to Discord (pid ${String(child.pid)})`);
        const relay = link;
        resolve({
          name: "powershell-bridge",
          pid: child.pid,
          write: (bytes) => relay.write(bytes),
          close: () => {
            relay.close();
            kill();
            emitClose("closed");
          },
          onData: (listener) => relay.onData(listener),
          onClose: (listener) => closeListeners.push(listener),
        });
      } else if (line.startsWith("ERR ")) {
        log(`bridge error: ${line.slice(4)}`);
        fail(line.slice(4));
        emitClose(line.slice(4));
      } else if (line === "CLOSED") {
        emitClose("Discord closed the connection");
      }
    };

    child.stdout?.on("data", (chunk: Uint8Array | string) => {
      pending += typeof chunk === "string" ? chunk : asciiDecode(chunk);
      if (pending.length > MAX_BRIDGE_LINE && !pending.includes("\n")) {
        pending = "";
        fail("PowerShell bridge sent an oversized line");
        return;
      }
      let index = pending.indexOf("\n");
      while (index !== -1) {
        const line = pending.slice(0, index).replace(/\r$/, "");
        pending = pending.slice(index + 1);
        if (line.length > 0) handleLine(line);
        index = pending.indexOf("\n");
      }
    });
    child.stderr?.on("data", (chunk: Uint8Array | string) => {
      stderr += typeof chunk === "string" ? chunk : asciiDecode(chunk);
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on("error", (error: Error) => {
      fail(`Could not start PowerShell: ${error.message}`);
      emitClose(error.message);
    });
    child.on("exit", (code: unknown) => {
      const detail = stderr.trim();
      if (detail !== "") log(`bridge stderr: ${detail.slice(0, 500)}`);
      fail(
        `PowerShell bridge exited (code ${String(code)})${detail ? `: ${detail}` : ""}`,
      );
      emitClose("PowerShell bridge exited");
    });
  });
}

/** stdout of the bridge is pure ASCII (status keywords and numbers). */
function asciiDecode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]!);
  return out;
}
