import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakePluginHost, makeThreadResponse as thread } from "@get-bb/plugin-sdk/testing";
import { registerThreadContext } from "../lib/thread-context-store";
import { CONTEXT_PATH, guidanceText, type ContextBook } from "../lib/thread-context";

const chat = {threadId:"thr_lesson", projectId:"proj_demo"};
const own = {scope:"project",projectId:chat.projectId,sourceThreadId:chat.threadId,
  name:"Design",summary:"Natural light",updatedAt:101,details:"other fields",pinned:true};
const memoryRows = [
  own, {...own,scope:"global",name:"Shared",projectId:null,sourceThreadId:null},
  {...own,projectId:"proj_outside",name:"Outside"}, {...own,scope:"global",name:"Invalid"},
  {...own,name:"Peer",sourceThreadId:"thr_peer",pinned:false},
];
const snapshot = {providerSessionId:"s1",providerTurnId:"t1",usedTokens:25,contextWindowTokens:100,
  capturedAt:"2026-05-02T00:00:00Z",model:"sample",estimated:true,categories:[
    {kind:"used",label:"Skills",tokens:5,entries:[{label:"private"}]},
    {kind:"free",label:"Free",tokens:75},{kind:"reserved",label:"Auto",tokens:10},
  ]};
const usage = {usedTokens:25,modelContextWindow:100,estimated:true,snapshot};
const event = (n:number,seq:number,session="s1") => ({
  threadId:chat.threadId, type:"thread/contextWindowUsage/updated",seq,scope:{kind:"thread"},
  data:{providerThreadId:session,contextWindowUsage:{...usage,usedTokens:n,
    snapshot:{...snapshot,usedTokens:n,providerSessionId:session}}},
});
const dispose:(() => Promise<unknown>)[] = [];
afterEach(async () => { for (const close of dispose.splice(0)) await close(); });

async function suite(reuse?: unknown) {
  const row = thread({id:chat.threadId,projectId:chat.projectId,parentThreadId:"thr_parent",
    lifecycleOwnerThreadId:"thr_parent",visibility:"visible"});
  const list = vi.fn(async () => [row]);
  const memory = vi.fn(async () => ({memories:memoryRows}));
  const context = vi.fn(async (): Promise<{usage:typeof usage|null}> => ({usage}));
  const events = vi.fn(async () => [event(25,8),event(18,6),event(2,3,"s0"),event(1,2)]);
  const {bb,harness:h} = createFakePluginHost({pluginId:"superpowers",sdk:{
    threads:{list,context,events:{list:events}},plugins:{callRpc:memory},
  } as never});
  dispose.push(() => h.dispose());
  const stored = "thread-preferences:"+chat.threadId;
  const kv = bb.storage.kv;
  if (reuse) await kv.set(stored,reuse as never);
  await registerThreadContext(bb);
  const request = (params:Record<string,unknown>,owner=true) => h.fetchHttp("POST",CONTEXT_PATH,{
    experimental_caller:owner ? {kind:"owner",serverHostId:null} : {kind:"other"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify({...chat,...params}),
  });
  const read = async () => (await request({action:"read"})).json() as Promise<ContextBook>;
  const write = (expected:string|null=null,extra={}) => request({action:"save",expected,
    doing:" Natural light ",avoid:"studio flash",enabled:false,...extra});
  const emit = h.registrations.instructionProvider!;
  const storedValue = () => kv.get(stored);
  return {request,read,write,emit,storedValue,list,context,events,memory,row,h,kv};
}

describe("owner-only chat preferences", () => {
  it("has zero default instructions and does no background reads on prompt resolution",async () => {
    const s = await suite();
    expect(s.emit(chat)).toBeNull();
    expect(s.list).not.toHaveBeenCalled();
    expect(s.context).not.toHaveBeenCalled();
    expect(s.memory).not.toHaveBeenCalled();
    expect((await s.write()).status).toBe(200);
    expect(s.emit(chat)).toBeNull();
    expect((await s.read()).revisions[0]).toMatchObject({enabled:false,doing:"Natural light"});
  });
  it("contributes only the latest approved pair, to exactly this project and chat, across reloads",async () => {
    const s = await suite();
    await s.write();
    const expected = (await s.read()).revisions[0]!.revision;
    await s.write(expected,{doing:"Soft light",enabled:true});
    const reloaded = await suite(await s.storedValue());
    for (const e of [s,reloaded]) {
      expect(e.emit({...chat,threadId:"thr_parent"})).toBeNull();
      expect(e.emit({...chat,projectId:"proj_else"})).toBeNull();
      expect((await e.read()).offered).toBeNull();
      expect(e.emit(chat)).toBe(guidanceText({doing:"Soft light",avoid:"studio flash"}));
      const b = await e.read();
      expect(b.offered?.revision).toBe(b.revisions[0]?.revision);
      expect(e.memory).not.toHaveBeenCalled();
      await e.write(b.revisions[0]!.revision,{enabled:false});
      expect(e.emit(chat)).toBeNull();
    }
  });
  it("requires owner access on every operation and rejects extra fields and hidden or moved chats",async () => {
    const s = await suite();
    for (const action of ["read","clear","save","memory","usage"])
      expect((await s.request({action},false)).status).toBe(403);
    expect(s.list).not.toHaveBeenCalled();
    expect((await s.request({action:"read",other:1})).status).toBe(400);
    expect((await s.request({action:"read",projectId:"proj_else"})).status).toBe(404);
    s.row.archivedAt = 10;
    expect((await s.write()).status).toBe(404);
    expect(await s.storedValue()).toBeUndefined();
  });
  it("blocks stale editors, including after clearing and starting over",async () => {
    const s = await suite();
    const results = await Promise.all([s.write(),s.write()]);
    expect(results.map(r => r.status).sort()).toEqual([200,409]);
    const expected = (await s.read()).revisions[0]?.revision;
    expect((await s.request({action:"clear",expected})).status).toBe(200);
    await s.write();
    expect((await s.request({action:"clear",expected})).status).toBe(409);
  });
  it("keeps five versions, purges history and drops active instructions when the chat is deleted",async () => {
    const s = await suite();
    let expected:string|null = null;
    for (let i=0;i<7;i++) {
      await s.write(expected,{doing:"Sample "+i,enabled:true});
      expected = (await s.read()).revisions[0]!.revision;
    }
    expect((await s.read()).revisions.map(r=>r.doing)).toEqual([6,5,4,3,2].map(i=>"Sample "+i));
    await s.request({action:"clear",expected});
    expect(await s.read()).toMatchObject({revisions:[],offered:null});
    expect(s.emit(chat)).toBeNull();
    await s.write(null,{enabled:true});
    await s.h.emitThreadEvent("thread.deleted",{thread:s.row} as never);
    expect(s.emit(chat)).toBeNull();
    expect(await s.storedValue()).toBeUndefined();
  });
  it("never activates notes after failed storage and rejects oversize, empty and credential-like values",async () => {
    const s = await suite();
    for (const doing of ["x".repeat(401),"   ","api_key=fictional-placeholder"])
      expect((await s.write(null,{doing,avoid:""})).status).toBe(400);
    vi.spyOn(s.kv,"set").mockRejectedValueOnce(new Error("Unavailable"));
    expect((await s.write(null,{enabled:true})).status).toBe(503);
    expect(s.emit(chat)).toBeNull();
  });
});

describe("in-context provenance", () => {
  it("shows only scoped summaries with a separate saved-here count, excluding details and hidden identifiers",async () => {
    const s = await suite();
    const read = (scope:string) => s.request({action:"memory",scope,offset:0});
    const response = await read("here");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({counts:{here:1,project:2,global:1},rows:[{
      here:true,scope:"project",name:"Design",summary:"Natural light",pinned:true,updatedAt:101,
    }]});
    expect(await (await read("global")).text()).toContain("Shared");
    const project = await (await read("project")).text();
    expect(project).toContain("Peer");
    expect(project).not.toMatch(/other fields|Outside|thr_peer|Invalid/);
    expect(s.context).not.toHaveBeenCalled();
  });
  it("rechecks the thread after the Memory read",async () => {
    const s = await suite();
    s.list.mockResolvedValueOnce([s.row]).mockResolvedValueOnce([]);
    expect((await s.request({action:"memory",scope:"here",offset:0})).status).toBe(404);
  });
  it("keeps only used categories and comparable readings, omitting entries, model and session IDs",async () => {
    const s = await suite();
    expect(await (await s.request({action:"usage"})).json()).toEqual({
      used:25,limit:100,estimated:true,recent:[18,25],
      breakdown:{capturedAt:snapshot.capturedAt,used:25,categories:[{label:"Skills",tokens:5}]},
    });
    expect(s.events).toHaveBeenCalledWith({threadId:chat.threadId,limit:32,order:"desc",types:["thread/contextWindowUsage/updated","turn/started"]});
    expect(s.memory).not.toHaveBeenCalled();
  });
  it("distinguishes missing usage, stale categories, changed sessions and missing history",async () => {
    const s = await suite();
    const read = async () => (await s.request({action:"usage"})).json();
    s.context.mockResolvedValueOnce({usage:null});
    expect(await read()).toBeNull();
    s.context.mockResolvedValueOnce({usage:{...usage,usedTokens:30}});
    expect(await read()).toMatchObject({used:30,breakdown:{used:25},recent:[]});
    s.context.mockResolvedValueOnce({usage:{...usage,modelContextWindow:900}});
    expect(await read()).toMatchObject({breakdown:null,recent:[]});
    s.events.mockResolvedValueOnce([event(25,8,"s2")]);
    expect(await read()).toMatchObject({recent:[]});
    s.events.mockRejectedValueOnce(Error("Offline"));
    expect(await read()).toMatchObject({used:25,recent:[]});
  });
  it("excludes nested or unverified agent readings and follows increments without snapshots",async () => {
    const s = await suite();
    const root = {kind:"turn",turnId:"root"};
    const child = {kind:"turn",turnId:"nested"};
    const start = (seq:number,scope:typeof root,nested:boolean) => ({
      threadId:chat.threadId,type:"turn/started",seq,scope,data:{parentToolCallId:nested?"tool":null},
    });
    s.events.mockResolvedValueOnce([
      {...event(25,9),scope:root,data:{providerThreadId:"s1",contextWindowUsage:{...usage,snapshot:undefined}}},
      {...event(5,8),scope:child}, start(7,child,true),
      {...event(20,6),scope:root}, start(5,root,false),
      {...event(90,1),scope:{kind:"turn",turnId:"unknown"}},
    ] as never);
    expect(await (await s.request({action:"usage"})).json()).toMatchObject({recent:[20,25]});
  });
});
