// A target describes a browser, never a change to the chat's execution host.
export type BrowserRoute =
  | { kind: "local"; hostId: string }
  | { kind: "desktop"; hostId: string; instanceId: string; generation: string }
  | { kind: "bridge"; hostId: string; selector: string }
  | { kind: "ego"; skill: "ego-browser" };

export type BrowserChoice = { route: BrowserRoute; label: string; machine: string };
export type BrowserSession = {
  id: string; hostId: string; backend: "desktop" | "local"; createdAt: number; expiresAt: number;
};
export type BrowserHealth = {
  choices: BrowserChoice[];
  bridge: "connected" | "offline" | "disabled" | "unknown";
  automation: boolean; sessions: BrowserSession[]; chatMachine: string | null;
};
export type BrowserTarget = { projectId: string; threadId: string; environmentId: string | null };
export type SessionTarget = BrowserTarget & { session: BrowserSession };
export type BrowserRequest =
  | (BrowserTarget & { action: "health" })
  | (SessionTarget & { action: "stop" })
  | (SessionTarget & { action: "watch"; after: number });
export type BrowserFrame = { state: "ready" | "ended"; frame?: { sequence: number; data: string } };
export const BROWSER_PATH = "/browser";
export const safeId = /^[a-zA-Z0-9_][\w-]{0,159}$/;
export const safeSelector = /^(Chrome|Chromium|Edge|Brave|Firefox|Vivaldi|Opera)@[1-9]\d{0,9}-[a-z0-9]{1,24}$/i;

export function routeKey(route: BrowserRoute) {
  switch (route.kind) {
    case "local": return "local:" + route.hostId;
    case "ego": return "ego:" + route.skill;
    case "desktop": return [route.kind,route.hostId,route.instanceId,route.generation].join(":");
    case "bridge": return [route.kind,route.hostId,route.selector].join(":");
  }
}

// Only constrained, observed identifiers go into the draft. In particular,
// host labels, remote page titles, plugin errors and paths are untrusted text.
export function browserBrief(route: BrowserRoute): string {
  if (route.kind !== "ego" && !safeId.test(route.hostId)) return "";
  let request: string;
  switch (route.kind) {
    case "local":
      request = "Use BB Browser Automation for this trusted test only. Start a fresh session with `bb browser-automation open --backend local --headless --machine " + route.hostId + " --json`. Keep the page isolated from personal profiles. Show the returned preview and close your session when finished.";
      break;
    case "desktop":
      if (!safeId.test(route.instanceId) || !safeId.test(route.generation)) return "";
      request = "Use BB Browser Automation. Verify BB Desktop instance " + route.instanceId + " still has generation " + route.generation + " on " + route.hostId + ". Open a new tab with `bb browser-automation open --backend desktop --machine " + route.hostId + " --desktop " + route.instanceId + " --json`. Leave existing tabs alone. Release your session when done.";
      break;
    case "bridge":
      if (!safeSelector.test(route.selector)) return "";
      request = 'Use Browser Bridge from this BB thread only. Use `bb cua browser call <tool> <json> --host ' + route.hostId +
        '` with `"browser":"' + route.selector + '"` in every call. Keep BB approvals on. Use a fresh tab unless I named one. Stop if paused or the connection changes.';
      break;
    case "ego":
      if (route.skill !== "ego-browser") return "";
      request = "Use the installed ego-browser skill through this workspace’s configured browser host. Check access first. Use one task-owned Ego Space and finish it when done. Respect handoff, holds and tunnel settings.";
      break;
  }
  return request + "\nStop if unavailable or taken over. No other routes or desktop control. Before each click or text entry, run `bb superpowers review-browser <origin> click <control>` or `bb superpowers review-browser <origin> type <field> <public-text>` with safely quoted arguments. Wait for approval, recheck the exact target and stop on decline or change. Leave private input, key presses, selections, uploads, dialogs, form submission and state-changing navigation to me.";
}
