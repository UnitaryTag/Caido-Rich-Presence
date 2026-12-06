import type { PresenceStatus } from "./presence";

// Events the backend emits to the frontend with `sdk.api.send(...)`.
export type Events = {
  "presence:status": (status: PresenceStatus) => void;
};
