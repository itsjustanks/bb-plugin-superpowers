import { createFakePluginHost, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { PROJECT_INFO, noteBook } from "../lib/project-info";
import { registerProjectInfo } from "../lib/project-info-store";

const projectId="proj_orchard",threadId="thr_plants";
const read={projectId,threadId,action:"read"};
const agents={projectId,threadId,action:"agents"};
const purpose={projectId,threadId,action:"purpose",purpose:"Choose seedlings",revision:0};
const save={projectId,action:"save",id:null,title:"Calendar",body:"Plant in spring",revision:0};
const remove={projectId,action:"delete",id:"a".repeat(32),revision:0};
const empty={revision:0,purpose:""};
const cleanup:Array<()=>unknown>=[];
afterEach(async()=>{for(const close of cleanup.splice(0))await close();});

function setup(){
  const row=makeThreadResponse({id:threadId,projectId,visibility:"visible",archivedAt:null,deletedAt:null,
    parentThreadId:null,lifecycleOwnerThreadId:null});
  const get=vi.fn(async({projectId:id}:{projectId:string})=>({id}));
  const list=vi.fn(async()=>[row]);
  const timeline=vi.fn(async()=>({rows:[],timelinePage:{olderCursor:null}}));
  const {bb,harness}=createFakePluginHost({pluginId:"superpowers",sdk:{projects:{get},threads:{list,timeline}} as never});
  cleanup.push(()=>harness.dispose());
  registerProjectInfo(bb);
  const post=(body:unknown,owner=true)=>harness.fetchHttp("POST",PROJECT_INFO,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"machine",hostId:"host_example"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  return {post,get,list,row,timeline,kv:bb.storage.kv};
}

it("checks ownership and strict command shapes before any project or storage lookup",async()=>{
  const {post,get,kv}=setup();
  const lookup=vi.spyOn(kv,"get"),write=vi.spyOn(kv,"set");
  for (const cmd of [read,agents,purpose,save,remove]) expect((await post(cmd,false)).status).toBe(403);
  for (const cmd of [{...read,projectId:"../other"},{...agents,threadId:null},{...save,threadId},
    {...purpose,purpose:"password=placeholder"},{...purpose,purpose:"line\nbreak"},{...remove,id:null}])
    expect((await post(cmd)).status).toBe(400);
  expect(get).not.toHaveBeenCalled();
  expect(lookup).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it("refuses a mismatched project or unavailable chat before loading private content",async()=>{
  const {post,get,row,timeline,kv}=setup();
  const lookup=vi.spyOn(kv,"get");
  get.mockResolvedValueOnce({id:"proj_away"});
  expect((await post({...read,threadId:null})).status).toBe(404);
  const original={...row};
  for(const delta of [{projectId:"proj_away"},{visibility:"hidden"},{archivedAt:5},{deletedAt:5}]) {
    Object.assign(row,original,delta);
    for(const cmd of [read,purpose,agents])expect((await post(cmd)).status).toBe(404);
  }
  expect(lookup).not.toHaveBeenCalled();
  expect(timeline).not.toHaveBeenCalled();
});

it("isolates chat and project purposes, revisions and notebooks across projects",async()=>{
  const {post}=setup();
  const project={...purpose,threadId:null,purpose:"Grow fruit"};
  const savedProject={revision:1,purpose:project.purpose},savedChat={revision:1,purpose:purpose.purpose};
  expect(await (await post(project)).json()).toEqual(savedProject);
  expect(await (await post(purpose)).json()).toEqual(savedChat);
  expect((await post({...purpose,purpose:"Stale chat"})).status).toBe(409);
  expect((await post({...project,purpose:"Stale project"})).status).toBe(409);
  const book=noteBook.parse(await (await post(save)).json());
  const response=await post(read);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({projectId,threadId,book,project:savedProject,chat:savedChat});
  expect(await (await post({...read,threadId:null})).json()).toEqual({
    projectId,threadId:null,book,project:savedProject,chat:null,
  });
  expect(await (await post({...read,threadId:null,projectId:"proj_bakery"})).json()).toEqual({
    projectId:"proj_bakery",threadId:null,project:empty,chat:null,book:{revision:0,notes:[]},
  });
});

it("checks the notebook revision and note identity on edits and deletes",async()=>{
  const {post}=setup();
  const first=noteBook.parse(await (await post(save)).json());
  const id=first.notes[0]!.id;
  expect(first).toEqual({revision:1,notes:[{id,title:save.title,body:save.body}]});
  for(const cmd of [{...save,title:"Stale"},{...save,revision:1,title:"CALENDAR"},{...remove,revision:1}])
    expect((await post(cmd)).status).toBe(409);
  expect(await (await post({...save,id,revision:1,body:"Plant in autumn"})).json()).toEqual({
    revision:2,notes:[{id,title:save.title,body:"Plant in autumn"}],
  });
  expect((await post({...remove,id,revision:1})).status).toBe(409);
  expect(await (await post({...remove,id,revision:2})).json()).toEqual({revision:3,notes:[]});
  expect((await (await post(read)).json()).book).toEqual({revision:3,notes:[]});
});

it.each(["purpose","save"])("rejects a concurrent %s while its first write is still pending",async action=>{
  const {post,kv}=setup();
  const write=kv.set.bind(kv);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const set=vi.spyOn(kv,"set").mockImplementationOnce(async(key,value)=>{
    await pending;
    await write(key,value);
  });
  const first=post(action==="purpose"?purpose:save);
  try {
    await vi.waitFor(()=>expect(set).toHaveBeenCalledTimes(1));
    const second=action==="purpose"?{...purpose,purpose:"Competing label"}:{...save,title:"Competing note"};
    expect((await post(second)).status).toBe(409);
    expect(set).toHaveBeenCalledTimes(1);
    expect((await post({...purpose,threadId:null})).status).toBe(200);
  } finally { release(); }
  expect((await first).status).toBe(200);
  const details=await (await post(read)).json();
  if(action==="purpose")expect(details.chat).toEqual({revision:1,purpose:purpose.purpose});
  else expect(details.book.notes.map((n:{title:string})=>n.title)).toEqual([save.title]);
});

it("withholds a previously visible chat's data if visibility changes during the read",async()=>{
  const {post,list,row,kv}=setup();
  await post(purpose);
  const lookup=vi.spyOn(kv,"get");
  list.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
  const result=await post(read);
  expect(lookup).toHaveBeenCalled();
  expect(result.status).toBe(404);
  expect(await result.text()).toBe("");
});

it("only reads agents for a visible parent and rechecks after the timeline resolves",async()=>{
  const {post,row,timeline}=setup();
  row.parentThreadId="thr_parent";
  expect((await post(agents)).status).toBe(404);
  expect(timeline).not.toHaveBeenCalled();
  row.parentThreadId=null;
  expect(await (await post(agents)).json()).toEqual({projectId,threadId,truncated:false,agents:[]});
  timeline.mockImplementationOnce(async()=>{
    row.visibility="hidden";
    return {rows:[],timelinePage:{olderCursor:null}};
  });
  const result=await post(agents);
  expect(result.status).toBe(404);
  expect(await result.text()).toBe("");
});

it("isolates status notes by owner and project, bounds history and refuses stale edits or invented IDs",async()=>{
  const {post,list}=setup();
  const status={action:"status",projectId};
  const update={projectId,action:"update",message:"Ready for QA",stage:"on_track",revision:0};
  for(const req of [status,update])expect((await post(req,false)).status).toBe(403);
  expect((await post({...update,message:"x".repeat(481)})).status).toBe(400);
  expect((await post({...update,stage:"invented"})).status).toBe(400);
  const pair=await Promise.all([post(update),post(update)]);
  expect(pair.map(r=>r.status).sort()).toEqual([200,409]);
  for(let revision=1;revision<10;revision++){
    expect((await post({...update,revision,message:String(revision)})).status).toBe(200);
  }
  const page=await (await post(status)).json();
  expect(page.entries.map((r:{message:string})=>r.message)).toEqual(["9","8","7","6","5","4","3","2"]);
  expect(await (await post({...status,projectId:"proj_other"})).json()).toEqual({projectId:"proj_other",revision:0,entries:[]});
  const remove={action:"remove-update",projectId,revision:10,id:"0".repeat(32)};
  expect((await post(remove)).status).toBe(409);
  const saved=await (await post({...remove,id:page.entries[0].id})).json();
  expect(saved.entries).toEqual(page.entries.slice(1));
  expect(list).not.toHaveBeenCalled();
});
