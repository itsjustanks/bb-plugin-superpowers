import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakePluginHost, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { type ChatPlan, type TaskPage, type SaveStep, LINK_PAGE, PLAN_LIMIT } from "../lib/task-contract";
import plugin from "../server";

const target = { threadId: "thr_primary", projectId: "proj_studio" };
const { threadId, projectId } = target;
const scope = { kind: "turn", turnId: "real" };
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const dispose of cleanup.splice(0)) await dispose(); });
const steps = [
  { step: "Draft", status: "completed" },
  { step: " Test\n\u202e   mobile ", status: "active" },
  { step: "Fix retry", status: "failed" },
  { step: "Write notes" },
];
const event = {
  threadId, scope, type: "item/completed", seq: 17,
  data: { item: { type: "planSteps", steps, explanation: "Private plan notes" } },
};
const task = { id:"one", title:"Test layout", projectId:"board", key:"UI-1", status:"in_review", description:"Hidden description" };
type Query = { method: string; pluginId: string; input: Record<string,string>; outputSchema: {parse(raw:unknown):unknown} };
async function setup(tasksEnabled=true) {
  const live = makeThreadResponse({ id:threadId, projectId, status:"active", visibility:"visible", archivedAt:null, deletedAt:null });
  const list = vi.fn(async () => [live]);
  const head = vi.fn(async (): Promise<unknown> => ({ pendingTodos: null }));
  const events = vi.fn(async ({types}: {types:string[]}): Promise<unknown[]> =>
    types[0] === "turn/started" ? [{scope,threadId,type:"turn/started",data:{}}] : [event]);
  const boards = [{id:"foreign",linkedBbProjectId:"another"},{id:"board",linkedBbProjectId:projectId}];
  const tasks = [task];
  const query = vi.fn(async ({method, input}: Query):Promise<unknown> => {
    if (method === "listProjects") return { projects: boards };
    if (method === "listTasks") return { tasks, nextCursor:null };
    if (method === "listTaskThreads") return {taskThreads: [
      { taskId:input.taskId, threadId:input.taskId === "one" ? threadId : "thr_child" },
      { taskId:"unrelated", threadId },
    ]};
    throw Error("Unexpected method");
  });
  const {bb,harness} = createFakePluginHost({pluginId:"superpowers",sdk:{
    threads:{ list:list as never, experimental_headState:head as never,events:{ list:events } as never },
    plugins:{list:vi.fn(async()=>({plugins:tasksEnabled?[{id:"tasks",enabled:true}]:[]})) as never,callRpc: (async (opts: Query) => opts.outputSchema.parse(await query(opts))) as never},
  }});
  cleanup.push(() => harness.lifecycle.dispose());
  await plugin(bb);
  const b = harness.behavior;
  const read = () => b.callRpc("chat_plan",target) as Promise<ChatPlan>;
  const links = (page?:TaskPage["next"]) => b.callRpc("linked_tasks",{...target,...(page && {page})}) as Promise<TaskPage>;
  const cli = (...args:string[]) => b.runCli(["plan",...args],target);
  const provider = () => head.mockResolvedValue({pendingTodos:{sourceSeq:17,items:[{status:"completed",text:"Incorrect"}]}});
  return {live, list, events, query, head, boards, tasks, read, links, b, cli, provider, kv:bb.storage.kv};
}

it("reports a missing Tasks plugin separately from an empty board or a failed read",async()=>{
  const h=await setup(false);
  h.query.mockRejectedValueOnce(Error("missing plugin"));
  expect(await h.links()).toEqual({...target,unavailable:"off",rows:[],next:null});
});
it("routes browser-status through the registered CLI without running any browser actions", async () => {
  const h = await setup();
  const result = await h.b.runCli(["browser-status"],target);
  expect(result.exitCode).toBe(0);
  expect(JSON.parse(result.stdout ?? "")).toMatchObject({
    activeSessions:0, connectedProfiles:0, bridge:"unknown", desktopInstances:0,
  });
  expect(h.query.mock.calls.map(([q]) => q.method).sort()).toEqual(["browserState","list"]);
  h.query.mockClear();
  expect((await h.b.runCli(["browser-status", "--open"],target)).exitCode).toBe(1);
  expect(h.query).not.toHaveBeenCalled();
});

describe("A task plan belongs to one chat and one turn", () => {
  it("uses an exact native event, retaining failures and dropping explanations", async () => {
    const h=await setup();
    h.provider();
    const row=await h.read();
    expect(row).toMatchObject({ ...target, source:"provider", total:4, live:true });
    expect(row.steps.map(s=>s.status)).toEqual(["active","failed","pending","completed"]);
    expect(row.completed).toBe(1);
    expect(row.steps[0]?.text).toBe("Test mobile");
    expect(JSON.stringify(row)).not.toContain("Private");
    expect(h.events).toHaveBeenCalledWith(expect.objectContaining({ threadId, afterSeq:16, beforeSeq:18, limit:1 }));
    h.live.status="idle";
    expect(await h.read()).toMatchObject({...row,live:false});
    expect(h.head).toHaveBeenCalledOnce();
  });
  it.each([
    { threadId: "thr_another" }, { seq: 18 }, { scope: {kind:"thread"} },
    { scope: {kind:"turn",turnId:"yesterday"} },
    { data: {item:{...event.data.item,parentToolCallId:"nested"}} },
    { data: {item:{type:"toolCall",output:"not a step"}} },
  ])("rejects an unverified plan %#", async change => {
    const h=await setup();
    h.provider();
    h.events.mockResolvedValueOnce([{type:"turn/started",scope,threadId,data:{}}])
      .mockResolvedValueOnce([{...event,...change}]);
    expect((await h.read()).steps).toEqual([]);
  });
  it("bounds the list and strings",async()=>{
    const h=await setup();
    h.provider();
    h.events.mockResolvedValueOnce([{type:"turn/started",scope,threadId,data:{}}])
      .mockResolvedValueOnce([{...event,type:"turn/plan/updated",data:{plan:[
        ...Array(89).fill({step:"Finished",status:"completed"}),{step:"a".repeat(300),status:"active"},
      ]}}]);
    const plan=await h.read();
    expect(plan.steps).toHaveLength(PLAN_LIMIT);
    expect(plan.steps[0]?.text.length).toBe(240);
    expect(plan.total).toBe(90);
    expect(plan.completed).toBe(89);
    expect(plan.steps[0]?.status).toBe("active");
  });
  it("can report progress for a provider with no plan, without writing to BB Tasks",async()=>{
    const h=await setup();
    expect((await h.read()).steps).toEqual([]);
    expect((await h.cli("done Inspect","doing Implement","todo Verify")).exitCode).toBe(0);
    expect(await h.read()).toMatchObject({source:"reported",live:true,total:3});
    expect((await h.cli("done Inspect","blocked Waiting for approval")).exitCode).toBe(0);
    expect((await h.read()).steps.map(s=>s.status)).toEqual(["blocked","completed"]);
    expect(h.query).not.toHaveBeenCalled();
    h.provider();
    expect((await h.read()).source).toBe("provider");
  });
  it("never shows a previous turn as this turn, even during a read",async()=>{
    const h=await setup();
    await h.cli("doing Before");
    h.events.mockResolvedValue([{threadId,type:"turn/started",scope:{...scope,turnId:"different"},data:{}}]);
    expect((await h.read()).steps).toEqual([]);
    h.provider();
    h.events.mockResolvedValueOnce([{type:"turn/started",threadId,scope,data:{}}]).mockResolvedValueOnce([event]);
    expect((await h.read()).steps).toEqual([]);
  });
  it("checks beyond bursts of nested agent starts without scanning ordinary turns",async()=>{
    const h=await setup();
    h.provider();
    const nested = { type:"turn/started", threadId, scope:{...scope,turnId:"other"},data:{parentToolCallId:"agent"} };
    h.events.mockResolvedValueOnce([{...nested,seq:32}])
      .mockResolvedValueOnce([...Array(12).fill(nested),{type:"turn/started",scope,threadId,data:{}}]);
    expect((await h.read()).source).toBe("provider");
    expect(h.events).toHaveBeenCalledWith(expect.objectContaining({limit:1,types:["turn/started"]}));
    expect(h.events).toHaveBeenCalledWith(expect.objectContaining({limit:100,beforeSeq:32}));
  });
  it("does not announce a replacement for an existing provider plan",async()=>{
    const h=await setup();
    h.provider();
    expect(await h.cli("doing Hidden")).toMatchObject({exitCode:1,stderr:expect.stringContaining("provider plan")});
    expect((await h.read()).source).toBe("provider");
    h.head.mockResolvedValue({pendingTodos:null});
    expect((await h.read()).source).toBeNull();
  });
  it("allows a fallback checklist when a provider clears its plan",async()=>{
    const h=await setup();
    h.provider();
    h.events.mockImplementation(async({types})=>types[0]==="turn/started" ?
      [{type:"turn/started",threadId,scope,data:{}}] : [{...event,data:{item:{...event.data.item,steps:[]}}}]);
    expect((await h.cli("doing Real work")).exitCode).toBe(0);
    expect((await h.read()).source).toBe("reported");
  });
  it("tells child chats where to find their own checklist",async()=>{
    const h=await setup();
    h.live.parentThreadId="thr_parent";
    expect(await h.cli("doing Check spacing")).toMatchObject({exitCode:0,stdout:expect.stringContaining("This chat")});
    expect(await h.read()).toMatchObject({...target,source:"reported",total:1});
  });
  it("discards a checklist if the originating turn changes before the update",async()=>{
    const h=await setup();
    h.events.mockResolvedValueOnce([{threadId,scope,type:"turn/started",data:{}}])
      .mockResolvedValueOnce([{threadId,scope:{...scope,turnId:"newer"},type:"turn/started",data:{}}]);
    expect((await h.cli("doing Stale")).exitCode).not.toBe(0);
    expect((await h.read()).source).toBeNull();
  });
  it("cannot target another thread, inactive chat, foreign project or a canceled request", async()=>{
    const h=await setup();
    for (const args of [[],["other thing"],["doing "],["doing x","--thread"],["doing "+"x".repeat(241)]])
      expect((await h.cli(...args)).exitCode).not.toBe(0);
    expect((await h.b.runCli(["plan","doing Demo"])).exitCode).not.toBe(0);
    expect((await h.b.runCli(["plan","doing Demo"],{...target,signal:AbortSignal.abort()})).exitCode).not.toBe(0);
    expect((await h.b.runCli(["plan","doing Demo"],{...target,projectId:"other"})).exitCode).not.toBe(0);
    h.live.status="idle";
    expect((await h.cli("doing Demo")).exitCode).not.toBe(0);
    expect((await h.read()).steps).toEqual([]);
    expect(h.head).not.toHaveBeenCalled();
  });
});

describe("Tasks links",()=>{
  it("keeps only verified bindings and public labels from this project",async()=>{
    const h=await setup();
    h.tasks.push({...task,id:"sub",title:"Child task"},{...task,id:"hidden",projectId:"foreign"});
    expect(await h.links()).toEqual({...target,next:null,boards:[{id:"board",name:"board"}],
      rows:[{id:"one",key:"UI-1",title:"Test layout",status:"in_review"}]});
    expect(h.query.mock.calls.map(([q])=>[q.pluginId,q.method,q.input])).toEqual([
      ["tasks","listProjects",{}],["tasks","listTasks",{projectId:"board",limit:LINK_PAGE}],
      ["tasks","listTaskThreads",{taskId:"one"}],["tasks","listTaskThreads",{taskId:"sub"}],
    ]);
  });
  it("continues through sparse pages and other boards linked to the project",async()=>{
    const h=await setup();
    h.boards.push({id:"next",linkedBbProjectId:projectId});
    h.query.mockResolvedValueOnce({projects:h.boards}).mockResolvedValueOnce({tasks:[],nextCursor:"page-2"});
    const first=await h.links();
    expect(first).toMatchObject({rows:[],next:{board:"board",cursor:"page-2"}});
    const second=await h.links(first.next);
    expect(second.next).toEqual({board:"next"});
    expect(h.query.mock.calls[3]?.[0].input.cursor).toBe("page-2");
    await expect(h.links({board:"foreign"})).rejects.toThrow();
  });
  it("rejects altered targets before any reads and withdrawn visibility before delivery",async()=>{
    const h=await setup();
    await expect(h.b.callRpc("linked_tasks",{...target,projectId:"foreign"})).rejects.toThrow();
    await expect(h.b.callRpc("chat_plan",{...target,projectId:"foreign"})).rejects.toThrow();
    expect(h.head).not.toHaveBeenCalled();
    expect(h.query).not.toHaveBeenCalled();
    h.list.mockResolvedValueOnce([h.live]).mockResolvedValueOnce([]);
    await expect(h.links()).rejects.toThrow();
  });
  it("does not confuse missing plugin access with a verified empty project",async()=>{
    const h=await setup();
    h.query.mockRejectedValueOnce(Error("sensitive details"));
    await expect(h.links()).rejects.toThrow("Linked tasks unavailable");
    h.boards.pop();
    expect(await h.links()).toMatchObject({rows:[],next:null});
  });
});

async function tracking() {
  const h = await setup();
  await h.cli("todo Later", "doing Measure", "done Before");
  const initial = await h.read();
  const step = initial.steps[0]!;
  const input: SaveStep = {...target, board:"board", ref:step.ref!, status:step.status, live:true};
  const ticket = {...task, title:step.text, status:"in_progress"};
  const attach = vi.fn(async (_: Query["input"]) => ({threadId}));
  const create = vi.fn(async (_: Query["input"]): Promise<unknown> => ({ok:true,task:ticket}));
  const binding = {linked:false};
  const lookup = vi.fn(async () => ({task:ticket}));
  h.query.mockImplementation(async ({method,input}) => {
    switch (method) {
      case "listProjects": return {projects:h.boards};
      case "createTask": return create(input);
      case "getTask": return lookup();
      case "listTaskThreads": return {taskThreads:binding.linked ? [{threadId,taskId:ticket.id,liveStatus:"working"}] : []};
      case "taskThreadsAttach": {
        const ack = await attach(input);
        binding.linked = true;
        return ack;
      }
      default: throw Error(method);
    }
  });
  return {...h, ticket, input, initial, attach, create, lookup, binding,
    save:(extra: Partial<SaveStep>={}) => h.b.callRpc("save_plan_step",{...input,...extra})};
}

describe("Explicit task creation and attachment", () => {
  it("uses the saved board, step and chat, coalesces double saves, and persists IDs only", async()=>{
    const h = await tracking();
    const [first, again] = await Promise.all([h.save(),h.save()]);
    expect(first).toEqual({status:"linked",task:{id:"one",key:"UI-1",title:"Measure",status:"in_progress",working:true}});
    expect(again).toEqual(first);
    expect(h.create.mock.calls).toEqual([[{projectId:"board",title:"Measure",status:"in_progress"}]]);
    expect(h.attach.mock.calls).toEqual([[{threadId,taskId:"one"}]]);
    const stored = JSON.stringify(await h.kv.get("tracked-steps:"+threadId));
    expect(stored).toContain("one");
    expect(stored).not.toMatch(/Measure|Later|Before|Hidden description/);
    expect((await h.read()).steps[0]?.tracking).toMatchObject({state:"linked",taskId:"one"});
    expect(h.query.mock.calls.every(([q])=>q.pluginId==="tasks")).toBe(true);
  });
  it("keeps identity through reordered progress without updating the saved status",async()=>{
    const h = await tracking();
    await h.save();
    await h.cli("doing Later", "done Measure", "done Before");
    expect((await h.read()).steps[1]?.ref).toBe(h.input.ref);
    expect(await h.save()).toEqual({status:"changed"});
    expect(await h.save({status:"completed"})).toMatchObject({status:"linked",task:{status:"in_progress"}});
    expect(h.create).toHaveBeenCalledOnce();
    expect(h.attach).toHaveBeenCalledOnce();
  });
  it("rejects forged titles, another project, board, turn, changed step or plugin caller",async()=>{
    const h=await tracking();
    await expect(h.b.callRpc("save_plan_step",{...h.input,title:"Inject"})).rejects.toThrow();
    expect(await h.b.callRpc("save_plan_step",h.input,{experimental_caller:{kind:"plugin",pluginId:"other"}}))
      .toEqual({status:"unavailable"});
    expect(await h.save({board:"foreign"})).toEqual({status:"changed"});
    expect(await h.save({projectId:"another"})).toEqual({status:"changed"});
    expect(await h.save({threadId:"thr_other"})).toEqual({status:"unavailable"});
    await h.cli("doing New work");
    expect(await h.save()).toEqual({status:"changed"});
    await h.cli("doing Measure");
    h.events.mockResolvedValue([{threadId,scope:{...scope,turnId:"later"},type:"turn/started",data:{}}]);
    expect(await h.save()).toEqual({status:"changed"});
    expect(h.create).not.toHaveBeenCalled();
    expect(h.attach).not.toHaveBeenCalled();
  });
  it("retains the task id across an interrupted attach and never undoes a later detach",async()=>{
    const h=await tracking();
    h.attach.mockRejectedValueOnce(Error("Private error"));
    expect(await h.save()).toMatchObject({status:"unattached",task:{key:"UI-1"}});
    expect(await h.save()).toMatchObject({status:"linked",task:{key:"UI-1"}});
    h.binding.linked=false;
    expect(await h.save()).toEqual({status:"detached"});
    expect(h.create).toHaveBeenCalledOnce();
    expect(h.attach).toHaveBeenCalledTimes(2);
  });
  it("recovers an acknowledged attachment even when its first response is lost",async()=>{
    const h=await tracking();
    h.attach.mockImplementationOnce(async()=>{h.binding.linked=true;throw Error("Disconnected");});
    expect(await h.save()).toMatchObject({status:"linked"});
    expect(await h.save()).toMatchObject({status:"linked",task:{id:"one"}});
    expect(h.attach).toHaveBeenCalledOnce();
    expect(h.create).toHaveBeenCalledOnce();
  });
  it("retains the acknowledgement if a subsequent visibility check fails and the owner detaches",async()=>{
    const h=await tracking();
    h.attach.mockImplementationOnce(async()=>{
      h.list.mockRejectedValueOnce(Error("check failed"));
      return {threadId};
    });
    expect(await h.save()).toEqual({status:"unavailable"});
    h.binding.linked=false;
    expect(await h.save()).toEqual({status:"detached"});
    expect(h.attach).toHaveBeenCalledOnce();
    expect(h.create).toHaveBeenCalledOnce();
  });
  it("checks the exact saved task beyond the first page and reuses its ID on a later turn",async()=>{
    const h=await tracking();
    await h.save();
    h.events.mockResolvedValue([{threadId,scope:{...scope,turnId:"next"},type:"turn/started",data:{}}]);
    await h.cli("todo First", "doing Measure");
    const step=(await h.read()).steps[0]!;
    expect(step.ref).not.toEqual(h.input.ref);
    expect(step.tracking).toMatchObject({state:"linked",taskId:h.ticket.id});
    h.ticket.key="UI-20";
    const request={...target,ref:step.ref!};
    expect(await h.b.callRpc("tracked_task",request)).toMatchObject({...request,task:{key:"UI-20"}});
    expect(await h.b.callRpc("tracked_task",{...target,ref:h.input.ref})).toMatchObject({task:null});
    expect(await h.save({ref:step.ref!})).toMatchObject({status:"linked",task:{key:"UI-20"}});
    h.binding.linked=false;
    expect(await h.b.callRpc("tracked_task",request)).toMatchObject({task:null});
    h.binding.linked=true;
    h.boards.pop();
    expect(await h.b.callRpc("tracked_task",request)).toMatchObject({task:null});
    expect(h.create).toHaveBeenCalledOnce();
    expect(h.attach).toHaveBeenCalledOnce();
  });
  it("does not replay an uncertain create, even if the same request arrives again",async()=>{
    const h=await tracking();
    h.create.mockRejectedValueOnce(Error("Private error"));
    expect(await h.save()).toEqual({status:"unconfirmed"});
    expect(await h.save()).toEqual({status:"unconfirmed"});
    expect(h.create).toHaveBeenCalledOnce();
    expect(h.attach).not.toHaveBeenCalled();
  });
  it("distinguishes an explicit rejection and stops when an existing task moves to another board",async()=>{
    const h=await tracking();
    h.create.mockResolvedValueOnce({ok:false,error:"private"});
    expect(await h.save()).toEqual({status:"rejected"});
    h.lookup.mockResolvedValueOnce({task:{...h.ticket,projectId:"foreign"}});
    expect(await h.save()).toEqual({status:"detached"});
    expect(h.create).toHaveBeenCalledTimes(2);
    expect(h.attach).not.toHaveBeenCalled();
  });
  it("never sends a ticket before a durable reservation or after losing the chat",async()=>{
    const h=await tracking();
    vi.spyOn(h.kv,"set").mockRejectedValueOnce(Error("write failed"));
    expect(await h.save()).toEqual({status:"unavailable"});
    expect(h.create).not.toHaveBeenCalled();
    h.create.mockImplementationOnce(async()=>{ h.list.mockResolvedValue([]); return {ok:true,task:h.ticket}; });
    expect(await h.save()).toEqual({status:"unavailable"});
    expect(h.attach).not.toHaveBeenCalled();
  });
  it("distinguishes identical step labels and copies only the selected step",async()=>{
    const h=await tracking();
    await h.cli("todo Measure","done Measure");
    const {steps}=await h.read();
    expect(steps[0]?.ref).not.toEqual(steps[1]?.ref);
    await h.save({ref:steps[1]!.ref!,status:"completed"});
    expect(h.create.mock.calls[0]?.[0]).toEqual({title:"Measure",projectId:"board",status:"done"});
  });
});
