// Discord "details" line for each Caido page.
const CORE_PAGE_LABELS: Record<string, string> = {
  Sitemap: "Mapping the sitemap",
  Intercept: "Intercepting traffic",
  Search: "Searching traffic",
  HTTPHistory: "Browsing HTTP history",
  Websockets: "Inspecting WebSockets",
  Workflows: "Building workflows",
  Replay: "Replaying requests",
  Automate: "Running Automate",
  Projects: "Managing projects",
  Backups: "Managing backups",
  MatchReplace: "Editing Match & Replace",
  Assistant: "Talking to the Assistant",
  Environment: "Editing environment",
  Scope: "Editing scope",
  Filter: "Editing filters",
  Exports: "Exporting data",
  Findings: "Reviewing findings",
  Files: "Managing files",
  Plugins: "Browsing plugins",
  Certificate: "Setting up certificates",
  About: "Reading about Caido",
  Settings: "Tweaking settings",
};

type PageChange = { type?: string; routeId?: string; path?: string };

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z]/g, "");

/** Match the first path segment ("/http-history", "#/replay?x") to a page label. */
function labelForPath(raw: string): string | undefined {
  const firstSegment = raw.replace(/^#?\/*/, "").split(/[/?]/)[0] ?? "";
  const key = normalize(firstSegment);
  if (key === "") return undefined;
  for (const [routeId, label] of Object.entries(CORE_PAGE_LABELS)) {
    if (normalize(routeId) === key) return label;
  }
  return undefined;
}

/**
 * Label for a page-change event. The route ID is used when present, then the
 * path, because Caido does not always report built-in pages as "Core".
 */
export function labelForPage(event: PageChange): string | undefined {
  if (typeof event.routeId === "string") {
    const byRoute = CORE_PAGE_LABELS[event.routeId];
    if (byRoute !== undefined) return byRoute;
  }
  if (typeof event.path === "string") {
    const byPath = labelForPath(event.path);
    if (byPath !== undefined) return byPath;
  }
  return event.type === "Plugin" ? "Using a plugin" : undefined;
}

/**
 * Caido sends no page-change event for the page already open when the plugin
 * loads, so work it out from the URL (for example "#/http-history").
 */
export function labelForLocation(location: Location): string | undefined {
  return labelForPath(location.hash !== "" ? location.hash : location.pathname);
}
