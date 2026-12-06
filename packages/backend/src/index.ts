import { ok, type PresenceSettings } from "shared";

import { PresenceManager } from "./presence";
import type { BackendSDK } from "./types";

export function init(sdk: BackendSDK) {
  const presence = new PresenceManager(sdk);

  sdk.api.register("configure", async (_sdk, settings: PresenceSettings) =>
    ok(await presence.configure(settings)),
  );
  sdk.api.register("setPage", (_sdk, page: string | undefined) =>
    ok(presence.setPage(page)),
  );
  sdk.api.register("setReplayTab", (_sdk, name: string | undefined) =>
    ok(presence.setReplayTab(name)),
  );
  sdk.api.register("refresh", async () => ok(await presence.refresh()));
  sdk.api.register("reconnect", async () => ok(await presence.reconnect()));
  sdk.api.register("getStatus", () => ok(presence.getStatus()));
}
