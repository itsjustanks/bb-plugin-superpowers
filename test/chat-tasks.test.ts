import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakePluginHost, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { type ChatPlan, type TaskPage, LINK_PAGE, PLAN_LIMIT } from "../lib/task-contract";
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
async function setup() {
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
    plugins:{callRpc: (async (opts: Query) => opts.outputSchema.parse(await query(opts))) as never},
  }});
  cleanup.push(() => harness.lifecycle.dispose());
  await plugin(bb);
  const b = harness.behavior;
  const read = () => b.callRpc("chat_plan",target) as Promise<ChatPlan>;
  const links = (page?:TaskPage["next"]) => b.callRpc("linked_tasks",{...target,...(page && {page})}) as Promise<TaskPage>;
  const cli = (...args:string[]) => b.runCli(["plan",...args],target);
  const provider = () => head.mockResolvedValue({pendingTodos:{sourceSeq:17,items:[{status:"completed",text:"Incorrect"}]}});
  return {live, list, events, query, head, boards, tasks, read, links, b, cli, provider};
}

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
    expect(await h.links()).toEqual({...target,next:null,rows:[{id:"one",key:"UI-1",title:"Test layout",status:"in_review"}]});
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
