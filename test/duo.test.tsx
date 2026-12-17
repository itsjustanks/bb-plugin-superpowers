// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { project, thread } from "./fixtures";
import { touchQuery } from "../hooks/use-touch-layout";
import app from "../app";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function geometry(initial: boolean) {
  let touch = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    get matches() { return query === touchQuery && touch; },
    addEventListener(_name: string, fn: () => void) { if (query === touchQuery) listeners.add(fn); },
    removeEventListener(_name: string, fn: () => void) { listeners.delete(fn); },
  }));
  const updates = new Set<() => void>();
  vi.stubGlobal("ResizeObserver", class {
    constructor(readonly callback: () => void) {}
    observe(element: Element) { if (element.hasAttribute("data-room")) updates.add(this.callback); }
    unobserve() { updates.delete(this.callback); }
    disconnect() { updates.delete(this.callback); }
  });
  const rect = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const width = this.getAttribute("data-room");
    return width ? new DOMRect(0, 0, Number(width), 48) : rect.call(this);
  });
  return {
    listeners, updates,
    pointer(value: boolean) { touch = value; act(() => { for (const fn of [...listeners]) fn(); }); },
    measure() { act(() => { for (const fn of [...updates]) fn(); }); },
  };
}

type Options = {
  enabled?: boolean;
  host?: "stock" | "unrecognized" | "duplicate" | "hidden";
  count?: number;
  waiting?: boolean;
  leaf?: boolean;
  room?: number;
};

async function setup({ waiting = false, enabled = true, host = "stock", count = 3, leaf = false, room = 250 }: Options = {}) {
  const loaded = await loadPluginApp(app);
  // BB automatically picks a registered title provider and disables rename.
  expect(loaded.threadHeaderTitles).toHaveLength(0);
  const slot = loaded.threadHeaderRows[0]!;
  const Row = slot.component;
  const nativeRename = vi.fn();
  function Pane(props: React.ComponentProps<typeof Row>) {
    return <section>
      <header>
        <div>
          <div data-room={room} onDoubleClick={nativeRename}>Native title</div>
          <div>
            {host !== "unrecognized" && <div data-thread-header-workflow-actions="" hidden={host === "hidden"} />}
            {host === "duplicate" && <div data-thread-header-workflow-actions="" />}
            <div data-thread-header-pane-actions="" />
          </div>
        </div>
      </header>
      <div data-thread-header-rows=""><Row {...props} /></div>
    </section>;
  }
  const parent = thread("Checkout");
  const children = Array.from({ length: count }, (_, i) =>
    thread("Item " + i, { parentThreadId: parent.id, hasPendingInteraction: waiting && i === 2, ...(i === 1 ? { status: "active", indicator: "runtime" } : {}) }));
  const view = renderSlot({ ...slot, component: Pane },
    { threadId: leaf ? children[0]!.id : parent.id, projectId: parent.projectId, environment: null },
    { sdk: { threads: { getPluginMetadata: async () => ({ metadata: {} }) } },
      settings: { childArchiveBar: enabled, groupProviderSwitches: false },
      sidebarThreads: { status: "ready", threads: [parent, ...children], projects: [project("proj_a", "Demo")], sections: [] } });
  const pane = view.container;
  return { view, nativeRename, center: pane.querySelector<HTMLElement>("[data-room]")!,
    inline: () => pane.querySelector("[data-thread-header-workflow-actions] .sp-child-bar"),
    row: () => pane.querySelector("[data-thread-header-rows] .sp-child-bar") };
}

it("keeps BB's title and desktop toolbar through touch and mouse transitions", async () => {
  const media = geometry(false);
  const pane = await setup();
  const { center } = pane;
  const clickTitle = () => fireEvent.doubleClick(center);
  clickTitle();
  expect(pane.inline()).toBeNull();
  expect(pane.row()).toBeTruthy();
  expect(screen.getByRole("button", { name: "Archive child threads" })).toBeTruthy();
  media.pointer(true);
  expect(pane.inline()).toBeTruthy();
  expect(pane.row()).toBeNull();
  media.pointer(false);
  expect(pane.inline()).toBeNull();
  expect(pane.row()).toBeTruthy();
  expect(screen.getByText("Native title")).toBe(center);
  clickTitle();
  expect(pane.nativeRename).toHaveBeenCalledTimes(2);
  pane.view.unmount();
  expect(media.listeners.size).toBe(0);
  expect(media.updates.size).toBe(0);
});

it("opens one family picker and keeps it open while the available space changes", async () => {
  const media = geometry(true);
  const pane = await setup();
  const button = screen.getByRole("button", { name: "3 children, working" });
  expect(pane.inline()?.contains(button)).toBe(true);
  expect(screen.queryByRole("button", { name: "Archive child threads" })).toBeNull();
  fireEvent.click(button);
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getAllByRole("link")).toHaveLength(3);
  expect(within(dialog).getByRole("button", { name: "Review for archive" })).toBeTruthy();
  pane.center.dataset.room = "72";
  media.measure();
  expect(pane.row()).toBeTruthy();
  expect(screen.getByRole("dialog")).toBe(dialog);
  pane.center.dataset.room = "244";
  media.measure();
  expect(pane.inline()).toBeTruthy();
  expect(screen.getByRole("dialog")).toBe(dialog);
});

it.each(["unrecognized", "duplicate", "hidden"] as const)("falls back to the row for a %s header", async host => {
  geometry(true);
  const pane = await setup({ host });
  expect(pane.inline()).toBeNull();
  expect(pane.row()).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "3 children" })).toHaveLength(1);
});

it("isolates each pane's controls and resizes them independently", async () => {
  const media = geometry(true);
  const a = await setup({ room: 130 });
  const b = await setup({ count: 1 });
  expect(a.inline()).toBeNull();
  expect(b.inline()?.textContent).toBe("1");
  a.center.dataset.room = "280";
  media.measure();
  expect(a.inline()?.textContent).toBe("3");
  b.view.unmount();
  expect(a.inline()?.textContent).toBe("3");
  a.view.unmount();
  expect(media.updates.size).toBe(0);
});

it("keeps parent navigation and sibling choices available from a leaf", async () => {
  geometry(true);
  await setup({ leaf: true });
  fireEvent.click(screen.getByRole("button", { name: /3 threads in this family/ }));
  expect(screen.getByRole("button", { name: "Parent" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Review for archive" })).toBeNull();
});

it("does not insert an empty group or override a disabled child bar", async () => {
  geometry(true);
  const mediaOnly = await setup({ count: 0 });
  expect(mediaOnly.inline()).toBeNull();
  expect(mediaOnly.row()).toBeNull();
  const disabled = await setup({ enabled: false });
  expect(disabled.inline()).toBeNull();
  expect(disabled.row()).toBeNull();
});

it("uses spare desktop space for the actual decision count, keeps the native title editable and opens that child", async () => {
  const media = geometry(false);
  const pane = await setup({ room: 510, waiting: true });
  const button = screen.getByRole("button", { name: "3 children, 1 needs you" });
  expect(pane.inline()?.contains(button)).toBe(true);
  expect(button.textContent).toContain("1 needs you");
  fireEvent.doubleClick(pane.center);
  expect(pane.nativeRename).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  const dialog = within(screen.getByRole("dialog"));
  const ordered = dialog.getAllByRole("link");
  expect(ordered.map(item => item.getAttribute("href")?.split("/").pop())).toEqual(["Item 2", "Item 1", "Item 0"]);
  expect(ordered[0]?.textContent).toContain("Needs you");
  fireEvent.click(ordered[0]!);
  expect(pane.view.inspection.navigateCalls).toMatchObject([{ threadId: "Item 2" }]);
  pane.center.dataset.room = "70";
  media.measure();
  expect(pane.row()).toBeTruthy();
  expect(pane.inline()).toBeNull();
});
