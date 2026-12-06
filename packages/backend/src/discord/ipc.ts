import { utf8Decode, utf8Encode } from "./base64";
import { openTransport, type Transport } from "./transports";

// Discord local RPC framing: [opcode u32 LE][length u32 LE][JSON payload]
const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

const READY_TIMEOUT_MS = 10000;
/**
 * Largest frame accepted. Real Discord frames are a few KiB; the cap stops a
 * fake "Discord" squatting on the pipe or socket from exhausting memory.
 */
const MAX_FRAME_BYTES = 1024 * 1024;

export type DiscordActivity = {
  details?: string;
  state?: string;
  timestamps?: { start?: number };
  assets?: { large_image?: string; large_text?: string };
};

type Payload = {
  cmd?: string;
  evt?: string;
  nonce?: string;
  data?: Record<string, unknown> & {
    user?: { username?: string; global_name?: string };
    message?: string;
    code?: number;
  };
  message?: string;
};

export class DiscordIpcClient {
  private transport: Transport | undefined;
  private buffer = new Uint8Array(0);
  private nonceCounter = 0;
  private closeHandlers: Array<(reason: string) => void> = [];
  private readyResolve: ((user: string) => void) | undefined;
  private readyReject: ((error: Error) => void) | undefined;

  get transportName(): string | undefined {
    return this.transport?.name;
  }

  onClose(handler: (reason: string) => void) {
    this.closeHandlers.push(handler);
  }

  /** Connects, performs the handshake and resolves with the Discord user name. */
  async connect(clientId: string): Promise<string> {
    const transport = await openTransport();
    this.transport = transport;

    transport.onData((bytes) => this.handleData(bytes));
    transport.onClose((reason) => {
      this.rejectReady(new Error(reason));
      this.transport = undefined;
      for (const handler of this.closeHandlers) handler(reason);
    });

    const ready = new Promise<string>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    const timer = setTimeout(
      () => this.rejectReady(new Error("Discord did not answer the handshake")),
      READY_TIMEOUT_MS,
    );

    this.send(OP_HANDSHAKE, { v: 1, client_id: clientId });

    try {
      return await ready;
    } catch (error) {
      this.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  setActivity(activity: DiscordActivity | undefined) {
    const pid = this.transport?.pid ?? 0;
    this.send(OP_FRAME, {
      cmd: "SET_ACTIVITY",
      args: activity === undefined ? { pid } : { pid, activity },
      nonce: this.nextNonce(),
    });
  }

  close() {
    const transport = this.transport;
    this.transport = undefined;
    if (transport === undefined) return;
    try {
      this.send(OP_CLOSE, {}, transport);
    } catch {
      // ignore
    }
    transport.close();
  }

  private nextNonce(): string {
    this.nonceCounter += 1;
    return `${Date.now()}-${this.nonceCounter}`;
  }

  private send(op: number, payload: unknown, transport = this.transport) {
    if (transport === undefined) throw new Error("Not connected to Discord");
    const body = utf8Encode(JSON.stringify(payload));
    const packet = new Uint8Array(8 + body.length);
    const view = new DataView(packet.buffer);
    view.setUint32(0, op, true);
    view.setUint32(4, body.length, true);
    packet.set(body, 8);
    transport.write(packet);
  }

  private handleData(bytes: Uint8Array) {
    const merged = new Uint8Array(this.buffer.length + bytes.length);
    merged.set(this.buffer, 0);
    merged.set(bytes, this.buffer.length);
    this.buffer = merged;

    while (this.buffer.length >= 8) {
      const view = new DataView(
        this.buffer.buffer,
        this.buffer.byteOffset,
        this.buffer.byteLength,
      );
      const op = view.getUint32(0, true);
      const length = view.getUint32(4, true);
      if (length > MAX_FRAME_BYTES) {
        this.buffer = new Uint8Array(0);
        this.rejectReady(new Error("Discord sent an oversized frame"));
        this.close();
        return;
      }
      if (this.buffer.length < 8 + length) return;

      const body = this.buffer.slice(8, 8 + length);
      this.buffer = this.buffer.slice(8 + length);

      let payload: Payload = {};
      try {
        payload = JSON.parse(utf8Decode(body)) as Payload;
      } catch {
        continue;
      }
      this.handlePacket(op, payload);
    }
  }

  private handlePacket(op: number, payload: Payload) {
    switch (op) {
      case OP_PING:
        if (this.transport) this.send(OP_PONG, payload);
        break;
      case OP_CLOSE: {
        const message =
          payload.message ??
          payload.data?.message ??
          "Discord closed the connection";
        this.rejectReady(new Error(message));
        this.close();
        break;
      }
      case OP_FRAME:
        if (payload.cmd === "DISPATCH" && payload.evt === "READY") {
          const user = payload.data?.user;
          const resolve = this.readyResolve;
          this.readyResolve = undefined;
          this.readyReject = undefined;
          resolve?.(user?.global_name ?? user?.username ?? "unknown user");
        } else if (payload.evt === "ERROR") {
          this.rejectReady(new Error(payload.data?.message ?? "Discord error"));
        }
        break;
      default:
        break;
    }
  }

  private rejectReady(error: Error) {
    const reject = this.readyReject;
    this.readyResolve = undefined;
    this.readyReject = undefined;
    reject?.(error);
  }
}
