import { expect,it,vi } from "vitest";
import { thread } from "./fixtures";
import { EMPTY_LEADS,projectLeads } from "../lib/project-leads";
import { createProjectLeadStore } from "../lib/project-lead-store";
import { leadRpc } from "../lib/project-lead-contract";

const environment={id:"env_a",name:"Studio",branchName:null,path:null,isWorktree:false,providerId:null,workspaceDisplayKind:null};
const a=thread("thr_a",{createdAt:10,environment,isPinned:true});
const b=thread("thr_b",{createdAt:20,environment,isPinned:true});
const c=thread("thr_c",{createdAt:30,environment,providerId:"codex",isPinned:true});
const d=thread("thr_d",{createdAt:40,environment,providerId:"opencode",isPinned:true});
const rows=[a,b,c,d];
const active={revision:1,picks:[{projectId:a.projectId,threadId:a.id}]};
const first={from:a.id,to:c.id,separate:false,replaced:true} as const;
const second={...first,from:c.id,to:d.id};
const lead=(threads=rows,links:Parameters<typeof projectLeads>[1]=[],saved=EMPTY_LEADS,bots:string[]=[]) =>
  projectLeads(threads,links,saved,bots).get(a.projectId);
it("selects the oldest pinned parent before a newer chat or an older unpinned one",()=>{
  const old=thread("thr_earlier",{createdAt:1,updatedAt:1e9});
  expect(lead([old,d,c,b,a])?.thread.id).toBe(a.id);
  expect(lead([old,d],[],EMPTY_LEADS,[d.id])?.thread.id).toBe(old.id);
  expect(lead([d],[],EMPTY_LEADS,[d.id])?.thread.id).toBe(d.id);
  expect(lead([{...a,isPinned:false},b],[],active)?.thread.id).toBe(a.id);
});
it("blocks lifecycle-owned, hidden, archived and reparented leads and keeps the previous preference dormant",()=>{
  for (const key of [{parentThreadId:b.id},{lifecycleOwnerThreadId:b.id},{isHidden:true},{isArchived:true},{archivedAt:1}]) {
    expect(lead([{...a,...key},b],[],active)).toMatchObject({thread:{id:b.id},unavailable:true});
    expect(lead([{...a,...key}],[],active)).toBeUndefined();
  }
  expect(lead(rows,[],active)?.thread.id).toBe(a.id);
});
it("follows confirmed replacements across providers even with a separated view or archived predecessor",()=>{
  expect(lead(rows,[first,second])?.thread.id).toBe(d.id);
  expect(lead([b,d],[first,second],active)?.thread.id).toBe(d.id);
  expect(lead(rows,[{...first,separate:true}],active)?.thread.id).toBe(c.id);
  expect(lead(rows,[first,second])?.candidates.map(t=>t.id)).toEqual([d.id,b.id]);
  expect(lead(rows,[{...first,replaced:undefined}],active)?.thread.id).toBe(a.id);
});
it("rejects switches across projects, checkouts, levels or providers that did not change",()=>{
  for (const change of [{projectId:"proj_b"},{environment:{...environment,id:"env_new"}},{parentThreadId:a.id},
      {providerId:a.providerId},{isHidden:true},{isArchived:true},{createdAt:5}]) {
    expect(lead([a,b,{...c,...change}],[first],active)?.thread.id).toBe(a.id);
  }
  expect(lead([b,{...c,projectId:"proj_b"}],[first],active)?.thread.id).toBe(b.id);
});
it("keeps saved choices per user, serializes stale writes and only invalidates reads after persistence",async()=>{
  const state=new Map<string,unknown>();
  const record={...a,visibility:"visible",deletedAt:null};
  const invalidate=vi.fn();
  const get=vi.fn(async()=>record);
  const store=createProjectLeadStore({storage:{kv:{get:(k:string)=>state.get(k),set:(k:string,v:unknown)=>state.set(k,v)}},
    sdk:{threads:{get}},rpc:{experimental_invalidate:invalidate}} as never);
  const edit={revision:0,projectId:a.projectId,threadId:a.id};
  expect(await Promise.all([store.set("owner",edit),store.set("owner",edit)])).toEqual([{ok:true},{ok:false}]);
  expect(invalidate).toHaveBeenCalledExactlyOnceWith(["project-leads"]);
  expect(await store.get("owner")).toEqual(active);
  expect(await store.get("other")).toEqual(EMPTY_LEADS);
  expect(JSON.stringify([...state.values()])).not.toContain("Studio");
  for(const patch of [{id:b.id},{visibility:"hidden"},{deletedAt:1},{archivedAt:1},{projectId:"proj_other"},{lifecycleOwnerThreadId:b.id},{parentThreadId:b.id}]) {
    get.mockResolvedValueOnce({...record,...patch} as typeof record);
    await expect(store.set("other",edit)).rejects.toThrow("active parent");
  }
  expect(await store.get("other")).toEqual(EMPTY_LEADS);
  expect(await store.set("owner",{...edit,revision:1,threadId:null})).toEqual({ok:true});
  expect(await store.get("owner")).toEqual({revision:2,picks:[]});
  expect(leadRpc.project_lead_set.input.safeParse({...edit,projectId:"../proj_a"}).success).toBe(false);
  expect(leadRpc.project_lead_set.input.safeParse({...edit,user:"other"}).success).toBe(false);
});

it("returns JSON-safe lead records for switches created before the age index existed",async()=>{
  const store=createProjectLeadStore({storage:{kv:{get:async()=>undefined}}} as never);
  const replacements=await store.replacements({revision:1,links:[first]});
  const result=leadRpc.project_leads_get.output.parse({...EMPTY_LEADS,replacements});
  expect(result.replacements).toStrictEqual([first]);
  expect(lead(rows,replacements,active)?.thread.id).toBe(c.id);
});

it("preserves only the known origins in a mix of old, mismatched and indexed replacements",async()=>{
  const ages=[{from:"thr_old",to:first.to,originAt:11},{from:second.from,to:second.to,originAt:0}];
  const store=createProjectLeadStore({storage:{kv:{get:async()=>ages}}} as never);
  const replacements=await store.replacements({revision:1,links:[first,second]});
  expect(replacements).toStrictEqual([first,{...second,originAt:0}]);
  expect(JSON.parse(JSON.stringify(replacements))).toStrictEqual(replacements);
});

it("retains the original age when an automatic lead switches twice and earlier chats are archived",async()=>{
  const state=new Map<string,unknown>();
  const init=()=>createProjectLeadStore({storage:{kv:{
    get:async (key:string)=>state.get(key),set:async (key:string,value:unknown)=>state.set(key,value),
  }}} as never);
  const one={revision:1,links:[first]};
  const two={revision:2,links:[first,second]};
  await init().inherit(one,a.id,c.id,a.createdAt);
  await init().inherit(two,c.id,d.id,c.createdAt);
  const verified=await init().replacements(two);
  expect(verified.map(r=>r.originAt)).toEqual([10,10]);
  expect(lead([b,d],verified)?.thread.id).toBe(d.id);
  expect(lead([b,d],verified,{revision:3,picks:[{projectId:b.projectId,threadId:b.id}]})?.thread.id).toBe(b.id);
  expect(await init().replacements({revision:3,links:[{...second,replaced:undefined}]})).toEqual([]);
  expect((await init().replacements({revision:4,links:[{...second,from:"thr_other"}]}))[0]?.originAt).toBeUndefined();
  expect(lead([b,d],[])?.thread.id).toBe(b.id);
});

it("never groups parents on ambiguous host metadata or promotes a child to lead",()=>{
  const input=[{...a,environment:null},{...c,environment:null}];
  expect(lead(input,[first],active)?.thread.id).toBe(a.id);
  expect(lead([{...c,parentThreadId:b.id}], [first],active)).toBeUndefined();
  expect(lead([{...c,originKind:"fork"}, {...b,isPinned:false}])?.thread.id).toBe(b.id);
});
