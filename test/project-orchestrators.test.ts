import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { expect,it,vi } from "vitest";
import { projectOrchestrators,roleGuide } from "../lib/project-orchestrators";
import { orchestratorTitle,type LeadSwitch } from "../lib/project-leads";
import { swarmRequest } from "../lib/agent-swarm";

const projectId="proj_north", first="thr_owner", next="thr_other";
function fixture(enabled=true) {
  const project={id:projectId,name:"Northstar",kind:"standard"};
  const row=(id:string,n:number)=>({
    id,projectId,title:"Original "+n as string|null,createdAt:n,providerId:"codex",environmentId:"env_one",
    visibility:"visible",archivedAt:null,deletedAt:null,parentThreadId:null as string|null,pinnedAt:null as number|null,
    lifecycleOwnerThreadId:null,originPluginId:null,sourceThreadId:null,originKind:null,
  });
  const a=row(first,1), b=row(next,2);
  const config={enabled,bots:[] as string[]|null};
  const owner={picks:[] as {projectId:string;threadId:string}[],revision:0,replacements:[] as LeadSwitch[]};
  const storage=new Map<string,unknown>();
  const rows=[a,b];
  const abort=new AbortController();
  const get=vi.fn(async({threadId}:{threadId:string})=>rows.find(t=>t.id===threadId)!);
  const update=vi.fn(async({threadId,title}:{threadId:string;title:string|null})=>{
    const t=await get({threadId});
    t.title=title;
    return t;
  });
  const events=new Map<string,(arg:{thread:typeof a})=>void>();
  let start!:(signal:AbortSignal)=>Promise<void>;
  const list=vi.fn(async()=>rows.map(t=>({...t})));
  const service=projectOrchestrators({
    sdk:{projects:{list:async()=>[project],get:async()=>project},threads:{list,get,update},plugins:{callRpc:async()=>owner}},
    storage:{kv:{get:async(k:string)=>storage.get(k),set:async(k:string,v:unknown)=>storage.set(k,v)}},
    events:{on:(name:string,cb:(arg:{thread:typeof a})=>void)=>events.set(name,cb)},
    background:{service:(_:string,s:{start:typeof start})=>{start=s.start;}},
  } as unknown as BbPluginApi,async()=>config);
  const running=start(abort.signal);
  return {a,b,project,config,owner,get,update,list,events,...service,stop:async()=>{abort.abort();await running;}};
}

it("only names and guides the elected parent, then restores its previous title",async()=>{
  const f=fixture();
  await f.refresh();
  expect(f.a.title).toBe("Northstar (Orchestrator)");
  expect(f.update).toHaveBeenCalledTimes(1);
  expect(f.guidance(projectId,first)).toBe(roleGuide);
  expect(f.guidance("proj_other",first)).toBeNull();
  expect(f.guidance(projectId,next)).toBeNull();
  f.owner.picks=[{projectId,threadId:next}];
  await f.refresh(projectId);
  expect(f.a.title).toBe("Original 1");
  expect(f.b.title).toBe("Northstar (Orchestrator)");
  expect(f.guidance(projectId,first)).toBeNull();
  expect(f.guidance(projectId,next)).toBe(roleGuide);
  await f.stop();
  expect(f.guidance(projectId,next)).toBeNull();
});

it("follows verified provider replacements without rewriting the earlier session",async()=>{
  const f=fixture();
  f.owner.picks=[{projectId,threadId:first}];
  f.b.providerId="claude-code";
  await f.refresh();
  f.owner.replacements=[{from:first,to:next,separate:false}];
  await f.refresh();
  expect(f.guidance(projectId,next)).toBeNull();
  f.b.title=f.a.title;
  f.a.title="Previous · Codex";
  f.owner.replacements[0]!.replaced=true;
  await f.refresh();
  expect(f.guidance(projectId,next)).toBe(roleGuide);
  expect(f.guidance(projectId,first)).toBeNull();
  expect(f.a.title).toBe("Previous · Codex");
  f.project.name="New name";
  await f.refresh(projectId);
  expect(f.b.title).toBe("New name (Orchestrator)");
  await f.stop();
});

it("respects an explicit rename even back to the original title",async()=>{
  const f=fixture();
  await f.refresh();
  f.a.title="Original 1";
  await f.refresh();
  expect(f.a.title).toBe("Original 1");
  expect(f.update).toHaveBeenCalledTimes(1);
  await f.stop();
});

it("does not scan when disabled and clears instructions on opt-out",async()=>{
  const f=fixture(false);
  await f.refresh();
  expect(f.list).not.toHaveBeenCalled();
  f.config.enabled=true;
  await f.reset();
  expect(f.guidance(projectId,first)).toBeTruthy();
  f.config.enabled=false;
  await f.reset();
  expect(f.guidance(projectId,first)).toBeNull();
  await f.stop();
});

it.each(["personal","bot","hidden","child","unavailable","invalid pins","stale"])("refuses %s targets",async kind=>{
  const f=fixture();
  f.b.parentThreadId=first;
  if(kind==="personal")f.project.kind="personal";
  if(kind==="bot")f.config.bots=[first];
  if(kind==="hidden")f.a.visibility="hidden";
  if(kind==="child")f.a.parentThreadId=next;
  if(kind==="unavailable")f.owner.picks=[{projectId,threadId:"thr_gone"}];
  if(kind==="invalid pins")f.config.bots=null;
  if(kind==="stale")f.get.mockResolvedValue({...f.a,title:"Owner edit"});
  await f.refresh();
  expect(f.update).not.toHaveBeenCalled();
  expect(f.guidance(projectId,first)).toBeNull();
  await f.stop();
});

it("updates a changed pin on read without scanning every active turn",async()=>{
  const f=fixture();
  await f.refresh();
  f.list.mockClear();
  f.events.get("thread.active")!({thread:f.a});
  expect(f.list).not.toHaveBeenCalled();
  f.b.pinnedAt=12;
  f.events.get("experimental_thread.read")!({thread:f.b});
  await vi.waitFor(()=>expect(f.guidance(projectId,next)).toBe(roleGuide));
  expect(f.list).toHaveBeenCalledTimes(1);
  await f.stop();
});

it("keeps names bounded and loops scoped to an authorized goal",()=>{
  expect(orchestratorTitle("Northstar (Orchestrator)")).toBe("Northstar (Orchestrator)");
  expect(orchestratorTitle("🚀".repeat(150))!.length).toBeLessThanOrEqual(200);
  expect(orchestratorTitle("one\ntwo")).toBeUndefined();
  expect(roleGuide.length).toBeLessThan(750);
  expect(roleGuide).toContain("Prefer agent loops");
  expect(roleGuide).toContain("no progress");
  expect(roleGuide).not.toContain("Northstar");
  expect(swarmRequest("Work",2)).toContain("same worker");
  expect(swarmRequest("Plan",null)).not.toContain("Run bounded agent loops");
});
