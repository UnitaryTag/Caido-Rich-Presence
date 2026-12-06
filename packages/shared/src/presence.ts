export type PresenceSettings = {
  enabled: boolean;
  /** Discord application ID from the Discord Developer Portal. */
  clientId: string;
  /** Show which Caido page is open (Replay, HTTP History, ...). */
  showPage: boolean;
  /** Show the project name. Off by default: project names often name the target. */
  showProject: boolean;
  /** Show "elapsed" time since Caido started. */
  showElapsed: boolean;
  /** Optional fixed text shown instead of the page line. */
  customDetails: string;
  /** Image key uploaded under Rich Presence > Art Assets. */
  largeImageKey: string;
};

export const DEFAULT_SETTINGS: PresenceSettings = {
  enabled: true,
  clientId: "",
  showPage: true,
  showProject: false,
  showElapsed: true,
  customDetails: "",
  largeImageKey: "caido",
};

export type ConnectionState =
  | "disabled"
  | "missing-client-id"
  | "connecting"
  | "connected"
  | "disconnected";

export type PresenceStatus = {
  state: ConnectionState;
  /** Which transport is in use, e.g. "unix-socket", "named-pipe", "powershell-bridge". */
  transport?: string;
  /** Discord user the presence is shown on, once connected. */
  user?: string;
  lastError?: string;
};
