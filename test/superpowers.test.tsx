// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { alphabetizePins, loadMainChats, mainCandidates, withMainChats } from "../lib/main-chat";
import { buildChats, childTree } from "../lib/model";
import { NOTIFICATIONS_PLUGIN_ID } from "../lib/muted";
import app from "../app";
import { project, thread } from "./fixtures";

beforeAll(() => {
  globalThis.IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); localStorage.clear(); });

const data = [
  thread("lead", { title: "Workspace 12", isPinned: true, pinSortKey: "a" }),
  thread("other", { title: "Workspace 2", isPinned: true, pinSortKey: "b" }),
  thread("helper", { title: "Research", parentThreadId: "lead", hasPendingInteraction: true }),
  thread("conversation", { title: "Design system", parentThreadId: "lead", providerId: "codex" }),
  thread("grandchild", { title: "Logo", parentThreadId: "conversation" }),
  thread("third", { title: "A recent edit" }),
];
const rows = buildChats(data, []);
const root = rows.find(row => row.thread.id === "lead")!;

describe("Independent sidebar state", () => {
  it("registers a single alternate list and thread-only banners without replacing native actions", async () => {
    const loaded = await loadPluginApp(app);
    expect(loaded.threadLists.map(x => [x.id, x.title])).toEqual([["chats", "Superpowers"]]);
    expect(loaded.appOverlays.map(x => x.id)).toEqual([
      "thread-mentions", "gateway-user-servers", "bot-callbacks", "project-actions", "project-handoff",
    ]);
    expect(loaded.composerCustomizations).toHaveLength(1);
    const tools = loaded.composerCustomizations[0]!;
    expect(tools.scopes).toEqual(["thread"]);
    expect(tools.banners?.map(b => [b.id, b.chrome])).toEqual([
      ["quick-access", "bare"], ["provider-handoff", "bare"], ["pinned-bot","bare"], ["topic-guide","bare"], ["project-draft","bare"], ["work-so-far","bare"],
    ]);
    const callbacks = loaded.settingsSections.find(s => s.id === "bot-alerts");
    expect(callbacks?.title).toBe("Bot callbacks");
    expect(callbacks?.experimental_page).toBeUndefined();
    expect(tools.actions ?? []).toEqual([]);
    expect(tools.sendMenu?.map(item => [item.id, item.label])).toEqual([["send-subthread", "Send as new subthread"]]);
    expect(tools.richText).toBeUndefined();
  });
  it("alphabetizes only the view, treats digits naturally and keeps nonpins and manual order", () => {
    const sorted = alphabetizePins(rows, "en");
    expect(sorted.map(row => row.thread.id)).toEqual(["other", "lead", "third"]);
    expect(rows.map(row => row.thread.id)).toEqual(["lead", "other", "third"]);
    expect(root.thread.pinSortKey).toBe("a");
  });
  it("requires an explicit visible direct child in this project but allows a separate worktree", () => {
    const worktree = thread("valid", { parentThreadId: "lead", environment: {id: "other", path: "/example", name: "other", isWorktree: true, branchName: "feature", providerId: null, workspaceDisplayKind: null} });
    const children = [
      ...root.children, worktree,
      thread("hidden", { parentThreadId: "lead", isHidden: true }),
      thread("archived", { parentThreadId: "lead", isArchived: true }),
      thread("foreign", { parentThreadId: "lead", projectId: "other" }),
      thread("moved", { parentThreadId: "other" }),
    ];
    expect(mainCandidates({ ...root, children }).map(t => t.id)).toEqual(["helper", "conversation", "valid"]);
    expect(mainCandidates({ ...root, thread: { ...root.thread, isArchived: true } })).toEqual([]);
    for (const id of ["hidden", "archived", "grandchild", "moved", "foreign", "missing"]) {
      expect(withMainChats([{...root, children}], new Map([["lead", id]]))[0]?.mainChat).toBeUndefined();
    }
  });
  it("moves the whole main subtree first without mutating the root or its activity", () => {
    const next = withMainChats([root], new Map([["lead","conversation"]]))[0]!;
    expect(childTree(next).map(node => node.thread.id)).toEqual(["conversation","grandchild","helper"]);
    expect(root.children[0]?.id).toBe("helper");
    expect(next.lane).toBe("attention");
    expect(next.activityAt).toBe(root.activityAt);
  });
  it("batches only the requested IDs and stops on cancellation", async () => {
    const controller = new AbortController();
    const ids = Array.from({length: 401}, (_, n) => "parent" + n);
    const sizes: number[] = [];
    const result = await loadMainChats(ids, async chunk => {
      sizes.push(chunk.length);
      return {threads: [{threadId: chunk[0]!, metadata:{mainChatId:"child"}}, {threadId:"unknown", metadata:{mainChatId:"child"}}]};
    }, controller.signal);
    expect(sizes).toEqual([200, 200, 1]);
    expect([...result.keys()]).toEqual(["parent0","parent200","parent400"]);
    const read = vi.fn(async () => {controller.abort(); return {threads:[]};});
    await loadMainChats(ids, read, controller.signal);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

async function setup(options: Record<string,boolean> = {}, fail = false, isCompactViewport = true) {
  const loaded = await loadPluginApp(app);
  const onNavigate = vi.fn();
  const list = vi.fn(async () => {
    if (fail) throw new Error("Unavailable");
    return {threads:[{threadId:"lead",metadata:{mainChatId:"conversation"}}]};
  });
  // The sidebar also requests notification levels after 400 ms. Those
  // reads belong to a different plugin even when they use the same RPC.
  const levels = vi.fn(async () => ({ threads: [] }));
  const metadata = ({ pluginId }: { pluginId?: string }) =>
    pluginId === NOTIFICATIONS_PLUGIN_ID ? levels() : list();
  const view = renderSlot(loaded.threadLists[0]!, {
    activeThreadId:null, activeProjectId:null, isCompactViewport, onNavigate,
    experimental_scrollElement:document.createElement("div"),
  }, {
    settings: {language:"English",mainChats:true,alphabeticalPins:true,compactSearch:true,childProviders:true,expandChildren:true,...options},
    sidebarThreads:{status:"ready", threads:data, projects:[project("proj_a","Studio")], sections:[]},
    sdk:{threads:{experimental_listPluginMetadata:metadata, search: async () => ({active:{total:0,results:[]},archived:{total:0,results:[]}})} as never},
  });
  return { view, list, levels, onNavigate };
}
describe("Superpowers list in the BB SDK", () => {
  it("keeps the displayed desktop row height while editing and cancels with Escape", async () => {
    const {view} = await setup({}, false, false);
    const item = view.container.querySelector<HTMLElement>('[data-chat-row="lead"]')!;
    item.getBoundingClientRect = () => new DOMRect(0, 0, 285, 50.25);
    fireEvent.doubleClick(item.querySelector("[data-chat-anchor]")!);
    const input = item.querySelector("input")!;
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect((item.firstElementChild as HTMLElement).style.minHeight).toBe("50.25px");
    fireEvent.keyDown(input, {key:"Escape"});
    expect(item.querySelector("[data-chat-anchor]")).toBeTruthy();
    expect(view.inspection.navigateCalls).toHaveLength(0);
  });
  it("closes an inline search with Escape, clears the query and returns focus", async () => {
    localStorage.setItem("superpowers/focus-tabs", "off");
    const { view, onNavigate } = await setup();
    const trigger = screen.getByRole("button", {name:"Search chats"});
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(trigger.parentElement?.contains(screen.getByRole("button",{name:"Edit folders"}))).toBe(true);
    fireEvent.click(trigger);
    const input=screen.getByRole("searchbox");
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, {target:{value:"Design system"}});
    expect(view.container.querySelectorAll("a[data-sidebar-thread-id]").length).toBe(1);
    fireEvent.keyDown(input, {key:"Escape"});
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect([...view.container.querySelectorAll("a[data-sidebar-thread-id]")].map(a => a.getAttribute("data-sidebar-thread-id"))).toEqual(["other","lead","third"]);
    expect(onNavigate).not.toHaveBeenCalled();
  });
  it("discloses the main chat first with its provider and keeps the parent link distinct", async () => {
    const { view, list, levels, onNavigate } = await setup();
    expect(list).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button",{name:/Show 3 sub-agents/}));
    const main = (await screen.findByText("Main")).closest("a");
    expect(main?.getAttribute("href")).toBe("/projects/proj_a/threads/conversation");
    expect(main?.textContent).toContain("codex");
    expect(view.container.querySelector(".border-l a")).toBe(main);
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(main!);
    const anchor=view.container.querySelector('a[data-sidebar-thread-id="lead"]')!;
    fireEvent.click(anchor);
    expect(view.inspection.navigateCalls).toMatchObject([{ threadId:"conversation" },{ threadId:"lead" }]);
    expect(onNavigate).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(levels).toHaveBeenCalledTimes(1));
    expect(list).toHaveBeenCalledTimes(1);
  });
  it("offers the linked thread in BB's native context menu", async () => {
    const { view } = await setup();
    fireEvent.click(screen.getByRole("button",{name:/Show 3 sub-agents/}));
    await screen.findByText("Main");
    fireEvent.contextMenu(view.container.querySelector('a[data-sidebar-thread-id="lead"]')!);
    fireEvent.click(await screen.findByRole("menuitem", {name:"Open main chat"}));
    expect(view.inspection.navigateCalls).toEqual([{method:"toThread", threadId:"conversation",options:{split:false}}]);
  });
  it("remains navigable when optional metadata is unavailable", async () => {
    const { view,list }=await setup({},true);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    fireEvent.click(view.container.querySelector('a[data-sidebar-thread-id="lead"]')!);
    expect(view.inspection.navigateCalls).toMatchObject([{threadId:"lead"}]);
    expect(screen.queryByText("Main")).toBeNull();
  });
  it("honours full search and manual order, skipping unused metadata", async () => {
    localStorage.setItem("superpowers/focus-tabs", "off");
    const {view, list} = await setup({mainChats:false,compactSearch:false,alphabeticalPins:false});
    expect(screen.getByRole("searchbox")).toBeTruthy();
    expect(list).not.toHaveBeenCalled();
    expect(view.container.querySelector("a[data-sidebar-thread-id]")?.getAttribute("data-sidebar-thread-id")).toBe("lead");
  });
});

describe("Sidebar scroll and shortcut",()=>{
  beforeEach(() => { localStorage.setItem("superpowers/focus-tabs", "off"); });
  it("anchors offscreen status labels inside the folder scroller", async () => {
    const { view } = await setup();
    const strip = view.container.querySelector<HTMLElement>(".chat-tab-strip")!;
    const status = strip.querySelector(".sp-folder-target .sr-only")!;
    expect(status.textContent).toMatch(/waiting for you/);
    expect(status.closest("button")?.getAttribute("aria-pressed")).toBe("true");
    // BB's sr-only helper positions labels absolutely. The sticky toolbar
    // must not be the containing block for labels on scrolled-away tabs.
    expect(strip.classList.contains("relative")).toBe(true);
  });

  it("retains a folder swipe as the sticky toolbar changes width", async () => {
    const callbacks = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class {
      constructor(private cb: () => void) {}
      observe(el: Element) {
        if (el.matches(".chat-tab-strip")) callbacks.add(this.cb);
      }
      unobserve() { this.disconnect(); }
      disconnect() { callbacks.delete(this.cb); }
    });
    try {
      const { view } = await setup();
      const strip = view.container.querySelector<HTMLElement>(".chat-tab-strip")!;
      const selected = strip.querySelector<HTMLElement>('[aria-pressed="true"]')!;
      let width = 230;
      Object.defineProperty(strip, "clientWidth", { get: () => width });
      Object.defineProperty(strip, "scrollWidth", { value: 622 });
      strip.getBoundingClientRect = () => new DOMRect(52, 0, width, 44);
      let offset = 2;
      selected.getBoundingClientRect = () => new DOMRect(52 + offset - strip.scrollLeft, 0, 60, 44);
      const resize = (next: number) => act(() => {
        width = next;
        callbacks.forEach(cb => cb());
      });
      resize(230);
      strip.scrollLeft = 210;
      fireEvent.scroll(strip);
      resize(184);
      expect(strip.scrollLeft).toBe(210);
      resize(230);
      expect(strip.scrollLeft).toBe(210);
      // A selected tab that was visible should still clear the new edge.
      offset = 368;
      resize(184);
      expect(selected.getBoundingClientRect().right).toBeLessThanOrEqual(52 + 184);
      view.unmount();
      expect(callbacks.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])("reveals the focused folder without scrolling the page or choosing it (compact %s)",async compact=>{
    const {view,onNavigate}=await setup({},false,compact);
    const strip=view.container.querySelector<HTMLElement>(".chat-tab-strip")!;
    const folders=strip.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
    const first=folders[0]!, next=folders[1]!;
    expect(first.querySelector(".sp-folder-pill")).toBeTruthy();
    const rect=(x:number,w:number)=>new DOMRect(x,0,w,44);
    strip.getBoundingClientRect=()=>rect(50,170);
    first.getBoundingClientRect=()=>rect(55-strip.scrollLeft,90);
    next.getBoundingClientRect=()=>rect(152-strip.scrollLeft,140);
    const movePage=vi.fn();
    next.scrollIntoView=movePage;
    expect(first.getAttribute("aria-pressed")).toBe("true");
    // jsdom's programmatic focus is not a hardware Tab. Supply only the
    // browser modality signal, keeping the real SDK buttons and events.
    let keyboard=false;
    for (const button of [first,next]) {
      const matches=button.matches.bind(button);
      button.matches=selector=>selector==="button:focus-visible"?keyboard:matches(selector);
    }
    next.focus();
    expect(strip.scrollLeft).toBe(0);
    first.focus();
    keyboard=true;
    fireEvent.keyDown(first,{key:"Tab"});
    next.focus();
    expect(next.getBoundingClientRect().right).toBeLessThanOrEqual(210);
    expect(next.getBoundingClientRect().left).toBeGreaterThanOrEqual(60);
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute("aria-pressed")).toBe("false");
    expect(movePage).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.keyDown(next,{key:"Tab",shiftKey:true});
    first.focus();
    expect(strip.scrollLeft).toBeLessThanOrEqual(0);
    fireEvent.click(next.querySelector(".sp-folder-pill")!);
    expect(next.getAttribute("aria-pressed")).toBe("true");
    expect(onNavigate).not.toHaveBeenCalled();
  });
  it("retains the compact list offset and uses one assistant row",async()=>{
    const loaded=await loadPluginApp(app);
    const scroller=document.createElement("div");
    scroller.style.overscrollBehaviorY="auto";
    const mount=()=>renderSlot(loaded.threadLists[0]!,{
      activeThreadId:null,activeProjectId:null,isCompactViewport:true,onNavigate:vi.fn(),
      experimental_scrollElement:scroller,
    },{
      settings:{language:"English",mainChats:false,alphabeticalPins:true,compactSearch:true,
        assistantThreadId:"third"},
      sidebarThreads:{status:"ready",threads:data,projects:[project("proj_a","Studio")],sections:[]},
      sdk:{threads:{search:async()=>({active:{total:0,results:[]},archived:{total:0,results:[]}})} as never},
    });
    const first=mount();
    expect(first.container.querySelector(".sp-assistant a")?.getAttribute("data-sidebar-thread-id")).toBe("third");
    expect(first.container.querySelector('.sp-assistant [data-sp-avatar="md"]')?.getAttribute("aria-hidden")).toBe("true");
    expect(first.container.querySelectorAll('a[data-sidebar-thread-id="third"]')).toHaveLength(1);
    expect(scroller.style.overscrollBehaviorY).toBe("contain");
    scroller.scrollTop=420;
    fireEvent.scroll(scroller);
    first.unmount();
    expect(scroller.style.overscrollBehaviorY).toBe("auto");
    scroller.scrollTop=0;
    const second=mount();
    expect(scroller.scrollTop).toBe(420);
    fireEvent.click(screen.getByRole("button",{name:"Search chats"}));
    expect(second.container.querySelector(".sp-assistant")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"Design"}});
    expect(scroller.scrollTop).toBe(0);
    fireEvent.keyDown(screen.getByRole("searchbox"),{key:"Escape"});
    expect(scroller.scrollTop).toBe(420);
    expect(second.container.querySelectorAll('a[data-sidebar-thread-id="third"]')).toHaveLength(1);
    scroller.scrollTo=vi.fn() as typeof scroller.scrollTo;
    fireEvent.scroll(scroller);
    const back=screen.getByRole("button",{name:"Back to top"});
    const top=screen.getByRole("button",{name:"Search chats"});
    expect(back.closest(".sp-strip")).toBeTruthy();
    back.focus();
    fireEvent.click(back);
    expect(scroller.scrollTo).toHaveBeenCalledWith(expect.objectContaining({top:0}));
    expect(document.activeElement).toBe(top);
    expect(screen.queryByRole("searchbox")).toBeNull();
    back.focus();
    scroller.scrollTop=0;
    fireEvent.scroll(scroller);
    expect(document.activeElement).toBe(top);
    expect(screen.queryByRole("button",{name:"Back to top"})).toBeNull();
  });
});
