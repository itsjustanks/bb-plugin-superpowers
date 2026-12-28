import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { PROJECT_RENAME, registerProjectRename } from "../lib/project-rename";

const projectId="proj_marble";
const change={projectId,expectedName:"Marble",name:"Marble studio"};
const cleanup:Array<()=>unknown>=[];
afterEach(async()=>{for(const dispose of cleanup.splice(0))await dispose();});

function setup(){
  const project={id:projectId,name:change.expectedName,kind:"standard",sources:[{path:"private location"}]};
  const get=vi.fn(async()=>({...project}));
  const update=vi.fn(async({name}:{projectId:string;name:string})=>{
    project.name=name;
    return {...project};
  });
  const {bb,harness}=createFakePluginHost({pluginId:"superpowers",sdk:{projects:{get,update}} as never});
  cleanup.push(()=>harness.dispose());
  registerProjectRename(bb);
  const post=(body:unknown,owner=true)=>harness.fetchHttp("POST",PROJECT_RENAME,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"machine",hostId:"host_test"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  return {post,project,get,update};
}

it("rejects nonowners, Personal, invalid labels and extra fields before accessing BB",async()=>{
  const {post,get,update}=setup();
  expect((await post(change,false)).status).toBe(403);
  expect((await post({...change,projectId:"proj_personal"})).status).toBe(404);
  for(const body of [{...change,projectId:"../other"},{...change,sources:[]},{...change,expectedName:null},
    ...["  ","Marble ","a\nb","a\u202eb","x".repeat(17000)].map(name=>({...change,name}))])
    expect((await post(body)).status).toBe(400);
  expect(get).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("compares the exact id, kind and previous name",async()=>{
  const {post,project,get,update}=setup();
  get.mockResolvedValueOnce({...project,id:"proj_fern"});
  expect((await post(change)).status).toBe(404);
  project.kind="personal";
  expect((await post(change)).status).toBe(404);
  project.kind="standard";
  project.name+=" ";
  expect((await post(change)).status).toBe(409);
  expect(update).not.toHaveBeenCalled();
});

it("serializes renames, rechecks the stored label and returns only the receipt",async()=>{
  const {post,get,update}=setup();
  const pair=await Promise.all([post(change),post(change)]);
  expect(pair.map(r=>r.status).sort()).toEqual([200,409]);
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith({projectId,name:change.name});
  expect(get.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0]!);
  expect(get.mock.invocationCallOrder[1]).toBeGreaterThan(update.mock.invocationCallOrder[0]!);
  const result=pair.find(r=>r.ok)!;
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  expect(await result.json()).toEqual({projectId,name:change.name});
  expect((await post(change)).status).toBe(409);
  expect(update).toHaveBeenCalledTimes(1);
  expect((await post({...change,expectedName:change.name,name:"  Atelier  " })).status).toBe(200);
  expect(update).toHaveBeenLastCalledWith({projectId,name:"Atelier"});
});

it("treats stale readback, wrong receipts and lost acknowledgements as unconfirmed without retry",async()=>{
  const {post,project,update}=setup();
  update.mockResolvedValueOnce({...project,name:change.name});
  expect((await post(change)).status).toBe(503);
  update.mockImplementationOnce(async()=>{
    project.name=change.name;
    return {...project,id:"proj_sibling"};
  });
  expect((await post(change)).status).toBe(503);
  update.mockRejectedValueOnce(Error("private diagnostic"));
  const response=await post({...change,expectedName:change.name,name:"Studio"});
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("");
  expect(update).toHaveBeenCalledTimes(3);
});
