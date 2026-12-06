import { spawn } from "child_process";
import { accessSync, readdirSync } from "fs";
import { createConnection, type Socket } from "net";
import { platform, tmpdir } from "os";

import { decodeBase64, encodeBase64, encodePowerShellCommand } from "./base64";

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
      } catch {
        namedPipesUnsupported = true;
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

function openSocket(path: string, name: string): Promise<Transport> {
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
      socket = createConnection(path);
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }

    const timer = setTimeout(
      () => fail(new Error(`Timed out connecting to ${path}`)),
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
// Windows fallback: a tiny PowerShell process that owns the named pipe and
// relays raw bytes as base64 lines over stdin/stdout.

const BRIDGE_SOURCE = `
using System;
using System.IO.Pipes;
using System.Threading;

public static class CaidoDiscordBridge {
  public static void Run() {
    NamedPipeClientStream pipe = null;
    for (int i = 0; i < 10 && pipe == null; i++) {
      try {
        var candidate = new NamedPipeClientStream(".", "discord-ipc-" + i, PipeDirection.InOut, PipeOptions.Asynchronous);
        candidate.Connect(300);
        pipe = candidate;
      } catch { }
    }
    var output = Console.Out;
    if (pipe == null) {
      output.WriteLine("ERR Discord is not running (no discord-ipc pipe found)");
      output.Flush();
      return;
    }
    output.WriteLine("OK");
    output.Flush();

    var reader = new Thread(() => {
      var buffer = new byte[65536];
      try {
        while (true) {
          int count = pipe.Read(buffer, 0, buffer.Length);
          if (count <= 0) break;
          lock (output) {
            output.WriteLine("D " + Convert.ToBase64String(buffer, 0, count));
            output.Flush();
          }
        }
      } catch { }
      lock (output) {
        output.WriteLine("CLOSED");
        output.Flush();
      }
      Environment.Exit(0);
    });
    reader.IsBackground = true;
    reader.Start();

    string line;
    while ((line = Console.In.ReadLine()) != null) {
      try {
        var bytes = Convert.FromBase64String(line.Trim());
        pipe.Write(bytes, 0, bytes.Length);
        pipe.Flush();
      } catch {
        break;
      }
    }
    try { pipe.Dispose(); } catch { }
  }
}
`;

const BRIDGE_SCRIPT = `$ErrorActionPreference = 'Stop'
Add-Type -Language CSharp -TypeDefinition @'
${BRIDGE_SOURCE}
'@
[CaidoDiscordBridge]::Run()
`;

const BRIDGE_START_TIMEOUT_MS = 15000;
/** Longest stdout line accepted from the bridge (base64 of one 64 KiB read is ~87 KiB). */
const MAX_BRIDGE_LINE = 256 * 1024;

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

function openPowerShellBridge(): Promise<Transport> {
  return new Promise((resolve, reject) => {
    const child = spawn(powerShellPath(), [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-EncodedCommand",
      encodePowerShellCommand(BRIDGE_SCRIPT),
    ]);

    const dataListeners: Array<(bytes: Uint8Array) => void> = [];
    const closeListeners: Array<(reason: string) => void> = [];
    let settled = false;
    let closed = false;
    let pending = "";
    let stderr = "";

    const emitClose = (reason: string) => {
      if (closed) return;
      closed = true;
      for (const listener of closeListeners) listener(reason);
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // ignore
      }
      reject(new Error(message));
    };

    const timer = setTimeout(
      () => fail("Timed out starting the PowerShell bridge"),
      BRIDGE_START_TIMEOUT_MS,
    );

    const transport: Transport = {
      name: "powershell-bridge",
      pid: child.pid,
      write: (bytes) => {
        child.stdin?.write(encodeBase64(bytes) + "\n");
      },
      close: () => {
        try {
          child.stdin?.end();
        } catch {
          // ignore
        }
        try {
          child.kill();
        } catch {
          // ignore
        }
        emitClose("closed");
      },
      onData: (listener) => dataListeners.push(listener),
      onClose: (listener) => closeListeners.push(listener),
    };

    const handleLine = (line: string) => {
      if (line === "OK") {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(transport);
      } else if (line.startsWith("ERR ")) {
        fail(line.slice(4));
      } else if (line.startsWith("D ")) {
        const bytes = decodeBase64(line.slice(2));
        for (const listener of dataListeners) listener(bytes);
      } else if (line === "CLOSED") {
        emitClose("Discord closed the connection");
      }
    };

    child.stdout?.on("data", (chunk: Uint8Array | string) => {
      pending += typeof chunk === "string" ? chunk : asciiDecode(chunk);
      if (pending.length > MAX_BRIDGE_LINE && !pending.includes("\n")) {
        pending = "";
        fail("PowerShell bridge sent an oversized line");
        transport.close();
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
      fail(
        `PowerShell bridge exited (code ${String(code)})${detail ? `: ${detail}` : ""}`,
      );
      emitClose("PowerShell bridge exited");
    });
  });
}

/** stdout of the bridge is pure ASCII (base64 and keywords). */
function asciiDecode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]!);
  return out;
}
