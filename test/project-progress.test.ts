import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { PROJECT_PROGRESS, progressChats } from "../lib/project-progress";
import { registerProjectProgress } from "../lib/project-progress-store";
import { thread } from "./fixtures";

const projectId="proj_garden";
const chats=[{id:"thr_shed",at:80},{id:"thr_fence",at:60},{id:"thr_gate",at:40}];
const query={projectId,chats};
const dispose:Array<()=>unknown>=[];
afterEach(async()=>{for (const fn of dispose.splice(0)) await fn();});

function setup() {
  const rows=chats.map(({id,at})=>({
    id,projectId,visibility:"visible",archivedAt:null,deletedAt:null,latestAttentionAt:0,
    statusChangedAt:at,updatedAt:200,status:"idle",hasPendingInteraction:false,queuedWork:"none",
  }));
  const list=vi.fn(async()=>rows);
  const get=vi.fn(async()=>({id:projectId}));
  const recap={summary:"**Painted** the shed. [Photo](https://example.invalid)",generatedAt:81,suppressed:false};
  const callRpc=vi.fn(async ({input}:{input:{threadId:string}})=>({recap:{...recap,threadId:input.threadId}}));
  const output=vi.fn(async ({threadId}:{threadId:string})=>({output:threadId==="thr_gate"?"Done.":"Fixed the latch.\n```code"}));
  const events=vi.fn();
  const {bb,harness}=createFakePluginHost({pluginId:"superpowers",
    sdk:{projects:{get},threads:{list,output,events:{list:events}},plugins:{callRpc}} as never});
  dispose.push(()=>harness.dispose());
  registerProjectProgress(bb);
  const post=(payload:unknown=query,owner=true)=>harness.fetchHttp("POST",PROJECT_PROGRESS,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"other"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),
  });
  return {post,get,rows,list,recap,callRpc,output,events};
}

it("uses recent visible chats even without a lead or when the lead was only renamed",()=>{
  const recent=chats.map(({id,at})=>thread(id,{projectId,experimental_statusChangedAt:at}));
  const lead=thread("thr_lead",{projectId,experimental_statusChangedAt:5,updatedAt:900});
  const rows=[lead,thread("thr_away"),thread("thr_hidden",{projectId,isHidden:true}),
    thread("thr_old",{projectId,archivedAt:60}),thread("thr_new",{projectId,status:"pending"}),...recent];
  expect(progressChats(projectId,rows)).toEqual(recent);
  expect(progressChats(projectId,rows,lead.id)).toEqual(recent);
  expect(progressChats(projectId,[...rows,{...lead,latestAttentionAt:80}],lead.id)[0]?.id).toBe(lead.id);
});

it("checks ownership and strictly bounds the selection before lookup",async()=>{
  const {post,get}=setup();
  expect((await post(query,false)).status).toBe(403);
  for (const payload of [{...query,projectId:"../"},{...query,chats:[]},{...query,chats:[...chats,{id:"thr_x",at:2}]},
    {...query,chats:[chats[0],chats[0]]},{...query,extra:true},{...query,extra:"x".repeat(3000)}]) {
    expect((await post(payload)).status).toBe(400);
  }
  expect(get).not.toHaveBeenCalled();
});

it("distills current recaps and last replies only, skipping duplicates and acknowledgements",async()=>{
  const {post,rows,recap,callRpc,output}=setup();
  rows[1]!.status="active";
  rows[2]!.status="error";
  const response=await post();
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({projectId,rows:[
    {...chats[0],source:"recap",text:"Painted the shed."},
    {...chats[1],source:"reply",text:"Fixed the latch."},
  ]});
  expect(callRpc).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({pluginId:"bb-recap",method:"recap_get",input:{threadId:"thr_shed"}}));
  expect(output.mock.calls.map(([input])=>input.threadId)).toEqual(["thr_fence","thr_gate"]);
  recap.generatedAt=79;
  expect(await (await post()).json()).toEqual({projectId,rows:[{...chats[0],source:"reply",text:"Fixed the latch."}]});
});

it("ignores unavailable, suppressed, future and unsafe summaries and replies",async()=>{
  const {post,recap,callRpc,output}=setup();
  output.mockResolvedValue({output:"api_key=example"});
  for (const delta of [{suppressed:true},{suppressed:false,generatedAt:Date.now()+90000},{generatedAt:100,summary:"[bb system]"}]) {
    Object.assign(recap,delta);
    expect(await (await post()).json()).toEqual({projectId,rows:[]});
  }
  callRpc.mockRejectedValue(Error("missing"));
  output.mockResolvedValue({output:"Measured the path. "+"word ".repeat(100)});
  expect((await (await post()).json()).rows).toEqual([{...chats[0],source:"reply",text:"Measured the path."}]);
});

it("preserves a useful recap on partial failure and never exposes SDK errors",async()=>{
  const {rows,post,output}=setup();
  rows[1]!.status="active";
  output.mockRejectedValue(Error("private information"));
  expect(await (await post()).json()).toEqual({projectId,rows:[{...chats[0],source:"recap",text:"Painted the shed."}]});
  for (const row of rows) row.status="active";
  const response=await post();
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("");
});

it("refuses a changed, hidden, archived, deleted or foreign chat before any private reads",async()=>{
  const {rows,post,callRpc,output}=setup();
  const original={...rows[0]!};
  for (const change of [{visibility:"hidden"},{projectId:"proj_elsewhere"},{archivedAt:90},{deletedAt:1},{statusChangedAt:93}]) {
    Object.assign(rows[0]!,original,change);
    expect((await post()).status).toBe(404);
  }
  expect(callRpc).not.toHaveBeenCalled();
  expect(output).not.toHaveBeenCalled();
});

it("checks scope again before fallback and before releasing private text",async()=>{
  const {rows,post,callRpc,output}=setup();
  callRpc.mockImplementationOnce(async()=>{rows[1]!.visibility="hidden";throw Error();});
  expect((await post()).status).toBe(404);
  expect(output).not.toHaveBeenCalled();
  rows[1]!.visibility="visible";
  rows[0]!.status="active";
  output.mockImplementationOnce(async()=>{rows[0]!.projectId="proj_elsewhere";return {output:"Private update"};});
  const response=await post();
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("");
});

function completion(){
  const h=setup();
  const at=Date.now()-500;
  const parentId=chats[1]!.id;
  const id=chats[0]!.id;
  Object.assign(h.rows[0]!,{parentThreadId:parentId,statusChangedAt:at,createdAt:at-500});
  h.recap.generatedAt=at+100;
  const check={projectId,chats:[{id,at}],finish:{parentId,changedAt:at}};
  const edge={threadId:id,scope:{kind:"turn",turnId:"agent"},createdAt:at};
  const start={...edge,seq:500,type:"turn/started",data:{}};
  const end={...edge,seq:522,type:"turn/completed",data:{status:"completed"}};
  h.events.mockResolvedValue([end,start]);
  return {...h,check,end,start};
}

it("confirms the latest top-level child turn and reuses only an existing recap",async()=>{
  const h=completion();
  const response=await h.post(h.check);
  expect(await response.json()).toEqual({projectId,finished:h.check.chats[0],
    rows:[{...h.check.chats[0],source:"recap",text:"Painted the shed."}]});
  expect(h.events).toHaveBeenCalledExactlyOnceWith({
    threadId:chats[0]!.id,types:["turn/started","turn/completed"],order:"desc",limit:16,
  });
  h.recap.generatedAt=h.check.finish.changedAt-1;
  expect(await (await h.post(h.check)).json()).toEqual({projectId,finished:h.check.chats[0],rows:[]});
  expect(h.output).not.toHaveBeenCalled();
});

it("does not suggest on interrupted, failed, nested, superseded or mismatched work",async()=>{
  const {post,check,start,end,events,callRpc,output}=completion();
  for(const edges of [[],[start],[end],[start,end],
    [{...end,data:{status:"failed"}},start],[{...end,data:{status:"interrupted"}},start],
    [end,{...start,data:{parentToolCallId:"tool"}}],[end,{...start,scope:{...start.scope,turnId:"different"}}],
    [{...end,threadId:"thr_other"},start],[{...end,createdAt:0},start]]) {
    events.mockResolvedValueOnce(edges);
    expect(await (await post(check)).json()).toEqual({projectId,rows:[]});
  }
  expect(callRpc).not.toHaveBeenCalled();
  expect(output).not.toHaveBeenCalled();
});

it("requires one owned child, matching project, parent and activity clock before and after reads",async()=>{
  const h=completion();
  expect((await h.post(h.check,false)).status).toBe(403);
  expect((await h.post({...h.check,chats},true)).status).toBe(400);
  expect((await h.post({...h.check,finish:{...h.check.finish,parentId:"thr_unknown"}})).status).toBe(404);
  expect((await h.post({...h.check,finish:{...h.check.finish,changedAt:h.check.finish.changedAt-1}})).status).toBe(404);
  expect(h.events).not.toHaveBeenCalled();
  h.callRpc.mockImplementationOnce(async({input})=>{
    h.rows[0]!.status="active";
    return {recap:{...h.recap,threadId:input.threadId}};
  });
  expect((await h.post(h.check)).status).toBe(404);
  h.rows[0]!.status="idle";
  h.rows[1]!.projectId="proj_elsewhere";
  expect((await h.post(h.check)).status).toBe(404);
  expect(h.output).not.toHaveBeenCalled();
});
