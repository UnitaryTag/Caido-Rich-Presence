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

type PageChange =
  | { type: "Core"; routeId: string; path: string }
  | { type: "Plugin"; path: string };

export function labelForPage(event: PageChange): string {
  if (event.type === "Core") {
    return CORE_PAGE_LABELS[event.routeId] ?? `In ${event.routeId}`;
  }
  return "Using a plugin";
}
