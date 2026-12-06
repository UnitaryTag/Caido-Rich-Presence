/**
 * The plugin's own Discord application ("Caido"), so presence works right
 * after install. An application ID is public: every Discord client that shows
 * the presence can see it, so it is safe to ship.
 */
export const BUILT_IN_CLIENT_ID = "1579273187928313868";

export type PresenceSettings = {
  enabled: boolean;
  /**
   * Optional override: the ID of your own Discord application. Empty means
   * the built-in application is used.
   */
  clientId: string;
  /** Show which Caido page is open (Replay, HTTP History, ...). */
  showPage: boolean;
  /** Show the project name. Off by default: project names often name the target. */
  showProject: boolean;
  /** On the Replay page, show the open Replay tab's name. Off by default for the same reason. */
  showReplayTab: boolean;
  /** Live "elapsed" timer that restarts on every page change. */
  showPageTime: boolean;
  /** "2h 15m in Caido" on the second line, updated every minute. */
  showTotalTime: boolean;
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
  showReplayTab: false,
  showPageTime: true,
  showTotalTime: true,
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
