<script setup lang="ts">
import type { PresenceSettings, PresenceStatus } from "shared";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { loadSettings, saveSettings } from "../settings";
import type { FrontendSDK } from "../types";

const { sdk } = defineProps<{ sdk: FrontendSDK }>();

const SAVE_DELAY_MS = 400;

const settings = ref<PresenceSettings>(loadSettings(sdk));
const status = ref<PresenceStatus>({ state: "connecting" });
const saving = ref(false);

let saveTimer: number | undefined;
watch(
  settings,
  (value) => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      saving.value = true;
      await saveSettings(sdk, { ...value });
      saving.value = false;
    }, SAVE_DELAY_MS);
  },
  { deep: true },
);

const listener = sdk.backend.onEvent("presence:status", (next) => {
  status.value = next;
});

onMounted(async () => {
  const result = await sdk.backend.getStatus();
  if (result.kind === "Ok") status.value = result.value;
});
// The panel is shown both in the sidebar page and under Settings → Plugins;
// pick up changes made in the other copy. Storage listeners cannot be
// removed, so ignore them once this copy is unmounted.
let mounted = true;
sdk.storage.onChange(() => {
  if (!mounted) return;
  const next = loadSettings(sdk);
  if (JSON.stringify(next) !== JSON.stringify(settings.value)) {
    settings.value = next;
  }
});

onBeforeUnmount(() => {
  mounted = false;
  listener.stop();
});

const statusText = computed(() => {
  const s = status.value;
  switch (s.state) {
    case "disabled":
      return "Disabled";
    case "missing-client-id":
      return "No Discord application ID set. Add one under Advanced.";
    case "connecting":
      return "Connecting to Discord…";
    case "connected":
      return `Connected as ${s.user ?? "?"} (${s.transport ?? "?"})`;
    case "disconnected":
      return "Not connected. Is the Discord desktop app running? Retrying every 15 s.";
    default:
      return s.state;
  }
});

const dotClass = computed(() => {
  switch (status.value.state) {
    case "connected":
      return "bg-fill-success-strong";
    case "disconnected":
    case "missing-client-id":
      return "bg-fill-danger-strong";
    default:
      return "bg-fill-neutral";
  }
});

const reconnect = async () => {
  const result = await sdk.backend.reconnect();
  if (result.kind === "Ok") status.value = result.value;
};

const inputClass =
  "rounded border border-line-default bg-surface-subtle px-2 py-1 text-fg-default focus:border-line-focus focus:outline-none";
</script>

<template>
  <div class="flex max-w-2xl flex-col gap-3 p-4 text-fg-default">
    <h2 class="text-title">Discord Rich Presence</h2>
    <p class="text-fg-muted">
      Shows what you are doing in Caido on your Discord profile. Needs the
      Discord desktop app running on this machine.
    </p>

    <div class="flex items-center gap-2">
      <span class="size-2 shrink-0 rounded-full" :class="dotClass" />
      <span>{{ statusText }}</span>
      <button
        class="ml-auto rounded border border-line-default bg-fill-neutral-subtle px-3 py-1 hover:bg-fill-neutral-subtle-hover"
        type="button"
        @click="reconnect"
      >
        Reconnect
      </button>
    </div>
    <p
      v-if="status.lastError && status.state !== 'connected'"
      class="break-words font-mono text-caption text-fg-danger"
    >
      {{ status.lastError }}
    </p>

    <label class="flex cursor-pointer items-center gap-2">
      <input v-model="settings.enabled" type="checkbox" />
      Enabled
    </label>

    <label class="flex flex-col gap-1">
      <span>Custom details text (optional)</span>
      <input
        v-model="settings.customDetails"
        :class="inputClass"
        type="text"
        maxlength="128"
        placeholder="Replaces the current-page line"
      />
    </label>

    <label class="flex cursor-pointer items-center gap-2">
      <input v-model="settings.showPage" type="checkbox" />
      Show the current page (Replay, HTTP History, …)
    </label>
    <label class="flex cursor-pointer items-center gap-2">
      <input v-model="settings.showPageTime" type="checkbox" />
      Show time on the current page (live timer)
    </label>
    <label class="flex cursor-pointer items-center gap-2">
      <input v-model="settings.showTotalTime" type="checkbox" />
      Show total time in Caido (“2h 15m in Caido”)
    </label>

    <section class="flex flex-col gap-2 rounded border border-line-default p-3">
      <h3 class="text-body-strong">Privacy</h3>
      <p class="text-fg-muted">
        These can reveal which program you are testing. Both are off by default;
        keep them off for programs under NDA. Hosts, URLs and requests are never
        sent.
      </p>
      <label class="flex cursor-pointer items-center gap-2">
        <input v-model="settings.showProject" type="checkbox" />
        Show the project name
      </label>
      <label class="flex cursor-pointer items-center gap-2">
        <input v-model="settings.showReplayTab" type="checkbox" />
        Show the Replay tab name while on Replay (“Replay: Login bypass”)
      </label>
      <p
        v-if="settings.showProject || settings.showReplayTab"
        class="text-fg-warn"
      >
        Anyone who can see your Discord profile will see this text.
      </p>
    </section>

    <details class="flex flex-col gap-3">
      <summary class="cursor-pointer text-fg-muted">Advanced</summary>
      <div class="mt-3 flex flex-col gap-3">
        <label class="flex flex-col gap-1">
          <span>Custom Discord application ID</span>
          <input
            v-model="settings.clientId"
            :class="inputClass"
            type="text"
            inputmode="numeric"
            placeholder="Built-in Caido application"
          />
          <small class="text-fg-muted">
            Leave empty to use the plugin's built-in “Caido” application. To
            show a different name after “Playing”, create your own application
            at discord.com/developers/applications and paste its ID here.
          </small>
        </label>

        <label class="flex flex-col gap-1">
          <span>Large image key</span>
          <input
            v-model="settings.largeImageKey"
            :class="inputClass"
            type="text"
          />
          <small class="text-fg-muted">
            Name of an image uploaded under Rich Presence → Art Assets of the
            application in use. Leave empty for no image.
          </small>
        </label>
      </div>
    </details>

    <small class="text-fg-muted">
      {{ saving ? "Saving…" : "Changes save automatically." }}
    </small>
  </div>
</template>
