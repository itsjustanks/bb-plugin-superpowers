import type { ExperimentalPanelTabs } from "@get-bb/plugin-sdk/app";

export function activeBrowser(state: ExperimentalPanelTabs, id: string) {
  return state.open && state.selectedKey === id
    ? state.tabs.find(tab => tab.key === id && tab.detail.kind === "browser")
    : undefined;
}

// 0.52 exposes tab actions but no panel width setter. Only use the native
// toggle beside this Browser's tab strip. A split's maximize has a different
// meaning, so leave the whole arrangement alone when there are multiple panes.
const panelSelector = 'aside[data-surface-tone="sidebar"]';
const unavailable = '[hidden],[inert],[aria-hidden="true"]';

export function browserPanel(marker: HTMLElement) {
  return marker.closest("[data-app-browser]")?.closest<HTMLElement>(panelSelector);
}

export function widthControl(panel: HTMLElement) {
  if (!panel.isConnected || panel.closest(unavailable) ||
      panel.querySelector('[aria-label="Remove split"]') ||
      panel.querySelectorAll("[data-split-pane-id]").length > 1) return;
  const bars = panel.querySelectorAll('[role="toolbar"][aria-label="Right panel views"]');
  if (bars.length !== 1) return;
  const buttons = bars[0]?.nextElementSibling?.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
  if (buttons?.length !== 1) return;
  const button = buttons[0]!;
  if (button.disabled || button.closest(unavailable) || button.getClientRects().length === 0) return;
  const label = button.getAttribute("aria-label")?.replace(/ \(.+\)$/, "");
  const pressed = button.getAttribute("aria-pressed");
  if (pressed === "false" && (label === "Full Screen" || label === "Maximize pane")) return { button, wide: false };
  if (pressed === "true" && (label === "Exit Full Screen" || label === "Restore split")) return { button, wide: true };
}

type Visit = { id: string; expanded: boolean; settled: boolean; frame?: number; waiting?: MutationObserver };
const visits = new WeakMap<HTMLElement, Visit>();

function restore(panel: HTMLElement, visit: Visit) {
  if (visits.get(panel) !== visit) return;
  if (visit.frame !== undefined) cancelAnimationFrame(visit.frame);
  // BB's Hide panel shortcut preserves the maximized state, but its toggle
  // is inert until the panel returns. Don't click hidden controls. A returning
  // Browser inherits this visit, or the next file gets its old width back.
  if (visit.expanded && panel.isConnected && panel.matches(unavailable)) {
    visit.settled = false;
    visit.waiting ??= new MutationObserver(() => {
      if (panel.matches(unavailable) || visits.get(panel) !== visit) return;
      visit.waiting?.disconnect();
      visit.frame = requestAnimationFrame(() => restore(panel, visit));
    });
    visit.waiting.observe(panel, { attributes: true, attributeFilter: ["hidden", "inert", "aria-hidden"] });
    return;
  }
  visits.delete(panel);
  const control = visit.expanded && widthControl(panel);
  if (control && control.wide) control.button.click();
}

// A URL change, React StrictMode, or switching Browser tabs can remount
// toolbar controls. Keep one visit until the panel stops showing Browser.
export function followBrowser(marker: HTMLElement, id: string, current: () => boolean) {
  const panel = browserPanel(marker);
  if (!panel) return;
  const prior = visits.get(panel);
  prior?.waiting?.disconnect();
  if (prior?.frame !== undefined) cancelAnimationFrame(prior.frame);
  const visit: Visit = { id, expanded: prior?.expanded ?? false, settled: prior?.settled ?? false };
  visits.set(panel, visit);
  // Hand ownership back on a manual layout change, even when the user
  // restores and then maximizes again before leaving Browser.
  let expanding = false;
  const manual = (event: MouseEvent) => {
    if (expanding) return;
    const button = event.target instanceof Element && event.target.closest("button[aria-pressed]");
    if (button && widthControl(panel)?.button === button) visit.expanded = false;
  };
  panel.addEventListener("click", manual, true);
  let checks = 0;
  const expand = () => {
    if (visits.get(panel) !== visit || !marker.isConnected || !current()) return;
    const control = widthControl(panel);
    if (control && !marker.closest(unavailable) && marker.getClientRects().length) {
      visit.settled = true;
      if (!control.wide) {
        visit.expanded = true;
        expanding = true;
        try { control.button.click(); } finally { expanding = false; }
      }
    } else if (++checks < 12) {
      // BB can mount the toolbar before the panel entrance transition.
      visit.frame = requestAnimationFrame(expand);
    }
  };
  if (!visit.settled) visit.frame = requestAnimationFrame(expand);
  return () => {
    panel.removeEventListener("click", manual, true);
    if (visits.get(panel) !== visit) return;
    if (visit.frame !== undefined) cancelAnimationFrame(visit.frame);
    visit.frame = requestAnimationFrame(() => restore(panel, visit));
  };
}

export function leaveBrowser(marker: HTMLElement, id: string) {
  const panel = browserPanel(marker);
  const visit = panel && visits.get(panel);
  if (panel && visit?.id === id) restore(panel, visit);
}
