// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

import app from "../app";
import { toast } from "sonner";
vi.mock("sonner", () => ({toast: {success:vi.fn(),error:vi.fn()}}));
import { NOW, project, thread } from "./fixtures";

beforeAll(() => {
  globalThis.IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
    takeRecords() {
      return [];
    }
    root = null;
    rootMargin = "";
    thresholds = [];
  } as unknown as typeof IntersectionObserver;
});

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

// A lead with a chain six levels deep, plus a second worker beside the first.
const threads = [
  thread("lead", { title: "Lead", updatedAt: NOW }),
  thread("w1", { title: "Worker 1", parentThreadId: "lead", updatedAt: NOW - 1_000 }),
  thread("w1a", { title: "Worker 1a", parentThreadId: "w1" }),
  thread("w1b", { title: "Worker 1b", parentThreadId: "w1a" }),
  thread("w1c", { title: "Worker 1c", parentThreadId: "w1b" }),
  thread("w1d", { title: "Worker 1d", parentThreadId: "w1c" }),
  thread("w1e", { title: "Worker 1e", parentThreadId: "w1d" }),
  thread("w2", { title: "Worker 2", parentThreadId: "lead", updatedAt: NOW - 2_000 }),
];

async function render(activeThreadId: string | null = null, sdk?: unknown, rows = threads) {
  const loaded = await loadPluginApp(app);
  const registration = loaded.threadLists[0];
  if (registration === undefined) throw new Error("thread list is not registered");
  return renderSlot(
    registration,
    { activeThreadId, activeProjectId: null, isCompactViewport: false, onNavigate: vi.fn(), experimental_scrollElement: document.createElement("div") },
    {
      ...(sdk ? {sdk: sdk as never} : {}),
      sidebarThreads: { status: "ready", threads: rows, projects: [project("proj_a", "Alpha")], sections: [] },
      settings: { language: "English", expandChildren: true },
    },
  );
}

function childRows(): HTMLAnchorElement[] {
  return [...document.querySelectorAll<HTMLAnchorElement>(".border-l a[data-chat-anchor]")];
}

describe("expandable sub-agents", () => {
  it("opens a deep tree depth first and stops indenting after four levels", async () => {
    await render();
    expect(childRows()).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "Show 7 sub-agents" }));
    const rows = childRows();
    expect(rows.map((row) => row.querySelector(".truncate")?.textContent)).toEqual([
      "Worker 1",
      "Worker 1a",
      "Worker 1b",
      "Worker 1c",
      "Worker 1d",
      "Worker 1e",
      "Worker 2",
    ]);
    expect(rows.map((row) => row.style.paddingLeft)).toEqual(["6px", "18px", "30px", "42px", "42px", "42px", "6px"]);
  });

  it("folds a single subtree without changing its siblings, preserves the active path and restores the fold", async () => {
    const first = await render("w1e");
    fireEvent.click(await screen.findByRole("button", {name: "Show 7 sub-agents"}));
    const toggle = screen.getByRole("button", {name: "Hide sub-agents · Worker 1"});
    fireEvent.click(toggle);
    expect(childRows().map(a => a.getAttribute("href"))).toEqual([thread("w1").href, thread("w2").href]);
    expect(document.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(thread("w1").href);
    expect(first.inspection.navigateCalls).toHaveLength(0);
    first.unmount();
    await render("w1e");
    expect(childRows()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", {name: "Show 5 sub-agents · Worker 1"}));
    expect(childRows()).toHaveLength(7);
    expect(document.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(thread("w1e").href);
  });

  it("walks from root to child, collapses a branch and returns to parent without navigating", async () => {
    const view = await render();
    const root = view.container.querySelector<HTMLAnchorElement>('a[data-sidebar-thread-id="lead"]')!;
    root.focus();
    const arrow = (key: string) => fireEvent.keyDown(document.activeElement!, {key});
    arrow("ArrowRight");
    expect(document.activeElement).toBe(root);
    arrow("ArrowRight");
    expect(document.activeElement).toBe(childRows()[0]);
    arrow("ArrowRight");
    expect(document.activeElement).toBe(childRows()[1]);
    arrow("ArrowLeft");
    expect(childRows()).toHaveLength(3);
    arrow("ArrowLeft");
    expect(document.activeElement).toBe(childRows()[0]);
    arrow("ArrowLeft");
    expect(childRows()).toHaveLength(2);
    arrow("ArrowLeft");
    expect(document.activeElement).toBe(root);
    arrow("ArrowLeft");
    expect(childRows()).toHaveLength(0);
    expect(view.inspection.navigateCalls).toHaveLength(0);
  });

  it("highlights the open sub-agent instead of its chat", async () => {
    await render("w1e");
    fireEvent.click(await screen.findByRole("button", { name: "Show 7 sub-agents" }));
    const current = document.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.textContent).toContain("Worker 1e");
  });
});

describe("hold and drag a child to the top level", () => {
  const down = { pointerId: 7, clientX: 62, clientY: 180, button: 0, isPrimary: true };
  const over = { ...down, clientX: 352 };
  async function tree(rows = threads) {
    let parent: string | null = "lead";
    const get = vi.fn(async ({ threadId }: {threadId:string}) => ({
      id: threadId, parentThreadId: parent, projectId: "proj_a",
      archivedAt: null, deletedAt: null, lifecycleOwnerThreadId: null, visibility: "visible",
    }));
    const update = vi.fn(async ({threadId, parentThreadId}: {threadId:string;parentThreadId:string|null}) => {
      parent = parentThreadId;
      return { id: threadId, parentThreadId };
    });
    const view = await render(null, { threads: { get, update } }, rows);
    fireEvent.click(await screen.findByRole("button", {name:"Show 7 sub-agents"}));
    const link = childRows()[0]!;
    vi.useFakeTimers();
    return { get, update, view, link, move: (id:string) => {parent=id;} };
  }
  function lift(link:HTMLAnchorElement, pointerType="mouse") {
    fireEvent.pointerDown(link, {...down, pointerType});
    act(() => vi.advanceTimersByTime(310));
    const zone = screen.getByText("Move to top level").parentElement!;
    zone.getBoundingClientRect = () => new DOMRect(300, 148, 180, 80);
    return zone;
  }
  it.each(["mouse", "touch"])("lifts immediately from the %s grip without opening the thread", async (pointerType) => {
    const { link, update, view } = await tree();
    const grip = link.closest(".sp-child-row")!.querySelector("button.sp-child-grip")!;
    fireEvent.pointerDown(grip, { ...down, pointerType });
    expect(document.querySelector(".sp-promote-drop")).toBeNull();
    fireEvent.pointerMove(window, { ...down, clientX: 84 });
    const zone = screen.getByText("Move to top level").parentElement!;
    zone.getBoundingClientRect = () => new DOMRect(300, 148, 180, 80);
    fireEvent.pointerMove(window, over);
    fireEvent.pointerUp(window, over);
    vi.useRealTimers();
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(update).toHaveBeenCalledWith({ threadId: "w1", parentThreadId: null });
    expect(view.inspection.navigateCalls).toHaveLength(0);
  });
  it("offers an explicit keyboard or tap alternative and never promotes on cancel", async () => {
    const { update } = await tree();
    vi.useRealTimers();
    const grip = screen.getByRole("button", { name: "Make a parent chat · Worker 1" });
    fireEvent.click(grip);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(grip);
    fireEvent.click(screen.getByText("Move to top level"));
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
  });
  it("shows a right-side target, moves the existing chat once, and offers Undo",async () => {
    const { link, update } = await tree();
    const zone = lift(link);
    expect(zone.dataset.over).toBeUndefined();
    fireEvent.pointerMove(window, over);
    expect(zone.dataset.over).toBe("true");
    expect(document.querySelector(".sp-promote-ghost")).toBeNull();
    expect(zone.textContent).toContain("Worker 1");
    expect(update).not.toHaveBeenCalled();
    fireEvent.pointerUp(window, over);
    fireEvent.pointerUp(window, over);
    vi.useRealTimers();
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(update.mock.calls).toEqual([[{threadId:"w1",parentThreadId:null}]]);
    expect(document.querySelector(".sp-promote-drop")).toBeNull();
    const linkAction = vi.mocked(toast.success).mock.calls[0]![1]?.action;
    if (!linkAction || typeof linkAction !== "object" || !("onClick" in linkAction)) throw new Error("Missing action");
    linkAction.onClick({} as React.MouseEvent<HTMLButtonElement>);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update).toHaveBeenLastCalledWith({threadId:"w1",parentThreadId:"lead"});
  });

  it.each(["release", "outside", "scroll", "blur", "resize", "escape", "touch cancel", "other finger", "unmount", "modifier"])("leaves the tree intact after %s", async why => {
    const { link, view, get } = await tree();
    lift(link);
    if (why !== "release") fireEvent.pointerMove(window, over);
    if (why === "escape") fireEvent.keyDown(window, {key:"Escape"});
    if (why === "touch cancel") fireEvent.pointerCancel(window, over);
    if (why === "other finger") fireEvent.pointerDown(window, {...down, pointerId:9});
    if (why === "scroll") fireEvent.scroll(link);
    if (why === "blur") fireEvent.blur(window);
    if (why === "resize") fireEvent.resize(window);
    if (why === "unmount") view.unmount();
    fireEvent.pointerUp(window, why === "outside" ? down : {...over, metaKey:why==="modifier"});
    expect(get).not.toHaveBeenCalled();
    expect(document.querySelector(".sp-promote-drop")).toBeNull();
  });

  it("keeps the lift active while the conversation scrolls independently",async () => {
    const { link, update } = await tree();
    const feed = document.createElement("div");
    document.body.appendChild(feed);
    const zone = lift(link);
    fireEvent.scroll(feed);
    feed.remove();
    fireEvent.pointerMove(window, over);
    expect(zone.dataset.over).toBe("true");
    fireEvent.pointerUp(window, over);
    vi.useRealTimers();
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
  });

  it("preserves a slow, stationary click", async () => {
    const { link, view, update } = await tree();
    lift(link);
    fireEvent.pointerUp(window, down);
    fireEvent.click(link, { ...down, detail: 1 });
    expect(view.inspection.navigateCalls).toEqual([{method:"toThread",threadId:"w1",options:{split:false}}]);
    expect(update).not.toHaveBeenCalled();
  });

  it("suppresses the drop click but never a new press in the same spot", async () => {
    const { link, view, update } = await tree();
    const dragBack = () => {
      lift(link);
      fireEvent.pointerMove(window, over);
      fireEvent.pointerUp(window, down);
    };
    dragBack();
    fireEvent.click(link, { ...down, detail: 1 });
    expect(view.inspection.navigateCalls).toHaveLength(0);
    dragBack();
    fireEvent.pointerDown(link, down);
    fireEvent.pointerUp(window, down);
    fireEvent.click(link, { ...down, detail: 1 });
    expect(view.inspection.navigateCalls).toHaveLength(1);
    expect(update).not.toHaveBeenCalled();
  });

  it("leaves native fast drags, taps, and double-click rename available",async () => {
    const { link, get } = await tree();
    fireEvent.pointerDown(link, down);
    expect(fireEvent.pointerMove(window, over)).toBe(true);
    act(() => vi.advanceTimersByTime(500));
    expect(document.querySelector(".sp-promote-drop")).toBeNull();
    fireEvent.pointerUp(window, over);
    fireEvent.doubleClick(link);
    expect(screen.getByDisplayValue("Worker 1")).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });
  it("only takes over single-touch scrolling once lifted",async () => {
    const {link} = await tree();
    fireEvent.pointerDown(link, {...down,pointerType:"touch"});
    expect(fireEvent.touchMove(window,{touches:[{}]})).toBe(true);
    act(() => vi.advanceTimersByTime(310));
    expect(fireEvent.touchMove(window,{touches:[{}]})).toBe(false);
    fireEvent.touchMove(window,{touches:[{},{}]});
    expect(document.querySelector(".sp-promote-drop")).toBeNull();
  });
  it("re-checks ownership before changing a moved child",async () => {
    const { link, update, move } = await tree();
    lift(link);
    fireEvent.pointerMove(window, over);
    move("other");
    fireEvent.pointerUp(window, over);
    vi.useRealTimers();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(update).not.toHaveBeenCalled();
  });
  it("leaves lifecycle-owned chats alone",async () => {
    const rows = threads.map(r => r.id === "w1" ? {...r, lifecycleOwnerThreadId:"lead"} : r);
    const { link } = await tree(rows);
    expect(link.dataset.promotable).toBeUndefined();
    fireEvent.pointerDown(link, down);
    act(() => vi.advanceTimersByTime(320));
    expect(document.querySelector(".sp-promote-drop")).toBeNull();
  });
});
