import { describe, expect, it, vi } from "vitest";
import plugin from "../server";
import { defaultProfile } from "../lib/assistant";
import { buildChats, childTree, matchesRule } from "../lib/model";
import { emptyRule } from "../lib/folders";
import { mainCandidates, withMainChats } from "../lib/main-chat";
import { openingReference } from "../lib/provider-store";
import { nativeThread, pinOwner, projectSessions } from "../lib/provider-sessions";
import { thread } from "./fixtures";

const environment = { id:"env_demo", name:"Demo", path:null, branchName:null, isWorktree:false, providerId:null, workspaceDisplayKind:null };
const from = "thr_prior", to = "thr_after";
const prior = thread(from, {createdAt:10, environment,isPinned:true,pinnedAt:7,pinSortKey:"a",sectionId:"inbox"});
const after = thread(to, {createdAt:20, environment,providerId:"codex"});
const edge = { from,to,separate:false };
function request(id=from) {
  const header = "Continue from @thread:" + id;
  return { source:"spawn",initiator:"user", senderThreadId:null, target:{kind:"thread-start"},
    input:[{type:"text",text:header+"\n\nNext question",mentions:[{start:14,end:header.length,
      resource:{kind:"thread",threadId:id,projectId:"proj_a"}}]}] };
}
function fake() {
  const rows = [prior,after].map(t=>({...t,visibility:"visible", environmentId:environment.id,deletedAt:null}));
  const events = vi.fn(async ():Promise<unknown[]>=>[{type:"client/turn/requested",data:request()}]);
  const list = vi.fn(async()=>rows);
  const pub = vi.fn();
  const values = new Map<string, unknown>();
  const handlers = new Map<string,(v:unknown)=>Promise<unknown>>();
  const listeners = new Map<string,(v:unknown)=>unknown>();
  const settings = {assistantThreadId:from,groupProviderSwitches:true};
  plugin({
    sdk:{threads:{list,events:{list:events}}},
    events:{on:(name:string,callback:(v:unknown)=>unknown)=>listeners.set(name,callback)},
    settings:{define:()=>({get:async()=>settings,experimental_set:async(values:object)=>Object.assign(settings,values),onChange:()=>{}})},
    storage:{kv:{get:async(k:string)=>values.get(k),set:async(k:string,v:unknown)=>values.set(k,v)}},
    realtime:{publish:pub},
    rpc:{register:(_:unknown,methods:Record<string,(v:unknown)=>Promise<unknown>>)=>{
      for(const [k,v] of Object.entries(methods)) handlers.set(k,v);
    }},
  } as never);
  const emit = (name:string)=>listeners.get(name)!({thread:rows[1]});
  const call = (name:string,payload:unknown=null)=>handlers.get(name)!(payload);
  return {events,list,rows,pub,values,call,emit,settings};
}

describe("recognising a BB provider change",()=>{
  it("only accepts the opening handoff with its exact structured resource range",()=>{
    const r=request(),i=r.input[0]!,m=i.mentions[0]!;
    expect(openingReference(r)).toEqual({id:from,projectId:"proj_a"});
    for(const item of [{...i,text:"See "+i.text},{...i,mentions:[]},{...i,text:i.text.replace("\n\n"," more ")},
      {...i,mentions:[{...m,end:4}]},{...i,mentions:[{...m,start:0}]},
      {...i,mentions:[{...m,resource:{...m.resource,kind:"file"}}]}])
      expect(openingReference({...r,input:[item]})).toBeUndefined();
    for(const value of [null,[],{},request("file/a"),{...r,initiator:"agent"},{...r,source:"resume"},
      {...r,target:{kind:"existing"}},{...r,senderThreadId:"thr_actor"}]) expect(openingReference(value)).toBeUndefined();
  });
  it("does not inspect existing conversations. Captures once on a new start and never retains input",async()=>{
    const h=fake();
    await h.emit("thread.active");
    expect(h.events).not.toHaveBeenCalled();
    await h.emit("thread.created");
    h.events.mockResolvedValueOnce([]);
    await h.emit("experimental_thread.events");
    await h.emit("thread.active");
    for(let n=0;n<10;n++) await h.emit("experimental_thread.events");
    expect(h.events).toHaveBeenCalledTimes(2);
    expect(h.events).toHaveBeenCalledWith({threadId:to,limit:1,order:"asc",types:["client/turn/requested"]});
    expect(h.list).toHaveBeenCalledWith({threadIds:[from,to],archived:false,limit:2});
    expect(h.pub).toHaveBeenCalledOnce();
    expect([...h.values.values()]).toEqual([{links:[edge],revision:1}]);
  });
  it("deduplicates live delivery and manual checks, and never silently rejoins a separated pair",async()=>{
    const h=fake();
    const check=()=>h.call("switch_check",{threadId:to});
    expect(await Promise.all([check(),check()])).toEqual([{linked:false},{linked:false}]);
    expect(h.events).not.toHaveBeenCalled();
    expect(h.values.size).toBe(0);
    expect(h.pub).not.toHaveBeenCalled();
    await h.emit("thread.created");
    await h.emit("thread.active");
    expect(await check()).toEqual({linked:true});
    expect(h.events).toHaveBeenCalledOnce();
    expect(h.pub).toHaveBeenCalledOnce();
    for(const threadId of [from,to])expect(await h.call("switch_protected",{threadId})).toBe(true);
    await h.call("switch_set",{...edge,separate:true});
    expect(await check()).toEqual({linked:false});
    expect(await h.call("switch_protected",{threadId:to})).toBe(false);
    expect(await h.call("switch_set",edge)).toEqual({revision:3,links:[edge]});
    await expect(h.call("switch_set",{...edge,from:"thr_stranger"})).rejects.toThrow();
  });
  it("rechecks both sides of a provider link without removing its history",async()=>{
    const h=fake();
    await h.emit("thread.created");
    await h.emit("thread.active");
    const protectedRow=(threadId:string)=>h.call("switch_protected",{threadId});
    expect(await protectedRow(from)).toBe(true);
    Object.assign(h.rows[1]!,{archivedAt:42});
    expect(await protectedRow(from)).toBe(false);
    expect(h.list).toHaveBeenLastCalledWith({threadIds:[to],archived:true,limit:1});
    Object.assign(h.rows[1]!,{archivedAt:null});
    expect(await protectedRow(from)).toBe(true);
    Object.assign(h.rows[0]!,{archivedAt:55});
    expect(await protectedRow(to)).toBe(false);
    expect(h.pub).toHaveBeenCalledOnce();
    expect(await h.call("switches_get")).toEqual({revision:1,links:[edge]});
  });
  it("keeps a link protected when the other session cannot be verified",async()=>{
    const h=fake();
    await h.emit("thread.created");
    await h.emit("thread.active");
    const guarded=()=>h.call("switch_protected",{threadId:from});
    h.list.mockRejectedValueOnce(new Error("offline"));
    expect(await guarded()).toBe(true);
    h.list.mockResolvedValueOnce([]);
    expect(await guarded()).toBe(true);
    for(const patch of [{visibility:"hidden"},{deletedAt:45},{archivedAt:0},{archivedAt:null}]) {
      Object.assign(h.rows[1]!,{visibility:"visible",deletedAt:null,archivedAt:44},patch);
      expect(await guarded()).toBe(true);
    }
  });
  it("requires every peer in a chain to be archived and rechecks the link revision",async()=>{
    const h=fake();
    const next={from:to,to:"thr_third",separate:false};
    const key="provider-switches";
    const state={revision:2,links:[edge,next]};
    h.values.set(key,state);
    const guarded=()=>h.call("switch_protected",{threadId:to});
    Object.assign(h.rows[0]!,{archivedAt:32});
    expect(await guarded()).toBe(true);
    expect(h.list).toHaveBeenLastCalledWith({threadIds:[from,next.to],archived:true,limit:2});
    Object.assign(h.rows[1]!,{id:next.to,archivedAt:38});
    expect(await guarded()).toBe(false);
    h.list.mockImplementationOnce(async()=>{
      h.values.set(key,{...state,revision:3});
      return h.rows;
    });
    expect(await guarded()).toBe(true);
    expect(h.pub).not.toHaveBeenCalled();
  });
  it("disabling recognition avoids even reading the first request",async()=>{
    const h=fake();
    h.settings.groupProviderSwitches=false;
    await h.emit("thread.created");await h.emit("thread.active");
    expect(h.events).not.toHaveBeenCalled();
    expect(h.pub).not.toHaveBeenCalled();
  });
  it.each([
    {providerId:"claude-code"}, {projectId:"other"}, {environmentId:"elsewhere"}, {environmentId:null},
    {parentThreadId:"thr_deeper"}, {originKind:"fork"}, {sourceThreadId:from}, {lifecycleOwnerThreadId:from},
    {originPluginId:"some-plugin"}, {visibility:"hidden"}, {archivedAt:20}, {deletedAt:20}, {createdAt:5},
  ])("keeps separate when the target has %o",async patch=>{
    const h=fake();Object.assign(h.rows[1]!,patch);
    await h.emit("thread.created");
    await h.emit("thread.active");
    expect(await h.call("switch_check",{threadId:to})).toEqual({linked:false});
    expect(h.values.size).toBe(0);
  });
});

describe("the projected hierarchy",()=>{
  it("opens the newest session, keeping pin order, folder membership and existing children",()=>{
    const original = thread("thr_old_worker",{parentThreadId:from});
    const worker = thread("thr_new_worker",{parentThreadId:to});
    const source = [prior,original,after,worker];
    const row=buildChats(projectSessions(source,[edge]),[])[0]!;
    expect(row.thread.id).toBe(to);
    expect(row.thread.isPinned).toBe(true);
    expect(row.thread.pinSortKey).toBe("a");
    expect(pinOwner(row.thread)).toBe(from);
    expect(row.thread.sectionId).toBe("inbox");
    expect(nativeThread(row.thread)).toBe(after);
    expect(nativeThread(row.children.find(t=>t.id===from)!)).toBe(prior);
    expect(mainCandidates(row)).toEqual([worker]);
    expect(childTree(row).map(n=>[n.thread.id,n.depth])).toEqual([[worker.id,1],[from,1],[original.id,2]]);
    expect(matchesRule(row,{...emptyRule(),chats:[from]},0)).toBe(true);
    expect(matchesRule(row,{...emptyRule(),chats:[to],excludeChats:[from]},0)).toBe(false);
    expect(after.isPinned).toBe(false);
    expect(prior.parentThreadId).toBeNull();
    expect(buildChats(projectSessions(source,[{...edge,separate:true}]),[])).toHaveLength(2);
  });
  it("keeps the original parent and chosen main child through two provider switches",()=>{
    const root=thread("thr_root");
    const again=thread("thr_again",{createdAt:32,environment});
    const source=[prior,after,again].map(t=>({...t,parentThreadId:root.id}));
    const displayed=projectSessions([root,...source],[edge,{from:to,to:again.id,separate:false}]);
    const row=withMainChats(buildChats(displayed,[]),new Map([[root.id,from]]))[0]!;
    expect(row.mainChat?.id).toBe(again.id);
    expect(childTree(row).map(n=>[n.thread.id,n.depth])).toEqual([[again.id,1],[after.id,2],[prior.id,2]]);
    expect(source.every(t=>t.parentThreadId===root.id)).toBe(true);
  });
  it("revalidates the visible hierarchy and handles stale links without swallowing a chat",()=>{
    for(const patch of [{environment:null},{isHidden:true},{parentThreadId:"new"},{isArchived:true},{sourceThreadId:from}]){
      const input=[prior,{...after,...patch}];
      expect(projectSessions(input,[edge])).toBe(input);
    }
    const self=[prior];
    expect(projectSessions(self,[{from,to:from,separate:false}])).toBe(self);
  });
});

describe("Assistant profile ownership",()=>{
  it("appends shortcuts, serializes stale menus and removes one without erasing either profile",async()=>{
    const h=fake();
    const add=()=>h.call("assistant_shortcut",{expected:[from],threadId:to,add:true});
    const results=await Promise.allSettled([add(),add()]);
    expect(results.map(r=>r.status)).toEqual(["fulfilled","rejected"]);
    expect(h.settings.assistantThreadId).toBe(from+","+to);
    const profile={...defaultProfile,name:"Support"};
    await h.call("assistant_set",{threadId:to,revision:0,profile});
    expect(await h.call("assistant_profiles",null)).toMatchObject([
      {threadId:from,profile:defaultProfile},{threadId:to,profile},
    ]);
    expect(await h.call("assistant_get",{threadId:from})).toMatchObject({profile:defaultProfile});
    await h.call("assistant_shortcut",{threadId:to,add:false,expected:[from,to]});
    expect(h.settings.assistantThreadId).toBe(from);
    await expect(h.call("assistant_get",{threadId:to})).rejects.toThrow();
    await add();
    expect(await h.call("assistant_get",{threadId:to})).toMatchObject({profile,revision:1});
    await expect(h.call("assistant_shortcut",{threadId:"thr_unknown",add:true,expected:[from,to]})).rejects.toThrow();
  });
  it("keeps unavailable shortcut slots in place, without changing BB's own pin list", async () => {
    const h = fake();
    const expected = [from, "thr_hidden", to];
    h.settings.assistantThreadId = expected.join(",");
    const update = () => h.call("assistant_order", { expected, order: [to, from] });
    const results = await Promise.allSettled([update(), update()]);
    expect(results.map(r=>r.status)).toEqual(["fulfilled", "rejected"]);
    expect(h.settings.assistantThreadId).toBe([to, "thr_hidden", from].join(","));
    await h.call("settings_set", { alphabeticalPins:false });
    expect(h.settings).toMatchObject({ alphabeticalPins:false, groupProviderSwitches:true });
  });
  it("updates only the current shortcut, isolates earlier profiles and rejects concurrent edits",async()=>{
    const h=fake();
    const profile={...defaultProfile,name:"Notes",icon:"Star"};
    const read=()=>h.call("assistant_get",{threadId:from});
    expect(await read()).toEqual({threadId:from,revision:0,profile:defaultProfile});
    const save=()=>h.call("assistant_set",{threadId:from,revision:0,profile});
    const results=await Promise.allSettled([save(),save()]);
    expect(results.map(r=>r.status)).toEqual(["fulfilled","rejected"]);
    expect(h.pub).toHaveBeenCalledOnce();
    h.settings.assistantThreadId=to;
    await expect(read()).rejects.toThrow();
    await expect(h.call("assistant_set",{threadId:from,revision:1,profile})).rejects.toThrow();
    expect(await h.call("assistant_get",{threadId:to})).toEqual({threadId:to,revision:0,profile:defaultProfile});
    h.settings.assistantThreadId=from;
    expect(await read()).toEqual({threadId:from,revision:1,profile});
  });
  it("rejects unsafe icon, colour, title or arbitrary provider settings",async()=>{
    const h=fake();
    for(const patch of [{icon:"unknown"},{name:"bad\u202etitle"},{name:"long".repeat(17)},{color:"untrusted"},{instructions:"private"}])
      await expect(h.call("assistant_set",{threadId:from,revision:0,profile:{...defaultProfile,...patch}})).rejects.toThrow();
    expect(h.values.size).toBe(0);
  });
});
