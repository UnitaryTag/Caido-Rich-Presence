import type { DefinePluginPackageSpec } from "@caido/sdk-shared";

import type { API } from "./api";
import type { Events } from "./events";

export { type Result, ok, err } from "./result";
export type { API } from "./api";
export type { Events } from "./events";
export {
  BUILT_IN_CLIENT_ID,
  type ConnectionState,
  DEFAULT_SETTINGS,
  type PresenceSettings,
  type PresenceStatus,
} from "./presence";

export type Spec = DefinePluginPackageSpec<{
  manifestId: "discord-rich-presence";
  api: API;
  events: Events;
}>;
