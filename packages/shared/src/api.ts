import type { PresenceSettings, PresenceStatus } from "./presence";
import type { Result } from "./result";

export type API = {
  /** Apply settings (stored by the frontend) and reconnect if needed. */
  configure: (settings: PresenceSettings) => Promise<Result<PresenceStatus>>;
  /** Tell the backend which Caido page the user is on. */
  setPage: (pageLabel: string | undefined) => Result<PresenceStatus>;
  /** Name of the open Replay tab; only sent while "show Replay tab" is on. */
  setReplayTab: (name: string | undefined) => Result<PresenceStatus>;
  /** Re-read the current project and send the activity again. */
  refresh: () => Promise<Result<PresenceStatus>>;
  /** Drop the connection and connect again from scratch. */
  reconnect: () => Promise<Result<PresenceStatus>>;
  getStatus: () => Result<PresenceStatus>;
};
