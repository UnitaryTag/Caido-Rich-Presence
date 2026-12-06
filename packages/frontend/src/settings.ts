import { DEFAULT_SETTINGS, type PresenceSettings } from "shared";

import type { FrontendSDK } from "./types";

type Stored = { settings?: Partial<PresenceSettings> } | undefined;

export function loadSettings(sdk: FrontendSDK): PresenceSettings {
  const stored = sdk.storage.get() as Stored;
  return { ...DEFAULT_SETTINGS, ...(stored?.settings ?? {}) };
}

export async function saveSettings(
  sdk: FrontendSDK,
  settings: PresenceSettings,
) {
  await sdk.storage.set({ settings });
}
