// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { ExperimentalPanelTabs, ExperimentalPluginBrowserToolbarActionProps } from "@get-bb/plugin-sdk/app";
import app from "../app";
import { activeBrowser, followBrowser, widthControl } from "../lib/browser-layout";
import { browserWide } from "../lib/device-toggle";

const frames = new Map<number, FrameRequestCallback>();
let frame = 0;
function paint() {
  const updates = [...frames.values()];
  frames.clear();
  for (const cb of updates) cb(0);
}
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(++frame, cb);
    return frame;
  });
  vi.stubGlobal("cancelAnimationFrame", (frame: number) => frames.delete(frame));
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => {
  cleanup();
  frames.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

function pane(wide = false, desktop = false) {
  const panel = document.createElement("aside");
  panel.dataset.surfaceTone = "sidebar";
  panel.innerHTML = '<div role="toolbar" aria-label="Right panel views"></div><div><button></button></div>' +
    '<div data-app-browser><span></span></div>';
  document.body.append(panel);
  const marker = panel.querySelector("span")!;
  const button = panel.querySelector("button")!;
  function sync() {
    button.setAttribute("aria-pressed", String(wide));
    button.setAttribute("aria-label", desktop ? (wide ? "Exit Full Screen" : "Full Screen") + " (⌘ F)"
      : wide ? "Restore split" : "Maximize pane");
  }
  sync();
  const toggle = vi.fn(() => { wide = !wide; sync(); });
  button.addEventListener("click", toggle);
  return { panel, marker, toggle, button, wide: () => wide };
}

it.each([true, false])("expands only this Browser and restores the previous layout (desktop %s)", desktop => {
  const sibling = pane();
  const here = pane(false, desktop);
  const leave = followBrowser(here.marker, "browser", () => true);
  paint();
  expect(here.wide()).toBe(true);
  expect(sibling.toggle).not.toHaveBeenCalled();
  leave?.();
  paint();
  expect(here.wide()).toBe(false);
  expect(here.toggle).toHaveBeenCalledTimes(2);
});

it("honours a manual restore, StrictMode and toolbar remounts while navigating", () => {
  const here = pane();
  const start = () => followBrowser(here.marker, "browser", () => true)!;
  start()();
  const closeFirst = start();
  paint();
  expect(here.wide()).toBe(true);
  here.button.click();
  closeFirst();
  const closeSecond = start();
  paint();
  closeSecond();
  paint();
  expect(here.toggle).toHaveBeenCalledTimes(2);
  expect(here.wide()).toBe(false);
});

it("leaves an already expanded panel alone and cancels if selection changed before paint", () => {
  const already = pane(true);
  const stop = followBrowser(already.marker, "browser", () => true);
  const other = pane();
  followBrowser(other.marker, "browser", () => false);
  paint();
  stop?.();
  paint();
  expect(already.toggle).not.toHaveBeenCalled();
  expect(other.toggle).not.toHaveBeenCalled();
});

it.each(["split", "inert", "hidden", "ambiguous", "unknown", "disabled", "wrong state"])(
  "does not invoke a %s panel control", reason => {
    const { panel, button } = pane();
    if (reason === "split") panel.insertAdjacentHTML("beforeend", '<button aria-label="Remove split"></button>');
    if (reason === "inert") panel.setAttribute("inert", "");
    if (reason === "hidden") panel.setAttribute("aria-hidden", "true");
    if (reason === "ambiguous") button.after(button.cloneNode());
    if (reason === "unknown") button.setAttribute("aria-label", "Show chat");
    if (reason === "disabled") button.disabled = true;
    if (reason === "wrong state") button.setAttribute("aria-pressed", "true");
    expect(widthControl(panel)).toBeUndefined();
  },
);

async function toolbar(closable = true, threadId = "thr_sample", url = "about:blank",
  page: ExperimentalPluginBrowserToolbarActionProps["experimental_page"] = null) {
  const loaded = await loadPluginApp(app);
  const slot = loaded.browserToolbarActions.find(x => x.id === "browser-tools")!;
  const close = vi.fn(() => true);
  const closeTab = vi.fn(() => true);
  const state: ExperimentalPanelTabs = {
    open: true, selectedKey: "b",
    tabs: [{ key: "b", title: "Browser", closable, status: null, detail: { kind: "browser", url } },
      { key: "term", title: "Shell", closable: true, status: null, detail: { kind: "terminal", terminalId: "one" } }],
  };
  const live = { ...state };
  const getTabs = vi.fn(() => live);
  renderSlot(slot, { threadId, tabId: "b", url, isCompactViewport: false, experimental_page: page }, {
    experimental_panelTabs: state, experimental_panel: { close, closeTab, getTabs },
  });
  return { close, closeTab, live, state, getTabs };
}

it.each([
  ["thr_sample", "https://example.org/path", true, true],
  ["thr_sample", "https://example.org/path", false, false],
  ["thr_sample", "about:blank", true, false],
  ["new-thread", "https://example.org/path", true, false],
] as const)("gates workflows on a real chat and browser page, without inspecting content (%s, %s, %s)",
  async (threadId, url, supported, visible) => {
    const page = { evaluate: vi.fn(), onMessage: vi.fn() };
    await toolbar(true, threadId, url, supported ? page : null);
    const workflow = screen.queryByRole("button", { name: "Browser workflows" });
    expect(!!workflow).toBe(visible);
    if (workflow) fireEvent.click(workflow);
    expect(page.evaluate).not.toHaveBeenCalled();
    expect(page.onMessage).not.toHaveBeenCalled();
  });

it("Back keeps the tab, Close targets just the selected Browser and neither operates a terminal", async () => {
  const { close, closeTab, live, state } = await toolbar();
  const back = screen.getByRole("button", { name: "Back to chat" });
  const exit = screen.getByRole("button", { name: "Close browser tab" });
  fireEvent.click(back);
  expect(closeTab).not.toHaveBeenCalled();
  fireEvent.click(exit);
  expect(closeTab).toHaveBeenCalledWith("b");
  live.selectedKey = state.selectedKey = "term";
  expect(activeBrowser(live, "term")).toBeUndefined();
  fireEvent.click(back);
  fireEvent.click(exit);
  expect(close).toHaveBeenCalledTimes(1);
  expect(closeTab).toHaveBeenCalledTimes(1);
});

it("does not offer Close for pinned tabs and leaves the shortcut available with auto-width disabled", async () => {
  expect(browserWide.get()).toBe(true);
  browserWide.set(false);
  await toolbar(false);
  expect(screen.queryByRole("button", { name: "Close browser tab" })).toBeNull();
  expect(screen.getByRole("button", { name: "Back to chat" })).toBeTruthy();
});

it("returns to a New thread or plugin page through that surface's own controller", async () => {
  const { close, closeTab } = await toolbar(true, "new-chat-draft");
  fireEvent.click(screen.getByRole("button", { name: "Return" }));
  expect(close).toHaveBeenCalledOnce();
  expect(closeTab).not.toHaveBeenCalled();
});

it.each([true, false])("remembers the panel width through BB's native hide (return to Browser %s)", async browser => {
  const here = pane();
  const start = () => followBrowser(here.marker, "browser", () => true)!;
  const first = start();
  paint();
  here.panel.setAttribute("inert", "");
  first();
  paint();
  expect(here.toggle).toHaveBeenCalledOnce();
  here.panel.removeAttribute("inert");
  await Promise.resolve();
  const next = browser ? start() : undefined;
  paint();
  expect(here.wide()).toBe(browser);
  next?.();
  paint();
  expect(here.toggle).toHaveBeenCalledTimes(2);
  expect(here.wide()).toBe(false);
});

it("leaves a deliberate re-maximize in place", () => {
  const here = pane();
  const leave = followBrowser(here.marker, "browser", () => true);
  paint();
  here.button.click();
  here.button.click();
  leave?.();
  paint();
  expect(here.wide()).toBe(true);
  expect(here.toggle).toHaveBeenCalledTimes(3);
});
