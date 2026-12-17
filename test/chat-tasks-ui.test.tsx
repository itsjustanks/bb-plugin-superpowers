// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { ChatTasks } from "../components/chat-tasks";
import type { ChatPlan, SaveResult, TaskPage } from "../lib/task-contract";
import { thread } from "./fixtures";

const target = { threadId:"thr_main", projectId:"proj_a" };
const child = { threadId:"thr_child", projectId:"proj_a" };
const steps: ChatPlan["steps"] = [
  { status:"active", text:"Measure tap targets" }, { status:"failed", text:"Check color contrast" },
  { status:"pending", text:"Verify tablet" },
  { status:"pending", text:"Verify refresh" }, { status:"pending", text:"Finish notes" },
  { status:"completed", text:"Read the brief" },
];
const plan: ChatPlan = { ...target, source:"provider", steps, total:steps.length, completed:1, live:true };
const linked: TaskPage = { ...target, rows:[{id:"a",title:"Approve design",key:"UX-1",status:"in_review"}], next:null };
const record = (id:string, overrides={}) => ({ status:"ready", thread:{
  ...thread(id), visibility:"visible", archivedAt:null, deletedAt:null, status:"active", ...overrides,
} });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function mount({ inChild=false, parent={}, compact=false,
  save=vi.fn(async (_params:unknown):Promise<SaveResult> => ({status:"unavailable"})),
  lookup=vi.fn(async (_params:unknown):Promise<unknown>=>null),
  read=vi.fn(async (_params:unknown):Promise<ChatPlan> => plan),
  list=vi.fn(async (_params:unknown):Promise<TaskPage> => linked) } = {}) {
  const loaded = await loadPluginApp(app);
  const tasks = loaded.threadContextItems.find(s => s.id === "tasks");
  expect(tasks).toMatchObject({group:"1_related",order:20,card:{kind:"section"},banner:null});
  if (tasks?.card?.kind !== "section") throw Error("Missing Tasks section");
  const args = { ...(inChild ? child : target), environment:null };
  const view = renderSlot({component:compact ? ChatTasks : tasks.card.component},args,{
    threads:{
      [target.threadId]:record(target.threadId,{title:"Purchase flow",...parent}),
      [child.threadId]:record(child.threadId,{parentThreadId:target.threadId}),
    } as never,
    rpc:{chat_plan:read, linked_tasks:list, save_plan_step:save, tracked_task:lookup},
  });
  return {read,list,view,save};
}

describe("Parent Tasks in BB’s native context card",()=>{
  it("moves keyboard focus to the first new step without opening it, then keeps Show less available", async()=>{
    const read=vi.fn(async()=>({...plan,steps:steps.map((s,i)=>({...s,ref:"step"+i}))}));
    await mount({compact:true,read,list:vi.fn(async()=>({...linked,boards:[]}))});
    const more=await screen.findByRole("button",{name:"Show 1 more"});
    more.focus();
    fireEvent.click(more,{detail:0});
    const next=screen.getByRole("button",{name:/Read the brief/});
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute("aria-expanded")).toBe("false");
    more.focus();
    fireEvent.click(more,{detail:0});
    expect(document.activeElement).toBe(more);
    expect(screen.queryByText("Read the brief")).toBeNull();
  });
  it("lets a keyboard user reach the newly revealed ticket and leaves pointer focus alone", async()=>{
    const rows=Array.from({length:7},(_,i)=>({...linked.rows[0]!,id:String(i),key:"UX-"+(i+1),title:"Task "+(i+1)}));
    await mount({list:vi.fn(async()=>({...linked,rows}))});
    const more=await screen.findByRole("button",{name:"Show 2 more"});
    more.focus();
    fireEvent.click(more,{detail:1});
    expect(document.activeElement).toBe(more);
    fireEvent.click(more,{detail:1});
    fireEvent.click(more,{detail:0});
    expect(document.activeElement).toBe(screen.getByRole("link",{name:/Task 6/}));
  });
  it("uses the same chat target in the parent card and exposes all steps",async()=>{
    const {read,list}=await mount();
    expect((await screen.findByText("Measure tap targets")).textContent).toContain("In progress");
    expect(read.mock.calls[0]?.[0]).toEqual(target);
    expect(list.mock.calls[0]?.[0]).toEqual(target);
    expect(screen.getByText("1 of 6 done")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByText("UX-1 · In review")).toBeTruthy();
    expect(screen.getByRole("link",{name:/Approve design/}).getAttribute("href")).toBe("/plugins/tasks/tasks/task/UX-1");
    expect(document.querySelectorAll(".sp-task-mark[data-pulse]")).toHaveLength(1);
    expect(screen.getByLabelText("Plan steps").firstElementChild?.textContent).toContain("Measure tap targets");
    expect(screen.getByText("Finish notes")).toBeTruthy();
    expect(screen.queryByText("Read the brief")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Show 1 more"}));
    expect(screen.getByText("Read the brief")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Refresh tasks"}));
    await waitFor(()=>expect(list).toHaveBeenCalledTimes(2));
  });
  it.each([false,true])("keeps the parent visible from a child, compact=%s",async compact=>{
    const {read,list}=await mount({inChild:true,compact});
    expect(screen.getByRole("button",{name:"Parent · Purchase flow",pressed:true})).toBeTruthy();
    expect(await screen.findByText("Approve design")).toBeTruthy();
    expect(read.mock.calls[0]?.[0]).toEqual(target);
    expect(list.mock.calls[0]?.[0]).toEqual(target);
  });
  it("can inspect the child's own plan without mixing it with the parent's",async()=>{
    const read=vi.fn(async(params:unknown):Promise<ChatPlan>=> (params as typeof target).threadId === child.threadId ?
      {...plan,...child,source:"reported",steps:[{text:"Check spacing",status:"active"}],total:1,completed:0} : plan);
    const list=vi.fn(async(params:unknown):Promise<TaskPage>=> (params as typeof target).threadId === child.threadId ?
      {...linked,...child,rows:[]} : linked);
    await mount({inChild:true,read,list});
    expect(await screen.findByText("Measure tap targets")).toBeTruthy();
    const toggle=screen.getByRole("button",{name:"This chat"});
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(await screen.findByText("Check spacing")).toBeTruthy();
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Approve design")).toBeNull();
    expect(screen.queryByText("Measure tap targets")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:/Parent · Purchase flow/}));
    expect(await screen.findByText("Approve design")).toBeTruthy();
    expect(screen.queryByText("Check spacing")).toBeNull();
    expect(read.mock.calls.map(([arg])=>arg)).toEqual([target,child,target]);
  });
  it.each([{archivedAt:123},{visibility:"hidden"},{projectId:"another"},{deletedAt:100}])(
    "does not fall back to a child's list when its parent is unreachable %#",async parent=>{
      const {read,list}=await mount({inChild:true,parent});
      expect(screen.getByText("Tasks unavailable for this chat.")).toBeTruthy();
      expect(read).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
    });
  it("keeps plan and tracker errors separate and never renders another pane's response",async()=>{
    await mount({ read:vi.fn(async()=>({...plan,...child})),list:vi.fn(async()=>linked) });
    expect(await screen.findByText("Plan unavailable")).toBeTruthy();
    expect(screen.getByText("Approve design")).toBeTruthy();
    expect(screen.queryByText("Measure tap targets")).toBeNull();
  });
  it("pages sparse results and deduplicates linked tasks",async()=>{
    const page={board:"board",cursor:"2"};
    const list=vi.fn(async (_params:unknown):Promise<TaskPage> => linked)
      .mockResolvedValueOnce({...linked,rows:[],next:page})
      .mockRejectedValueOnce(Error("private error"));
    await mount({list});
    fireEvent.click(await screen.findByRole("button",{name:"Check more linked tasks"}));
    fireEvent.click(await screen.findByRole("button",{name:"Try again"}));
    expect(await screen.findByText("Approve design")).toBeTruthy();
    expect(list.mock.calls[2]?.[0]).toEqual({...target,page});
    expect(screen.queryByText(/private error/)).toBeNull();
  });
  it("polls only an active plan, stops while hidden and leaves Tasks alone",async()=>{
    const {read,list}=await mount();
    await screen.findByText("Measure tap targets");
    vi.useFakeTimers();
    const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
    await act(async()=>{ document.dispatchEvent(new Event("visibilitychange")); });
    await act(async()=>{ await vi.advanceTimersByTimeAsync(20000); });
    expect(read).toHaveBeenCalledOnce();
    visibility.mockReturnValue("visible");
    await act(async()=>{document.dispatchEvent(new Event("visibilitychange"));});
    expect(read).toHaveBeenCalledTimes(2);
    await act(async()=>{await vi.advanceTimersByTimeAsync(15500);});
    expect(read).toHaveBeenCalledTimes(5);
    expect(list).toHaveBeenCalledOnce();
    cleanup();
    await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});
    expect(read).toHaveBeenCalledTimes(5);
  });
  it("labels an unfinished step after a turn settles",async()=>{
    await mount({read:vi.fn(async()=>({...plan,live:false})), parent:{status:"idle"}});
    expect(await screen.findByText("Last plan")).toBeTruthy();
    expect(screen.getByText("Unfinished")).toBeTruthy();
    expect(document.querySelector("[data-pulse]")).toBeNull();
    expect(screen.queryByText("In progress")).toBeNull();
  });
  it("keeps a hidden card dormant until it actually enters the viewport", async () => {
    let setVisible!: (value: boolean) => void;
    const disconnect = vi.fn();
    vi.stubGlobal("IntersectionObserver", class {
      observe() {}
      disconnect = disconnect;
      constructor(send: (entries: {isIntersecting:boolean}[]) => void) {
        setVisible = isIntersecting => send([{isIntersecting}]);
      }
    });
    const {read,list} = await mount();
    expect(read).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    await act(async () => setVisible(true));
    expect(read).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledOnce();
    await act(async () => setVisible(false));
    await act(async () => setVisible(true));
    expect(read).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledOnce();
    cleanup();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});

const ref = "a".repeat(32) + "-" + "b".repeat(32);
const tracked = {...plan,steps:[{...steps[0]!,ref}],total:1,completed:0};
const review = () => screen.findByRole("button",{name:/Measure tap targets/});
const board = {id:"design", name:"Design"};
const savedTask = {id:"b",key:"UX-2",title:"Measure tap targets",status:"in_progress"} as const;
const prepare = (boards=[board])=>({
  read:vi.fn(async()=>tracked),list:vi.fn(async()=>({...linked,boards})),
});

describe("From checklist to BB Tasks",()=>{
  it("keeps previews read-only on Escape and Cancel, then links the exact ticket on confirmation",async()=>{
    const {save}=await mount(prepare());
    const button=await review();
    fireEvent.click(button);
    expect(await screen.findByText("Design · In progress")).toBeTruthy();
    fireEvent.keyDown(button,{key:"Escape"});
    expect(document.activeElement).toBe(button);
    expect(screen.queryByRole("group",{name:"Save checklist step"})).toBeNull();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button);
    save.mockResolvedValueOnce({status:"linked",task:savedTask});
    const accept=screen.getByRole("button",{name:"Add to BB Tasks"});
    accept.focus();
    fireEvent.click(accept);
    const link=await screen.findByRole("link",{name:/Measure tap targets/});
    expect(link.getAttribute("href")).toBe("/plugins/tasks/tasks/task/UX-2");
    expect(document.activeElement).toBe(link);
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0]![0]).toEqual({...target,ref,status:"active",live:true,board:board.id});
  });
  it("requires a choice for multiple boards and offers the native manager if none are linked",async()=>{
    const {save}=await mount(prepare([board,{id:"docs",name:"Docs"}]));
    fireEvent.click(await review());
    const add=screen.getByRole("button",{name:"Add to BB Tasks"}) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox",{name:"BB Tasks board"}),{target:{value:"docs"}});
    expect(screen.getByText("Docs · In progress")).toBeTruthy();
    fireEvent.click(add);
    await screen.findByText(/Couldn’t verify/);
    expect(save.mock.calls[0]![0]).toMatchObject({board:"docs"});
    cleanup();
    const empty=await mount(prepare([]));
    fireEvent.click(await review());
    expect(screen.getByRole("link",{name:"BB Tasks"}).getAttribute("href")).toBe("/plugins/tasks/tasks");
    expect(screen.queryByRole("button",{name:"Add to BB Tasks"})).toBeNull();
    expect(empty.save).not.toHaveBeenCalled();
  });
  it("opens one previously attached step and never renders a malformed key as a link",async()=>{
    const list=vi.fn(async()=>({...linked,rows:[savedTask,{...linked.rows[0]!,key:"../../escape"}],boards:[board]}));
    const {save}=await mount({...prepare(),list});
    const known=await screen.findByRole("link",{name:/Measure tap targets.*UX-2/});
    expect(known.getAttribute("href")).toBe("/plugins/tasks/tasks/task/UX-2");
    expect(screen.queryByRole("link",{name:/Approve design/})).toBeNull();
    expect(screen.queryByRole("button",{name:/Measure tap targets/})).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
  it("resolves saved steps off the loaded page by task ID, without re-running a board join",async()=>{
    const lookup=vi.fn(async(_params:unknown):Promise<unknown>=>({...target,ref,task:savedTask}));
    const read=vi.fn(async()=>({...tracked,steps:[{...tracked.steps[0]!,
      tracking:{ref,board:board.id,state:"linked" as const,taskId:savedTask.id}}]}));
    const {save,list}=await mount({...prepare(),read,lookup});
    const link=await screen.findByRole("link",{name:/Measure tap targets/});
    expect(link.getAttribute("href")).toBe("/plugins/tasks/tasks/task/UX-2");
    expect(lookup.mock.calls[0]![0]).toEqual({...target,ref});
    expect(list).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });
  it("recovers only the missing link and blocks replay on an uncertain result",async()=>{
    const {save}=await mount(prepare());
    save.mockResolvedValueOnce({status:"unattached",task:savedTask}).mockResolvedValueOnce({status:"unconfirmed"});
    fireEvent.click(await review());
    fireEvent.click(screen.getByRole("button",{name:"Add to BB Tasks"}));
    const retry=await screen.findByRole("button",{name:"Retry link"});
    expect(screen.getByRole("link",{name:"UX-2"}).getAttribute("href")).toBe("/plugins/tasks/tasks/task/UX-2");
    fireEvent.click(retry);
    await screen.findByText(/Creation unconfirmed/);
    expect(screen.queryByRole("button",{name:"Add to BB Tasks"})).toBeNull();
    expect(screen.queryByRole("button",{name:"Retry link"})).toBeNull();
    expect(save).toHaveBeenCalledTimes(2);
  });
  it("drops the previous chat’s delayed result when switching from the parent to this child",async()=>{
    const read=vi.fn(async (arg:unknown)=>({...tracked,...arg as typeof target}));
    const list=vi.fn(async (arg:unknown)=>({...linked,...arg as typeof target,boards:[board]}));
    const {save}=await mount({inChild:true,list,read});
    let resolve!:(value:SaveResult)=>void;
    save.mockImplementationOnce(async()=>new Promise<SaveResult>(r=>{resolve=r;}));
    fireEvent.click(await review());
    expect(screen.getByText(/parent chat “Purchase flow”/)).toBeTruthy();
    const button=screen.getByRole("button",{name:"Add to BB Tasks"});
    fireEvent.click(button);
    fireEvent.click(button);
    expect(save).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button",{name:"This chat"}));
    await review();
    await act(async()=>{resolve({status:"linked",task:savedTask});});
    expect(screen.queryByText(/UX-2/)).toBeNull();
    fireEvent.click(await review());
    expect(screen.getByText(/link the task to this chat/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Add to BB Tasks"}));
    await screen.findByText(/Couldn’t verify/);
    expect(save.mock.calls.map(([arg])=>(arg as typeof target).threadId)).toEqual([target.threadId,child.threadId]);
  });
});
