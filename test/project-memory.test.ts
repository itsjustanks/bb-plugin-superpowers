import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { registerProjectMemory } from "../lib/project-memory-store";
import { PROJECT_MEMORY } from "../lib/project-memory";

const clean:Array<()=>unknown>=[];
afterEach(async()=>{for(const dispose of clean.splice(0))await dispose();});
const projectId="proj_lantern";
const local={projectId,source:"private"};
const native={projectId,source:"bb"};
const add={...local,action:"add",revision:0,summary:"Use paper labels",details:"Use the short roll"};
const target={...native,id:"mem_folio",version:3};
const edit={...target,action:"edit",summary:"Sort by shelf",details:"Group by aisle first"};
const forget={...target,action:"forget",confirm:true};
const row={
  id:target.id,scope:"project",projectId,name:"folio",summary:"Sort by code",details:"Internal rule",
  kind:"procedure",tags:["labels"],importance:62,pinned:true,sourceThreadId:"thr_origin",
  writeReason:"Original reason",version:3,createdAt:1,updatedAt:2,
};
function setup(seed:Record<string,unknown>={}){
  const memories=[
    {...row},{...row,scope:"global",projectId:null,id:"mem_other",name:"other",summary:"Global"},
    {...row,projectId:"proj_ferry",id:"mem_boat",name:"boat",summary:"Sibling"},
  ];
  const get=vi.fn(async ({projectId:id}:{projectId:string})=>({id}));
  const rpc=vi.fn(async ({method,pluginId,input,outputSchema}:{
    method:string;pluginId:string;input:unknown;outputSchema:{parse:(v:unknown)=>unknown};
  })=>{
    if(pluginId!=="memory")throw Error();
    if(method==="listMemories" && input===null)return outputSchema.parse({memories});
    if(method==="updateMemory")return outputSchema.parse({memory:{...row,version:4,summary:edit.summary,details:edit.details}});
    if(method==="deleteMemory")return outputSchema.parse({deleted:{id:row.id,version:4}});
    throw Error("Unexpected RPC");
  });
  const {bb,harness}=createFakePluginHost({pluginId:"superpowers",sdk:{projects:{get},plugins:{callRpc:rpc}} as never});
  clean.push(()=>harness.dispose());
  const keys=Object.keys(seed);
  const list=vi.spyOn(bb.storage.kv,"list");
  const read=vi.spyOn(bb.storage.kv,"get");
  if(keys.length){
    list.mockResolvedValueOnce(keys);
    for(const key of keys)if(key.startsWith("project-memory:shared:"))read.mockResolvedValueOnce(seed[key]);
  }
  const store=registerProjectMemory(bb);
  const post=(body:unknown,owner=true)=>harness.fetchHttp("POST",PROJECT_MEMORY,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"machine",hostId:"host_fixture"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  return {post,get,rpc,memories,bb,store,read,list};
}

it("requires the owner, a valid project, bounded input and explicit forget confirmation",async()=>{
  const {post,get,rpc}=setup();
  for(const cmd of [add,edit,forget,{...native,action:"list"}])expect((await post(cmd,false)).status).toBe(403);
  for(const cmd of [{...add,projectId:"../other"},{...edit,pinned:false},{...add,source:"bb"},
    {...add,summary:" "},{...forget,confirm:false},{...edit,details:"a".repeat(16001)}])
    expect((await post(cmd)).status).toBe(400);
  expect(get).not.toHaveBeenCalled();
  get.mockResolvedValue({id:"proj_elsewhere"});
  expect((await post(edit)).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
});

it("projects a summary-only list, then returns just the selected details",async()=>{
  const {post}=setup();
  const response=await post({...native,action:"list"});
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({...native,unsupported:0,rows:[{id:row.id,summary:row.summary,version:3,name:row.name}]});
  expect(await (await post({...target,action:"inspect"})).json()).toEqual({...target,summary:row.summary,details:row.details});
});

it("refuses stale, sibling, global and ambiguous native targets before mutation",async()=>{
  const {post,rpc,memories}=setup();
  for(const id of ["mem_other","mem_boat","mem_missing"])for(const action of [edit,forget,{...target,action:"inspect"}])
    expect((await post({...action,id})).status).toBe(409);
  expect((await post({...edit,version:1})).status).toBe(409);
  memories[1]!.name=target.id;
  expect((await post(forget)).status).toBe(409);
  expect(rpc.mock.calls.every(([req])=>req.method==="listMemories")).toBe(true);
});

it("uses the current BB metadata and version and verifies receipts",async()=>{
  const {post,rpc}=setup();
  const changed=await (await post(edit)).json();
  expect(changed.rows).toEqual([{id:row.id,summary:edit.summary,version:4,name:row.name}]);
  expect(rpc.mock.calls[1]?.[0].input).toEqual({id:row.id,expectedVersion:3,summary:edit.summary,details:edit.details,
    kind:row.kind,pinned:true,tags:row.tags,importance:row.importance});
  expect(await (await post(forget)).json()).toEqual({...native,unsupported:0,rows:[]});
  expect(rpc.mock.calls[3]?.[0].input).toEqual({id:row.id,expectedVersion:3});
  rpc.mockResolvedValueOnce({memories:[row]}).mockResolvedValueOnce({deleted:{id:"mem_wrong",version:4}});
  expect((await post(forget)).status).toBe(503);
});

it("isolates private KV, rejects replay and saves agreements without consulting BB Memory",async()=>{
  const {post,rpc}=setup();
  const pair=await Promise.all([post(add),post(add)]);
  expect(pair.map(r=>r.status).sort()).toEqual([200,409]);
  const saved=await pair.find(r=>r.ok)!.json();
  expect(saved.rows).toEqual([{id:expect.any(String),summary:add.summary,version:1}]);
  expect((await post(add)).status).toBe(409);
  const item={...local,id:saved.rows[0].id,version:1};
  expect((await post({...item,projectId:"proj_ferry",action:"inspect"})).status).toBe(409);
  expect(await (await post({...item,action:"inspect"})).json()).toEqual({...item,summary:add.summary,details:add.details});
  const updated=await (await post({...item,action:"edit",summary:"Use linen labels",details:""})).json();
  expect(updated.rows[0].version).toBe(2);
  const rules={...local,action:"agreements",revision:2,dos:"Use metric",donts:"Skip checks"};
  expect((await post(rules)).status).toBe(200);
  expect((await post(rules)).status).toBe(409);
  expect((await post({...item,action:"forget",confirm:true})).status).toBe(409);
  const result=await post({...item,action:"forget",confirm:true,version:2});
  expect(await result.json()).toEqual({...local,enabled:false,canShare:true,revision:4,rows:[],dos:rules.dos,donts:rules.donts});
  expect(await (await post({...local,projectId:"proj_ferry",action:"list"})).json()).toMatchObject({rows:[],dos:"",donts:""});
  expect(rpc).not.toHaveBeenCalled();
});

it("fails closed on a mismatched saved project and never echoes plugin errors",async()=>{
  const {bb,post,rpc}=setup();
  await bb.storage.kv.set("project-memory:owner:"+projectId,{...local,projectId:"proj_ferry",rows:[],revision:0,dos:"",donts:""});
  expect((await post(add)).status).toBe(409);
  rpc.mockRejectedValueOnce(Error("Private failure"));
  const response=await post({...native,action:"list"});
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("");
});

it("tolerates unknown fields and broken unrelated native records, flagging only unsupported local rows",async()=>{
  const {post,memories,rpc}=setup();
  Object.assign(memories[0]!,{extra:"not on the wire"});
  Object.assign(memories[1]!,{details:42});
  Object.assign(memories[2]!,{version:null});
  memories.push({...row,id:"mem_long",details:"a".repeat(16001)},{...row,id:"mem_wide",summary:"b".repeat(401)});
  const response=await post({...native,action:"list"});
  expect(await response.json()).toEqual({...native,unsupported:2,rows:[{id:row.id,name:row.name,summary:row.summary,version:3}]});
  for(const id of ["mem_long","mem_wide"])for(const cmd of [edit,forget,{...target,action:"inspect"}])
    expect((await post({...cmd,id})).status).toBe(409);
  expect(rpc.mock.calls.every(([req])=>req.method==="listMemories")).toBe(true);
  expect((await post(edit)).status).toBe(200);
});

it("checks aliases and duplicate IDs even on rows that fail native validation",async()=>{
  const {post,rpc}=setup();
  for(const collision of [{scope:"global",name:row.id},{name:row.id},{id:row.id,projectId:"proj_hill"}]){
    for(const cmd of [edit,forget]){
      rpc.mockResolvedValueOnce({memories:[null,row,collision]});
      expect((await post(cmd)).status).toBe(409);
    }
  }
  expect(rpc.mock.calls.every(([req])=>req.method==="listMemories")).toBe(true);
});

const share={...local,action:"agreements",revision:0,enabled:true,dos:"Weigh samples",donts:"Mix trays"};
const prefix="project-memory:shared:";
it("only contributes explicitly shared agreements, scoped and quoted, then revokes them",async()=>{
  const {post,store,read,rpc,bb}=setup();
  await store.ready;
  expect(store.instructions(projectId)).toBeNull();
  expect((await post(share,false)).status).toBe(403);
  expect((await post(add)).status).toBe(200);
  expect((await post({...target,action:"inspect"})).status).toBe(200);
  expect(store.instructions(projectId)).toBeNull();
  const cmd={...share,revision:1,dos:"Weigh\tcarefully\r\nCheck twice"};
  const result=await post(cmd);
  expect(await result.json()).toMatchObject({enabled:true,dos:"Weigh carefully\nCheck twice"});
  expect(await bb.storage.kv.get(prefix+projectId)).toEqual({
    projectId,enabled:true,dos:"Weigh carefully\nCheck twice",donts:share.donts,
  });
  read.mockClear();rpc.mockClear();
  const text=store.instructions(projectId);
  expect(text).toContain('Do "Weigh carefully\\nCheck twice"');
  expect(text).toContain('Avoid "Mix trays"');
  for(const value of [add.summary,add.details,row.summary,row.details])expect(text).not.toContain(value);
  expect(store.instructions("proj_sibling")).toBeNull();
  expect(read).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  expect((await post({...cmd,enabled:false})).status).toBe(409);
  expect(store.instructions(projectId)).toBe(text);
  expect((await post({...cmd,revision:2,enabled:false})).status).toBe(200);
  expect(store.instructions(projectId)).toBeNull();
  expect(await bb.storage.kv.get(prefix+projectId)).toBeUndefined();
});

it("validates credentials, content and short limits only for opt-in",async()=>{
  const {post,store}=setup();
  for(const dos of ["password=fixture_only","x".repeat(401),"\t"]){
    expect((await post({...share,dos,donts:""})).status).toBe(400);
  }
  const dos="x".repeat(401);
  const privateSave=await post({...share,enabled:false,dos,donts:"password=fixture_only"});
  expect(await privateSave.json()).toMatchObject({dos,enabled:false});
  expect(store.instructions(projectId)).toBeNull();
});

it("restores only validated grants and never reads the private inventory at startup",async()=>{
  const saved={projectId,enabled:true,dos:share.dos,donts:""};
  const {store,list,read}=setup({
    ["project-memory:owner:"+projectId]:{...local,dos:"private"},
    [prefix+projectId]:saved,
    [prefix+"proj_mismatch"]:saved,
    [prefix+"proj_disabled"]:{...saved,projectId:"proj_disabled",enabled:false},
    [prefix+"proj_unsafe"]:{...saved,projectId:"proj_unsafe",donts:"secret=demo_only"},
    [prefix+"proj_invalid"]:{...saved,projectId:"proj_invalid",rows:[row]},
  });
  await store.ready;
  expect(list).toHaveBeenCalledWith(prefix);
  expect(read.mock.calls.every(([key])=>key.startsWith(prefix))).toBe(true);
  expect(store.instructions(projectId)).toContain(share.dos);
  for(const id of ["proj_mismatch","proj_disabled","proj_unsafe","proj_invalid"])expect(store.instructions(id)).toBeNull();
});

it("fails closed with missing APIs and discards a previous grant if a replacement fails",async()=>{
  const {post,store,bb}=setup();
  const noop=registerProjectMemory({} as typeof bb);
  await noop.ready;
  expect(noop.instructions(projectId)).toBeNull();
  expect((await post(share)).status).toBe(200);
  vi.spyOn(bb.storage.kv,"set").mockRejectedValueOnce(Error("Unavailable"));
  expect((await post({...share,revision:1,dos:"Recount"})).status).toBe(503);
  expect(store.instructions(projectId)).toBeNull();
  expect(await bb.storage.kv.get(prefix+projectId)).toBeUndefined();
});

it("keeps an unrevoked grant visible for retry, without sharing the proposed private text",async()=>{
  const {post,store,bb}=setup();
  expect((await post(share)).status).toBe(200);
  const previous=store.instructions(projectId);
  const disable={...share,revision:1,enabled:false,dos:"Only on the private shelf"};
  const kv=bb.storage.kv;
  vi.spyOn(kv,"delete").mockRejectedValueOnce(Error("Storage unavailable"));
  expect((await post(disable)).status).toBe(503);
  expect(await (await post({...local,action:"list"})).json()).toMatchObject({
    enabled:true,revision:1,dos:share.dos,donts:share.donts,
  });
  expect(store.instructions(projectId)).toBe(previous);
  expect(previous).not.toContain(disable.dos);
  const key=prefix+projectId;
  const reload=setup({[key]:await kv.get(key)});
  await reload.store.ready;
  expect(reload.store.instructions(projectId)).toBe(previous);
  expect(await (await post(disable)).json()).toMatchObject({enabled:false,revision:2,dos:disable.dos});
  expect(store.instructions(projectId)).toBeNull();
  expect(await kv.get(key)).toBeUndefined();
  const after=setup({[key]:await kv.get(key)});
  await after.store.ready;
  expect(after.store.instructions(projectId)).toBeNull();
});

it("does not retain permission when deletion succeeded but acknowledgement failed",async()=>{
  const {post,store,bb}=setup();
  expect((await post(share)).status).toBe(200);
  const kv=bb.storage.kv;
  const remove=kv.delete.bind(kv);
  vi.spyOn(kv,"delete").mockImplementationOnce(async key=>{
    await remove(key);
    throw Error("Missing confirmation");
  });
  expect((await post({...share,revision:1,enabled:false})).status).toBe(503);
  expect(store.instructions(projectId)).toBeNull();
  expect(await (await post({...local,action:"list"})).json()).toMatchObject({enabled:false});
});
