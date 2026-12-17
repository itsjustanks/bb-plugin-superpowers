import { afterEach, describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { registerCallbacks } from "../lib/bot-callbacks";
import { CALLBACK_PATH, CALLBACK_TTL, RING_MS, type CallbackSummary } from "../lib/callback-contract";

const bot = { id: "thr_robot", projectId: "proj_example", providerId: "provider", environmentId: null };
const origin = { target: bot, sentSeq: null };
const marker = { turnId: "turn-main", startSeq: 20 };
const arm = { action: "arm", ...origin, ...marker, notify: false };
const scope = { kind: "turn", turnId: marker.turnId };
const threadId = bot.id;
const start = { type: "turn/started", threadId, scope, seq: 20, data: {} };
const received = { kind: "conversation", threadId, turnId: scope.turnId, role: "user", messageSeq: 19 };
const answer = { ...received, role: "assistant", messageSeq: 24, text: "**Ready.** [View](https://example.org)" };
type Handler = (context: { req: { raw: Request } }) => Promise<Response>;
type Event = (payload: { thread: { id: string }; outcome: string }) => Promise<void>;

async function harness(storage = new Map<string, unknown>()) {
  const live = { ...bot, title: "Robot", status: "active", visibility: "visible", parentThreadId: null,
    archivedAt: null as number | null, deletedAt: null, hasPendingInteraction: false };
  let caller = "owner", pins: string[] | null = [threadId];
  const storedEvents: Array<Record<string, unknown>> = [start];
  const rows: unknown[] = [received, answer];
  const list = vi.fn(async () => [live]);
  const events = vi.fn(async ({ types, beforeSeq, afterSeq, limit, order }: {
    types: string[]; beforeSeq?: number; afterSeq?: number; limit: number; order: string;
  }) => storedEvents.filter(e => types.includes(String(e.type)) &&
    (!beforeSeq || Number(e.seq) < beforeSeq) && (!afterSeq || Number(e.seq) > afterSeq))
    .sort((a,b) => (Number(a.seq) - Number(b.seq)) * (order === "asc" ? 1 : -1)).slice(0, limit));
  const timeline = vi.fn<() => Promise<{rows: unknown[];timelinePage?: {olderCursor: {anchorSeq:number;anchorId:string}}}>>(async () => ({rows}));
  const message = vi.fn(async () => ({ message: answer }));
  const send = vi.fn();
  const publish = vi.fn();
  const getSettings = vi.fn(async () => ({values:{mobileEnabled:true}}));
  const callRpc = vi.fn<() => Promise<unknown>>(async () => ({ ok: true, channels: ["web"] }));
  const set = vi.fn(async (key: string, value: unknown) => { storage.set(key, structuredClone(value)); });
  const on: Record<string, Event> = {};
  let route!: Handler;
  const bb = {
    sdk: { threads: { list, events: {list:events}, timeline, message, send }, plugins: {getSettings,callRpc} },
    realtime: { publish }, events: { on: (name: string, handler: Event) => { on[name] = handler; } },
    storage: { kv: { get: (key:string) => structuredClone(storage.get(key)), set } }, log: {warn:vi.fn()},
    http: { experimental_caller: () => ({kind:caller}),
      route: (method:string, path:string, handler:Handler, options:unknown) => {
        expect([method,path,options]).toEqual(["POST", CALLBACK_PATH, {auth:"local"}]);
        route=handler;
      } },
  } as unknown as BbPluginApi;
  const service = registerCallbacks(bb, async () => pins, async () => "Helper");
  await service.ready;
  const post = (body:unknown, type = "application/json") => route({req:{raw: new Request("https://example.org/test", {
    method:"POST", headers:{"content-type":type}, body:JSON.stringify(body),
  })}});
  const inbox = async ():Promise<CallbackSummary[]> => (await (await post({action:"list"})).json()).items;
  const settle = async (outcome="completed") => on["experimental_thread.settled"]!({thread:{id:threadId},outcome});
  const update = async (name:string) => on[name]!({thread:{id:threadId},outcome:"completed"});
  function finish(status = "completed", age = 0) {
    storedEvents.push({type:"turn/completed",threadId,scope,seq:25,createdAt:Date.now()-age,data:{status}});
    live.status = status === "failed" ? "error" : "idle";
  }
  return { live, storage, service, post, inbox, finish, settle, update, events, storedEvents, timeline, rows,
    set, message, list, publish, callRpc, getSettings, send, caller: (role:string) => { caller = role; },
    pin: (value:string[] | null) => { pins = value; } };
}

afterEach(() => vi.useRealTimers());
describe("phone setup through BB", () => {
  const status = {action:"phone-status"};
  const test = {action:"test-alert",confirm:"all-enabled-devices"};
  const devices = {subscriptions: [
    {id:"device",platform:"ios",deviceLabel:"Confidential",tokenSuffix:"123456"},
    {platform:"android"}, {platform:"ios"},
  ]};
  it("only discloses platform counts to the owner, without alerting or touching a chat",async()=>{
    const h=await harness();
    h.caller("client");
    expect((await h.post(status)).status).toBe(403);
    expect((await h.post(test)).status).toBe(403);
    expect(h.getSettings).not.toHaveBeenCalled();
    h.caller("owner");
    h.callRpc.mockResolvedValueOnce(devices);
    const res = await h.post(status);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({state:"enabled",ios:2,android:1});
    expect(h.callRpc).toHaveBeenCalledTimes(1);
    expect(h.callRpc).toHaveBeenCalledWith(expect.objectContaining({pluginId:"push-notifications",
      method:"pushSubscriptions.list",input:{}}));
    expect(h.set).not.toHaveBeenCalled();
    expect(h.list).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });
  it("separates disabled, unavailable and unregistered, with no send",async()=>{
    const h=await harness();
    h.getSettings.mockResolvedValueOnce({values:{mobileEnabled:false}});
    expect(await (await h.post(status)).json()).toEqual({state:"off"});
    h.getSettings.mockRejectedValueOnce(Error("private data"));
    expect(await (await h.post(status)).json()).toEqual({state:"unavailable"});
    expect(h.callRpc).not.toHaveBeenCalled();
    h.callRpc.mockRejectedValueOnce(Error("rpc unavailable"));
    expect(await (await h.post(status)).json()).toEqual({state:"unavailable"});
    h.callRpc.mockResolvedValue({subscriptions:[]});
    expect(await (await h.post(status)).json()).toEqual({state:"enabled",ios:0,android:0});
    expect(await (await h.post(test)).json()).toEqual({state:"unavailable"});
    expect(h.callRpc).toHaveBeenCalledTimes(3);
  });
  it("rechecks registration on confirmation, sends a fixed test once and limits repeats",async()=>{
    const h=await harness();
    for (const bad of [{action:"test-alert"}, {...test,body:"spoof"}, {...test,threadId}])
      expect((await h.post(bad)).status).toBe(400);
    expect(h.callRpc).not.toHaveBeenCalled();
    h.callRpc.mockResolvedValueOnce(devices).mockResolvedValueOnce({ok:true,channels:["mobile"]});
    expect(await (await h.post(test)).json()).toEqual({state:"accepted"});
    expect(await (await h.post(test)).json()).toEqual({state:"cooldown"});
    expect(h.callRpc).toHaveBeenCalledTimes(2);
    expect(h.callRpc).toHaveBeenLastCalledWith(expect.objectContaining({
      pluginId:"push-notifications",method:"notifications.send",
      input:{title:"BB callback test",body:"If you can see this, bot alerts can reach this device."},
    }));
    expect(h.send).not.toHaveBeenCalled();
  });
  it("doesn't confuse web or desktop delivery with native acceptance or block callbacks",async()=>{
    const h=await harness();
    let finish!: (result:unknown)=>void;
    const dispatch = new Promise(resolve=>{finish=resolve;});
    h.callRpc.mockResolvedValueOnce(devices).mockReturnValueOnce(dispatch);
    const waiting = h.post(test);
    await vi.waitFor(()=>expect(h.callRpc).toHaveBeenCalledTimes(2));
    expect(await (await h.post(test)).json()).toEqual({state:"cooldown"});
    expect((await h.post(arm)).status).toBe(200);
    finish({ok:true,channels:["desktop","web"]});
    expect(await (await waiting).json()).toEqual({state:"unconfirmed"});
  });
});

describe("opt-in bot callbacks", () => {
  it("ties notes to one final answer without storing content, sending or touching another thread", async () => {
    const h=await harness();
    expect(await h.inbox()).toEqual([]);
    await h.settle();
    expect(h.list).not.toHaveBeenCalled();
    expect(await (await h.post({action:"current",...origin})).json()).toEqual(marker);
    expect((await h.post(arm)).ok).toBe(true);
    const [pending]=await h.inbox();
    expect(pending).toMatchObject({name:"Helper",state:"waiting",messageSeq:null});
    expect(h.timeline).not.toHaveBeenCalled();
    h.rows.push({...answer,threadId:"thr_else"},{...answer,turnId:"other"},{...answer,messageSeq:29});
    h.finish();
    await h.settle();
    const [item]=await h.inbox();
    expect(item).toMatchObject({id:pending!.id,state:"incoming",messageSeq:24});
    expect(h.timeline).toHaveBeenCalledExactlyOnceWith({threadId,deferContent:true,includeNestedRows:false,segmentLimit:4});
    expect(h.message).not.toHaveBeenCalled();
    expect(h.callRpc).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
    expect((await h.post({action:"cancel",id:item!.id})).status).toBe(409);
    expect((await h.post({action:"later",id:item!.id})).ok).toBe(true);
    expect((await h.inbox())[0]?.state).toBe("missed");
    expect(await (await h.post({action:"read",id:item!.id})).json()).toEqual({id:item!.id,note:"Ready. View"});
    expect(h.message).toHaveBeenCalledWith({threadId,seq:24,before:0,after:0});
    expect((await h.inbox())[0]?.state).toBe("read");
    expect(JSON.stringify([[...h.storage], h.publish.mock.calls])).not.toMatch(/Ready|example\.org|Helper/);
    expect((await h.post({action:"clear",id:item!.id})).ok).toBe(true);
    expect(await h.inbox()).toEqual([]);
  });

  it("requires the owner and strict JSON before consulting any thread",async () => {
    const h = await harness();
    for (const role of ["guest","plugin","agent","anonymous"]) {
      h.caller(role);
      for (const body of [{action:"list"},arm,{action:"read",id:"a".repeat(32)}])
        expect((await h.post(body)).status).toBe(403);
    }
    h.caller("owner");
    for (const body of [{...arm,phone:"external"},{...arm,notify:1},{...arm,startSeq:-1},{...arm,target:{...bot,id:"bad"}}])
      expect((await h.post(body)).status).toBe(400);
    expect((await h.post(arm,"text/plain")).status).toBe(400);
    expect(h.list).not.toHaveBeenCalled();
    expect(h.set).not.toHaveBeenCalled();
  });

  it.each([{status:"idle"},{hasPendingInteraction:true},{archivedAt:1},{deletedAt:1},{visibility:"hidden"},
    {parentThreadId:"thr_parent"},{lifecycleOwnerThreadId:"thr_owner"},{originKind:"fork"},
    {environmentId:"other"},{providerId:"different"},{projectId:"other"}])("refuses changed bot %j",async patch=>{
    const h = await harness();
    Object.assign(h.live,patch);
    expect((await h.post(arm)).ok).toBe(false);
    expect(h.set).not.toHaveBeenCalled();
  });

  it("doesn't retarget a stale arm, a different voice request or a cancelled callback", async () => {
    const h=await harness();
    expect((await h.post({...arm,startSeq:18})).status).toBe(409);
    expect((await h.post({...arm,sentSeq:11})).status).toBe(409);
    expect((await h.post({...arm,sentSeq:19})).ok).toBe(true);
    const [old]=await h.inbox();
    expect((await h.post({action:"cancel",id:old!.id})).ok).toBe(true);
    await h.post(arm);
    expect((await h.post({action:"cancel",id:old!.id})).status).toBe(409);
    const [active]=await h.inbox();
    await h.post({action:"cancel",id:active!.id});
    h.finish();
    await h.settle();
    expect(await h.inbox()).toEqual([]);
    expect(h.callRpc).not.toHaveBeenCalled();
  });

  it("deduplicates two tabs and dispatches one generic optional push after storage",async()=>{
    const h=await harness();
    await Promise.all([h.post({...arm,notify:true}),h.post({...arm,notify:true})]);
    expect(await h.inbox()).toHaveLength(1);
    h.finish();
    h.callRpc.mockRejectedValueOnce(new Error("offline"));
    await Promise.all([h.settle(),h.settle()]);
    expect(h.callRpc).toHaveBeenCalledTimes(1);
    expect(h.callRpc).toHaveBeenCalledWith(expect.objectContaining({pluginId:"push-notifications",method:"notifications.send",
      input:{title:"Bot callback",body:expect.any(String),threadId}}));
    expect(JSON.stringify(h.callRpc.mock.calls)).not.toMatch(/Ready\.|Helper|example\.org/);
    expect(h.set.mock.invocationCallOrder.at(-1)).toBeLessThan(h.callRpc.mock.invocationCallOrder[0]!);
    const restarted=await harness(h.storage);
    expect(await restarted.inbox()).toHaveLength(1);
    expect(restarted.callRpc).not.toHaveBeenCalled();
  });

  it("restores offline requests as voicemail and expires pointers without a late push", async () => {
    vi.useFakeTimers();
    const h=await harness();
    await h.post({...arm,notify:true});
    const restarted=await harness(h.storage);
    restarted.finish("completed",RING_MS+1);
    const [entry]=await restarted.inbox();
    expect(entry).toMatchObject({state:"missed",remainingMs:0});
    expect(restarted.callRpc).not.toHaveBeenCalled();
    vi.advanceTimersByTime(CALLBACK_TTL);
    expect((await restarted.post({action:"read",id:entry!.id})).ok).toBe(false);
    expect(await restarted.inbox()).toEqual([]);
    expect(restarted.message).not.toHaveBeenCalled();
  });

  it("never reads the wrong turn, even if a later send or a child settles first",async()=>{
    const h=await harness();
    h.storedEvents.push({...start,scope:{...scope,turnId:"tool"},seq:21,data:{parentToolCallId:"nested"}});
    expect((await h.post(arm)).ok).toBe(true);
    h.storedEvents.push({type:"turn/completed",scope:{...scope,turnId:"tool"},threadId,seq:22,data:{status:"completed"}});
    await h.settle();
    expect(h.timeline).not.toHaveBeenCalled();
    h.finish();
    h.message.mockResolvedValueOnce({message:{...answer,turnId:"new"}});
    const [item]=await h.inbox();
    expect(await (await h.post({action:"read",id:item!.id})).json()).toEqual({id:item!.id,note:null});
  });

  it("drops access on a pin change during a read and keeps an invalid setting fail-closed", async () => {
    const h=await harness();
    await h.post(arm);
    h.finish();
    const [item]=await h.inbox();
    h.message.mockImplementationOnce(async()=>{ h.pin(null); return {message:answer}; });
    expect((await h.post({action:"read",id:item!.id})).ok).toBe(false);
    expect(await h.inbox()).toEqual([]);
    h.pin([threadId]);
    expect((await h.inbox())[0]?.state).toBe("incoming");
    await h.service.syncPins([]);
    expect(await h.inbox()).toEqual([]);
  });

  it.each(["failed","interrupted"])("leaves a chat link with no speech or alert after %s",async status=>{
    const h=await harness();
    await h.post({...arm,notify:true});
    h.finish(status);
    await h.settle("failed");
    expect((await h.inbox())[0]).toMatchObject({messageSeq:null,state:"missed"});
    expect(h.callRpc).not.toHaveBeenCalled();
    expect(h.timeline).not.toHaveBeenCalled();
  });

  it("remains pending when storage fails and never pushes before a commit",async()=>{
    const h=await harness();
    await h.post({...arm,notify:true});
    h.finish();
    h.set.mockRejectedValueOnce(new Error("offline"));
    await h.settle();
    expect(h.callRpc).not.toHaveBeenCalled();
    await h.settle();
    expect(h.callRpc).toHaveBeenCalledTimes(1);
    await h.settle("archived");
    expect(await h.inbox()).toEqual([]);
  });

  it("catches a completion while committing the callback, without a visible window",async()=>{
    const h=await harness();
    let wake: Promise<void> | undefined;
    h.set.mockImplementationOnce(async(key,value)=>{
      h.finish();
      wake=h.settle();
      h.storage.set(key,structuredClone(value));
    });
    expect((await h.post({...arm,notify:true})).ok).toBe(true);
    await wake;
    expect(h.callRpc).toHaveBeenCalledTimes(1);
    expect((await h.inbox())[0]?.state).toBe("incoming");
  });

  it("uses BB's previous-page cursor after a queued follow-up, without waiting for idle",async()=>{
    const h = await harness();
    await h.post({...arm,notify:true});
    h.finish();
    h.live.status="active";
    h.timeline.mockResolvedValueOnce({rows:[{...answer,messageSeq:81,turnId:"later"}],
      timelinePage:{olderCursor:{anchorSeq:64,anchorId:"page-from-bb"}}});
    await h.update("thread.active");
    expect(h.callRpc).toHaveBeenCalledTimes(1);
    expect(h.timeline).toHaveBeenLastCalledWith(expect.objectContaining({beforeAnchorSeq:64,beforeAnchorId:"page-from-bb"}));
    expect((await h.inbox())[0]).toMatchObject({state:"incoming",messageSeq:24});
  });

  it("handles 110 nested starts and completions and ignores repeated unrelated events",async()=>{
    const h=await harness();
    for(let n=0;n<110;n++){
      const child={kind:"turn",turnId:"child-"+n};
      h.storedEvents.push({...start,seq:25+n,scope:child,data:{parentToolCallId:"child"}},
        {type:"turn/completed",seq:150+n,threadId,scope:child,data:{status:"completed"}});
    }
    expect((await h.post({...arm,notify:true})).ok).toBe(true);
    h.storedEvents.push({type:"turn/completed",seq:270,threadId,scope,data:{status:"completed"},createdAt:Date.now()});
    await h.update("experimental_thread.events");
    await h.update("experimental_thread.events");
    expect(h.callRpc).toHaveBeenCalledTimes(1);
    expect((await h.inbox())[0]).toMatchObject({state:"incoming",messageSeq:24});
  });

  it("a lost completion can't block a new callback or expose a later reply",async()=>{
    const h=await harness();
    await h.post(arm);
    h.storedEvents.push({...start,seq:104,scope:{kind:"turn",turnId:"next"}});
    expect((await h.post({...arm,turnId:"next",startSeq:104})).ok).toBe(true);
    expect(await h.inbox()).toEqual(expect.arrayContaining([expect.objectContaining({state:"missed",messageSeq:null}),
      expect.objectContaining({state:"waiting"})]));
    expect(h.message).not.toHaveBeenCalled();
  });

  it("keeps valid voicemail references if one saved entry is broken",async()=>{
    const h=await harness();
    await h.post(arm);
    h.finish();
    const [first]=await h.inbox();
    for (const [k,v] of h.storage) h.storage.set(k,[{invalid:true},...v as object[]]);
    const fresh=await harness(h.storage);
    expect(await fresh.inbox()).toHaveLength(1);
    expect((await fresh.inbox())[0]?.id).toBe(first!.id);
  });

  it("prevents a stale pending reference from locking a bot after it changes provider",async()=>{
    const h=await harness();
    await h.post(arm);
    const [first]=await h.inbox();
    h.live.providerId="new-provider";
    expect(await h.inbox()).toEqual([]);
    expect((await h.post({...arm,target:{...bot,providerId:"new-provider"}})).ok).toBe(true);
    const now=await h.inbox();
    expect(now).toHaveLength(1);
    expect(now[0]?.id).not.toBe(first!.id);
    expect((await h.post({action:"cancel",id:first!.id})).ok).toBe(false);
  });

  it("keeps just three completed references per bot",async()=>{
    const h=await harness();
    for (let i=0;i<4;i++) {
      const seq = 50 + i*10, turnId = "turn-" + i;
      const scope = { kind:"turn",turnId };
      h.live.status="active";
      h.storedEvents.push({...start,scope,seq});
      expect((await h.post({...arm,startSeq:seq,turnId})).ok).toBe(true);
      h.rows.push({...answer,turnId,messageSeq:seq+3});
      h.storedEvents.push({type:"turn/completed",threadId,scope,seq:seq+5,createdAt:Date.now(),data:{status:"completed"}});
      await h.settle();
    }
    expect((await h.inbox()).map(v=>v.messageSeq)).toEqual([83,73,63]);
  });
});
