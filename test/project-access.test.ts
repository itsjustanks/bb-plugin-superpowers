import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { registerProjectHome } from "../lib/project-access";
import { PROJECT_HOME } from "../lib/project-home";

const clean:Array<()=>unknown>=[];
afterEach(async()=>{for (const end of clean.splice(0)) await end();});
const projectId = "proj_launch";
const query = {projectId,action:"connections"};
const account = {
  id:"mc_1",connection:"docs",name:"Documentation",url:"https://server.invalid/private",
  enabled:true, on:true, override:null as "on"|"off"|null, signedIn:true, homeProjectId:null as string|null,
};
const task = {id:"task1",projectId:"b",key:"TEST-5",title:"Release",description:"confidential",status:"todo"};
function setup(enabled=true) {
  const project={id:projectId,name:"Launch",kind:"standard"};
  const configs=[{...account}];
  const boards=[{id:"b",name:"Board",linkedBbProjectId:projectId},{id:"other",name:"Offsite",linkedBbProjectId:"proj_other"}];
  const get=vi.fn(async()=>project);
  const set=vi.fn(async (input:{connection:string,override:typeof account.override})=>{
    const row=configs.find(c=>c.id===input.connection)!;
    row.override=input.override;
    row.on=input.override==="on" || (input.override===null && row.enabled);
    return {connection:{...row,headerNames:["token"]}};
  });
  const list=vi.fn(async()=>({tasks:[task,{...task,id:"other",title:"Other",projectId:"other"}],nextCursor:"next"}));
  const rpc=vi.fn(async ({method,input,outputSchema}:{method:string;input:Parameters<typeof set>[0];outputSchema:{parse:(v:unknown)=>unknown}}) => {
    switch(method) {
      case "access.project": return outputSchema.parse({project,connections:configs});
      case "access.setProject": return outputSchema.parse(await set(input));
      case "listProjects": return outputSchema.parse({projects:boards});
      case "listTasks": return outputSchema.parse(await list());
      default: throw Error("Unexpected operation");
    }
  });
  const plugins=vi.fn(async()=>({plugins:[]}));
  const {bb,harness:h}=createFakePluginHost({pluginId:"superpowers",experiments:enabled?["mcpGateway"]:[],
    sdk:{projects:{get},plugins:{callRpc:rpc,list:plugins}} as never});
  clean.push(()=>h.dispose());
  registerProjectHome(bb);
  const post = (body:unknown,owner=true) => h.fetchHttp("POST",PROJECT_HOME,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"other"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  return {post,project,get,set,rpc,list,boards,configs};
}
it("limits project reads and writes to the owner and a strict project command",async()=>{
  const {post,rpc,get}=setup();
  expect((await post(query,false)).status).toBe(403);
  expect((await post({...query,action:"tasks"},false)).status).toBe(403);
  expect((await post({...query,projectId:"../other"})).status).toBe(400);
  expect((await post({...query,includeKeys:true})).status).toBe(400);
  expect(get).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it("limits a change to one reviewed project, strips private metadata and verifies the result",async()=>{
  const {post,rpc,set}=setup();
  const receipt=await post(query);
  expect(receipt.headers.get("Cache-Control")).toBe("no-store");
  const {rows}=await receipt.json();
  expect(rows).toEqual([{id:"mc_1",name:account.name,slug:"docs",on:true,enabled:true,override:null,revision:expect.any(String)}]);
  expect(set).not.toHaveBeenCalled();
  const input={...query,action:"set",connection:"mc_1",override:"off",expected:rows[0].revision};
  const [a,b]=await Promise.all([post(input),post(input)]);
  expect([a.status,b.status].sort()).toEqual([200,409]);
  const updated=await (a.status===200?a:b).json();
  expect(updated.rows[0].on).toBe(false);
  expect(JSON.stringify(updated)).not.toContain("private");
  expect(set).toHaveBeenCalledTimes(1);
  expect(set).toHaveBeenCalledWith({projectId,connection:"mc_1",override:"off"});
  expect(rpc.mock.calls.every(([req])=>req.method==="access.project"||req.method==="access.setProject")).toBe(true);
  const restored=await post({...input,expected:updated.rows[0].revision,override:null});
  expect((await restored.json()).rows[0].on).toBe(true);
});
it("refuses a stale identity, another project's connection or a personal project override",async()=>{
  const {post,project,configs,set}=setup();
  const row=(await (await post(query)).json()).rows[0];
  const cmd={...query,action:"set",connection:row.id,expected:row.revision,override:"off"};
  expect((await post(cmd,false)).status).toBe(403);
  configs[0]!.url+="?v=2";
  expect((await post(cmd)).status).toBe(409);
  configs[0]!.homeProjectId="proj_other";
  await expect((await post(query)).json()).resolves.toMatchObject({rows:[]});
  expect((await post(cmd)).status).toBe(409);
  project.kind="personal";
  expect((await post(cmd)).status).toBe(404);
  expect(set).not.toHaveBeenCalled();
});
it("never retries a write whose outcome cannot be confirmed",async()=>{
  const {post,set}=setup();
  const row=(await (await post(query)).json()).rows[0];
  set.mockRejectedValueOnce(Error("private failure"));
  const res=await post({...query,action:"set",connection:row.id,expected:row.revision,override:"off"});
  expect(res.status).toBe(503);
  expect(await res.text()).toBe("");
  expect(set).toHaveBeenCalledOnce();
});
it("returns a bounded page from linked boards only, with no descriptions, and detects relinks",async()=>{
  const {post,list,boards}=setup();
  const cmd={action:"tasks",projectId};
  const result=await post(cmd);
  expect(await result.json()).toEqual({projectId,board:"b",boards:[{id:"b",name:"Board"}],
    rows:[{id:"task1",key:"TEST-5",title:"Release",status:"todo"}],next:{board:"b",cursor:"next"}});
  expect((await post({...cmd,page:{board:"other"}})).status).toBe(409);
  expect(list).toHaveBeenCalledOnce();
  list.mockImplementationOnce(async()=>{boards[0]!.linkedBbProjectId="proj_other";return {tasks:[task],nextCursor:"again"};});
  expect((await post(cmd)).status).toBe(409);
  expect((await (await post(cmd)).json()).rows).toEqual([]);
});
it("detects disabled optional features without changing the host",async()=>{
  const {post,rpc,set}=setup(false);
  expect((await post(query)).status).toBe(424);
  expect((await post({...query,action:"set",expected:"0".repeat(64),connection:"mc_1",override:"on"})).status).toBe(424);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockRejectedValueOnce(new Error("unavailable"));
  expect((await post({action:"tasks",projectId})).status).toBe(424);
  expect(set).not.toHaveBeenCalled();
});
