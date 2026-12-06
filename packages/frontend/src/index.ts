import { markRaw } from "vue";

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

  sdk.settings.addToSlot("plugins-section", {
    type: "Custom",
    name: "Discord Rich Presence",
    definition: {
      component: markRaw(SettingsPanel),
      props: { sdk },
    },
  });
};
