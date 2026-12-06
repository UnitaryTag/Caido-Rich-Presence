import { createApp, markRaw } from "vue";

import { labelForLocation, labelForPage } from "./pages";
import { loadSettings } from "./settings";
import "./styles/index.css";
import type { FrontendSDK } from "./types";
import SettingsPanel from "./views/SettingsPanel.vue";

export const init = (sdk: FrontendSDK) => {
  const pushSettings = () => {
    void sdk.backend.configure(loadSettings(sdk));
  };

  // Settings live in frontend storage; hand them to the backend at start-up
  // and whenever they change (also when changed from another window).
  pushSettings();
  sdk.storage.onChange(pushSettings);

  const initialPage = labelForLocation(window.location);
  if (initialPage !== undefined) {
    void sdk.backend.setPage(initialPage);
  }

  sdk.navigation.onPageChange((event) => {
    // Caido reports built-in pages as "Plugin" events without a route ID,
    // so the label is matched on the path as well.
    void sdk.backend.setPage(labelForPage(event));
  });

  sdk.projects.onCurrentProjectChange(() => {
    void sdk.backend.refresh();
  });

  // The Replay tab name can name an NDA target, so it only leaves the UI
  // while the user has turned "show Replay tab" on.
  const pushReplayTab = () => {
    if (!loadSettings(sdk).showReplayTab) {
      void sdk.backend.setReplayTab(undefined);
      return;
    }
    void sdk.backend.setReplayTab(sdk.replay.getCurrentSession()?.name);
  };
  pushReplayTab();
  sdk.storage.onChange(pushReplayTab);
  sdk.replay.onCurrentSessionChange(pushReplayTab);
  sdk.navigation.onPageChange(pushReplayTab);

  // Sidebar entry under "Plugins", next to other plugins' pages.
  const pagePath = "/discord-rich-presence";
  const root = document.createElement("div");
  Object.assign(root.style, {
    height: "100%",
    width: "100%",
    overflow: "auto",
  });
  root.id = "plugin--discord-rich-presence";
  createApp(SettingsPanel, { sdk }).mount(root);
  sdk.navigation.addPage(pagePath, { body: root });
  sdk.sidebar.registerItem("Discord Rich Presence", pagePath, {
    icon: "fas fa-gamepad",
  });

  sdk.settings.addToSlot("plugins-section", {
    type: "Custom",
    name: "Discord Rich Presence",
    definition: {
      component: markRaw(SettingsPanel),
      props: { sdk },
    },
  });
};
