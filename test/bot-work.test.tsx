// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { defaultProfile } from "../lib/assistant";
import { activitySummary, indexBotWork, openCount } from "../lib/bot-work";
import type { TaskTarget } from "../lib/task-contract";
import { project, thread } from "./fixtures";

const rows = [
  thread("bot", { title: "Home" }),
  thread("review", { title: "Approve draft", parentThreadId: "bot", hasPendingInteraction: true, status: "active" }),
  thread("delivery", { title: "Check shipping", parentThreadId: "review", status: "active" }),
  thread("queued", { title: "Follow up", parentThreadId: "bot", queuedWork: "waiting" }),
  thread("recent", { title: "Price list", parentThreadId: "bot", isUnread: true }),
  thread("other", { title: "Desk" }),
  thread("unrelated", { title: "Unrelated", parentThreadId: "other", status: "active" }),
  thread("pin-a", { title: "Zebra", isPinned:true, pinSortKey:"a" }),
  thread("pin-b", { title: "Aster", isPinned:true, pinSortKey:"b" }),
];

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(readonly cb: (entries: {isIntersecting: boolean}[]) => void) {}
    observe(node: Element) {
      if (node.matches(".sp-tasks, .sp-work-live")) this.cb([{ isIntersecting: true }]);
    }
    disconnect() {}
    unobserve() {}
  });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

async function mount(compact = false, fold = true) {
  const loaded = await loadPluginApp(app);
  const onNavigate = vi.fn();
  const plan = vi.fn(async (q: TaskTarget) => ({ ...q, source:"provider", live:true, completed:1, total:2,
    steps:[{text:"Prepared",status:"completed"}, {text:"Running " + q.threadId,status:"active"}] }));
  const linked = vi.fn(async (q: TaskTarget) => ({ ...q, next:null,
    rows:[{id:"ticket",key:"DES-21",status:"todo",title:"Linked " + q.threadId}] }));
  const schedules = vi.fn(async (q: TaskTarget) => ({ ...q, total:1,
    rows:[{name:"Morning digest",enabled:true,nextRunAt:null,lastRunStatus:null}] }));
  const reorder = vi.fn(async ({order}: {order:string[]}) => order);
  const settings = vi.fn(async () => null);
  const view = renderSlot(loaded.threadLists[0]!, {
    activeThreadId:null, activeProjectId:null, isCompactViewport:compact, onNavigate,
    experimental_scrollElement:document.createElement("div"),
  }, {
    settings:{language:"English",assistantThreadId:"bot,other",foldChildren:fold,expandChildren:true,alphabeticalPins:true},
    sidebarThreads:{status:"ready",threads:rows,projects:[project("proj_a","Atlas")],sections:[]},
    rpc:{
      assistant_profiles:()=>["bot","other"].map(threadId => ({ threadId, revision:0, profile:defaultProfile })),
      assistant_inboxes:()=>[],assistant_roster:()=>[],folders_get:()=>({layout:null,revision:0}),
      chat_plan:plan,linked_tasks:linked,bot_schedules:schedules,assistant_order:reorder,settings_set:settings,
    } as never,
  });
  return { view, plan, linked, schedules, onNavigate, reorder, settings };
}

describe("Bot activity", () => {
  it("keeps the real tree in this project, ignores orphans, muted branches, loops and hidden ancestors", () => {
    const read = indexBotWork([...rows,
      thread("outside",{projectId:"proj_elsewhere",parentThreadId:"bot",status:"active"}),
      thread("orphan",{parentThreadId:"gone",status:"active"}),
      thread("archived",{parentThreadId:"bot",isArchived:true,status:"active"}),
      thread("hidden",{parentThreadId:"bot",isHidden:true,status:"active"}),
      thread("beneath",{parentThreadId:"hidden",status:"active"}),
      thread("loop",{parentThreadId:"loop",status:"active"}),
    ]);
    expect(read("hidden")).toBeNull();
    expect(read("delivery")).toBeNull();
    expect(read("loop")).toBeNull();
    const work = read("bot")!;
    expect(work.needs.map(v=>v.thread.id)).toEqual(["review"]);
    expect(work.running.map(v=>v.thread.id)).toEqual(["delivery"]);
    expect(work.recent.map(v=>v.thread.id)).toEqual(["recent"]);
    expect(openCount(work)).toBe(3);
    expect(activitySummary(read("bot",new Set(["review"]))!)).toBe("1 queued");
  });
  it.each([true,false])("opens the selected child's own plan, BB task and bot schedules only on demand (fold %s)", async fold => {
    const h = await mount(false,fold);
    const trigger = await screen.findByRole("button", {name:/Tasks for BB Bot · 1 to review · 1 running · 1 queued/});
    expect(h.plan).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    const panel = within(await screen.findByRole("dialog", { name: "Tasks for BB Bot" }));
    expect(panel.queryByText("Unrelated")).toBeNull();
    expect(panel.getByText("Approve draft")).toBeTruthy();
    expect(panel.getByText("Check shipping")).toBeTruthy();
    expect(h.schedules).not.toHaveBeenCalled();
    expect(await panel.findByText("Running delivery")).toBeTruthy();
    expect(panel.getByText("1 of 2 done")).toBeTruthy();
    expect(h.plan.mock.calls).toEqual([[{threadId:"delivery", projectId:"proj_a"}]]);
    expect(h.linked).not.toHaveBeenCalled();
    h.plan.mockClear();
    fireEvent.click(panel.getByRole("button",{name:"View tasks for Check shipping"}));
    expect(await panel.findByText("Running delivery")).toBeTruthy();
    expect(h.plan.mock.calls).toEqual([[{ threadId:"delivery", projectId:"proj_a" }]]);
    expect(h.linked.mock.calls).toEqual(h.plan.mock.calls);
    expect(panel.getByRole("button",{name:"Open subthread"})).toBeTruthy();
    expect(panel.getByRole("link",{name:/Linked delivery/}).getAttribute("href")).toBe("/plugins/tasks/tasks/task/DES-21");
    fireEvent.change(panel.getByRole("combobox"), {target:{value:""}});
    expect(await panel.findByText("Running bot")).toBeTruthy();
    expect(panel.queryByText("Linked delivery")).toBeNull();
    expect(h.schedules).not.toHaveBeenCalled();
    fireEvent.click(panel.getByRole("button", {name:"Upcoming"}));
    expect(await panel.findByText("Morning digest")).toBeTruthy();
    expect(h.schedules.mock.calls).toEqual([[{threadId:"bot",projectId:"proj_a"}]]);
    fireEvent.click(panel.getByRole("button", {name:"Activity"}));
    fireEvent.click(panel.getByRole("link", {name:/Approve draft/}));
    expect(h.view.inspection.navigateCalls).toMatchObject([{threadId:"review"}]);
    expect(h.onNavigate).toHaveBeenCalledOnce();
  });
  it("keeps the direct attention link and closes the compact sidebar on navigation", async () => {
    const h = await mount(true);
    const list = within(await screen.findByRole("list",{name:"Bot shortcuts"}));
    fireEvent.click(list.getByRole("link",{name:/Approve draft/}));
    expect(h.view.inspection.navigateCalls).toMatchObject([{threadId:"review"}]);
    expect(h.onNavigate).toHaveBeenCalledOnce();
    expect(h.plan).not.toHaveBeenCalled();
  });
  it("scopes a secondary bot's tasks to its own chat", async () => {
    const h = await mount();
    fireEvent.click(await screen.findByRole("button", {name:"Team · Bots and inbox"}));
    fireEvent.click(screen.getByRole("button", {name:"Tasks for Desk"}));
    expect(await screen.findByText("Running other")).toBeTruthy();
    expect(h.linked.mock.calls).toEqual([[{threadId:"other",projectId:"proj_a"}]]);
    expect(h.view.inspection.navigateCalls).toHaveLength(0);
  });
  it("doesn't save an order until confirmed or change the native chat pins", async () => {
    const h = await mount();
    fireEvent.click(await screen.findByRole("button",{name:"Team · Bots and inbox"}));
    fireEvent.click(screen.getByRole("button",{name:"Reorder bots"}));
    fireEvent.click(screen.getByRole("button",{name:"Move Desk up"}));
    fireEvent.click(screen.getByText("Cancel"));
    expect(h.reorder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Reorder bots"}));
    fireEvent.click(screen.getByRole("button",{name:"Move BB Bot down"}));
    fireEvent.click(screen.getByText("Save order"));
    await waitFor(() => expect(h.reorder).toHaveBeenCalledOnce());
    expect(h.reorder.mock.calls).toEqual([[{expected:["bot","other"],order:["other","bot"]}]]);
    expect(h.settings).not.toHaveBeenCalled();
  });
  it("exposes the saved alphabetical choice under View options and changes only the requested setting", async () => {
    const h = await mount();
    fireEvent.click(await screen.findByRole("button", {name:"View options"}));
    const panel = within(screen.getByRole("group",{name:"Pinned chats"}));
    expect(panel.getByRole("button",{name:"A–Z"}).getAttribute("aria-pressed")).toBe("true");
    expect(h.settings).not.toHaveBeenCalled();
    fireEvent.click(panel.getByRole("button",{name:"Manual"}));
    await waitFor(() => expect(h.settings.mock.calls).toEqual([[{alphabeticalPins:false}]]));
    expect(h.reorder).not.toHaveBeenCalled();
  });
});
