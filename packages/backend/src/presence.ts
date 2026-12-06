import {
  BUILT_IN_CLIENT_ID,
  DEFAULT_SETTINGS,
  type PresenceSettings,
  type PresenceStatus,
} from "shared";

import { type DiscordActivity, DiscordIpcClient } from "./discord/ipc";
import { setDiscordLog } from "./discord/log";
import type { BackendSDK } from "./types";

const RECONNECT_INTERVAL_MS = 15000;
/** Page label the frontend sends for the Replay page. */
const REPLAY_LABEL = "Replaying requests";
/** Discord allows about 5 activity updates per 20 s; coalesce bursts of page changes. */
const UPDATE_DEBOUNCE_MS = 1500;
/** How often the "total time in Caido" text is refreshed. */
const TOTAL_TIME_REFRESH_MS = 60_000;

export class PresenceManager {
  private settings: PresenceSettings = { ...DEFAULT_SETTINGS, enabled: false };
  private status: PresenceStatus = { state: "disabled" };
  private client: DiscordIpcClient | undefined;
  private connecting = false;
  /** Bumped on every intentional disconnect so stale close events are ignored. */
  private generation = 0;
  private page: string | undefined;
  private replayTab: string | undefined;
  private projectName: string | undefined;
  /** When the backend started, which is when Caido started. */
  private readonly startedAt = Date.now();
  /** When the current page was opened; restarts the live timer. */
  private pageStartedAt = Date.now();
  private lastSentActivity: string | undefined;
  private updateTimer: Timeout | undefined;

  constructor(private readonly sdk: BackendSDK) {
    setDiscordLog((message) =>
      sdk.console.log(`[discord-rich-presence] ${message}`),
    );
    setInterval(() => {
      void this.ensureConnected();
    }, RECONNECT_INTERVAL_MS);
    setInterval(() => {
      if (this.settings.showTotalTime) this.scheduleUpdate(true);
    }, TOTAL_TIME_REFRESH_MS);
  }

  getStatus(): PresenceStatus {
    return { ...this.status };
  }

  async configure(settings: PresenceSettings): Promise<PresenceStatus> {
    const previous = this.settings;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      // An empty override means "use the plugin's own Discord application".
      clientId: settings.clientId.trim() || BUILT_IN_CLIENT_ID,
    };

    if (!this.settings.enabled) {
      this.disconnect();
      this.setStatus({ state: "disabled" });
      return this.getStatus();
    }
    if (this.settings.clientId === "") {
      this.disconnect();
      this.setStatus({ state: "missing-client-id" });
      return this.getStatus();
    }

    if (previous.clientId !== this.settings.clientId || !previous.enabled) {
      this.disconnect();
    }
    await this.refreshProject();
    await this.ensureConnected();
    this.scheduleUpdate(true);
    return this.getStatus();
  }

  setPage(page: string | undefined): PresenceStatus {
    if (page !== this.page) {
      this.page = page;
      this.pageStartedAt = Date.now();
    }
    this.scheduleUpdate();
    return this.getStatus();
  }

  setReplayTab(name: string | undefined): PresenceStatus {
    const trimmed = name?.trim();
    this.replayTab = trimmed === "" ? undefined : trimmed;
    this.scheduleUpdate();
    return this.getStatus();
  }

  async refresh(): Promise<PresenceStatus> {
    await this.refreshProject();
    this.scheduleUpdate(true);
    return this.getStatus();
  }

  async reconnect(): Promise<PresenceStatus> {
    this.disconnect();
    await this.ensureConnected();
    this.scheduleUpdate(true);
    return this.getStatus();
  }

  private async refreshProject() {
    try {
      const project = await this.sdk.projects.getCurrent();
      this.projectName = project?.getName();
    } catch {
      this.projectName = undefined;
    }
  }

  private canConnect(): boolean {
    return this.settings.enabled && this.settings.clientId !== "";
  }

  private async ensureConnected() {
    if (!this.canConnect() || this.client !== undefined || this.connecting)
      return;

    this.connecting = true;
    const generation = this.generation;
    const client = new DiscordIpcClient();
    this.setStatus({ state: "connecting", lastError: this.status.lastError });

    try {
      const user = await client.connect(this.settings.clientId);
      if (generation !== this.generation || !this.canConnect()) {
        client.close();
        return;
      }
      this.client = client;
      this.lastSentActivity = undefined;
      client.onClose((reason) => {
        if (generation !== this.generation || this.client !== client) return;
        this.client = undefined;
        this.setStatus({ state: "disconnected", lastError: reason });
      });
      this.setStatus({
        state: "connected",
        transport: client.transportName,
        user,
      });
      this.sdk.console.log(
        `[discord-rich-presence] connected to Discord as ${user} via ${client.transportName ?? "?"}`,
      );
      this.scheduleUpdate(true);
    } catch (error) {
      if (generation === this.generation) {
        const message = error instanceof Error ? error.message : String(error);
        if (message !== this.status.lastError) {
          this.sdk.console.log(
            `[discord-rich-presence] connection failed: ${message}`,
          );
        }
        this.setStatus({ state: "disconnected", lastError: message });
      }
    } finally {
      this.connecting = false;
    }
  }

  private disconnect() {
    this.generation += 1;
    if (this.updateTimer !== undefined) {
      clearTimeout(this.updateTimer);
      this.updateTimer = undefined;
    }
    const client = this.client;
    this.client = undefined;
    this.lastSentActivity = undefined;
    if (client !== undefined) {
      try {
        client.setActivity(undefined);
      } catch {
        // ignore
      }
      client.close();
    }
  }

  private scheduleUpdate(immediate = false) {
    if (this.updateTimer !== undefined) clearTimeout(this.updateTimer);
    this.updateTimer = setTimeout(
      () => {
        this.updateTimer = undefined;
        this.pushActivity();
      },
      immediate ? 0 : UPDATE_DEBOUNCE_MS,
    );
  }

  private pushActivity() {
    const client = this.client;
    if (client === undefined) return;

    const activity = this.buildActivity();
    const serialized = JSON.stringify(activity);
    if (serialized === this.lastSentActivity) return;

    try {
      client.setActivity(activity);
      this.lastSentActivity = serialized;
      this.sdk.console.log(
        `[discord-rich-presence] presence: ${activity.details ?? "-"}${activity.state !== undefined ? ` | ${activity.state}` : ""}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setStatus({ ...this.status, lastError: message });
    }
  }

  private buildActivity(): DiscordActivity {
    const s = this.settings;
    const activity: DiscordActivity = {};

    const custom = s.customDetails.trim();
    const showsPage = custom === "" && s.showPage && this.page !== undefined;
    if (custom !== "") {
      activity.details = discordText(custom);
    } else if (showsPage) {
      const onReplay = this.page === REPLAY_LABEL;
      activity.details =
        onReplay && s.showReplayTab && this.replayTab !== undefined
          ? discordText(`Replay: ${this.replayTab}`)
          : discordText(this.page!);
    } else {
      activity.details = "Hacking with Caido";
    }

    const stateParts: string[] = [];
    if (
      s.showProject &&
      this.projectName !== undefined &&
      this.projectName !== ""
    ) {
      stateParts.push(`Project: ${this.projectName}`);
    }
    // Discord shows one live timer. It counts time on the current page; the
    // total goes in the second line as text. When no page is shown, the live
    // timer counts the total instead, so the text would only repeat it.
    if (s.showTotalTime && showsPage) {
      stateParts.push(
        `${formatDuration(Date.now() - this.startedAt)} in Caido`,
      );
    }
    if (stateParts.length > 0) {
      activity.state = discordText(stateParts.join(" · "));
    }

    if (s.showPageTime && showsPage) {
      activity.timestamps = { start: this.pageStartedAt };
    } else if (s.showPageTime || s.showTotalTime) {
      activity.timestamps = { start: this.startedAt };
    }

    const imageKey = s.largeImageKey.trim();
    if (imageKey !== "") {
      activity.assets = { large_image: imageKey, large_text: "Caido" };
    }

    return activity;
  }

  private setStatus(status: PresenceStatus) {
    this.status = status;
    this.sdk.api.send("presence:status", this.getStatus());
  }
}

/** "<1m", "12m", "2h 15m". */
function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** Discord rejects activity strings shorter than 2 or longer than 128 characters. */
function discordText(text: string): string {
  const trimmed = text.trim().slice(0, 128);
  return trimmed.length < 2 ? `${trimmed}  `.slice(0, 2) : trimmed;
}
