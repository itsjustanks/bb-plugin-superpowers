import { expect,it,vi } from "vitest";
import { projectFilingStore, placedChats, filings } from "../lib/project-filing";
import { projectChannels, buildChats } from "../lib/model";
import { project, thread } from "./fixtures";
const env={id:"env_a",name:"Studio",branchName:null,path:null,isWorktree:false,providerId:null,workspaceDisplayKind:null};
const a=thread("thr_a",{createdAt:10,environment:env});
const b=thread("thr_b",{createdAt:20,environment:env,providerId:"codex"});
const leaf=thread("thr_leaf",{parentThreadId:a.id});
const projects=[project("proj_a","Alpha"),project("proj_b","Beta")];
const move={threadId:a.id,source:"proj_a",destination:"proj_b"};
const entry={...move,revision:0,previous:null,destinationName:"Beta"};
const replacement={from:a.id,to:b.id,replaced:true as const,separate:false};
it("groups a whole branch without mutating its identity, environment or native source",()=>{
  const all=[a,leaf];
  const groups=projectChannels(buildChats(all,projects),projects,false,"en",[],undefined,placedChats(all,projects,[move],[]));
  expect(groups.map(g=>g.key)).toEqual(["proj_b"]);
  expect(groups[0]?.chats[0]).toMatchObject({thread:a,children:[leaf],project:{id:"proj_a"}});
  expect(a.projectId).toBe("proj_a");
  expect(leaf.parentThreadId).toBe(a.id);
});
it("follows verified provider replacements across archives but never a mention, unrelated session or cycle",()=>{
  const ids=(threads:typeof a[],links:Parameters<typeof placedChats>[3])=>[...placedChats(threads,projects,[move],links).keys()];
  expect(ids([a,b],[replacement])).toEqual([b.id]);
  expect(ids([b],[replacement])).toEqual([b.id]);
  expect(ids([a,b],[{...replacement,replaced:undefined}])).toEqual([a.id]);
  expect(ids([a,b],[{...replacement,separate:true}])).toEqual([a.id]);
  expect(ids([a,b],[replacement,{...replacement,from:b.id,to:a.id}])).toEqual([]);
  expect(ids([a,{...b,environment:null}],[replacement])).toEqual([]);
  expect(ids([a,{...b,projectId:"proj_b"}],[replacement])).toEqual([]);
});
it("requires two visible projects and a visible root",()=>{
  expect(placedChats([a],[projects[0]!],[move],[]).size).toBe(0);
  for(const flags of [{isHidden:true},{isArchived:true},{archivedAt:33},{parentThreadId:b.id},{lifecycleOwnerThreadId:b.id}])
    expect(placedChats([{...a,...flags}],projects,[move],[]).size).toBe(0);
  expect(filings.safeParse({revision:1,rows:[move,move]}).success).toBe(false);
});
function setup(overrides={}) {
  const data=new Map();
  const kv={get:async(k:string)=>data.get(k),set:vi.fn(async(k:string,v:unknown)=>{data.set(k,v);})};
  const get=vi.fn(async({threadId}:{threadId:string})=>({id:threadId,projectId:"proj_a",visibility:"visible",
    parentThreadId:null,lifecycleOwnerThreadId:null,deletedAt:null,archivedAt:null,...overrides}));
  const bb={storage:{kv},sdk:{threads:{get},projects:{get:async({projectId}:{projectId:string})=>projects.find(p=>p.id===projectId)}},
    rpc:{experimental_invalidate:vi.fn()}};
  return {store:projectFilingStore(bb as never,async()=>[replacement]),kv};
}
it("persists only per-user references and serializes competing edits",async()=>{
  const {store,kv}=setup();
  expect(await Promise.all([store.set("one",entry),store.set("one",entry)])).toEqual([{ok:true},{ok:false}]);
  expect(await store.get("two")).toEqual({revision:0,rows:[]});
  expect(await store.get("one")).toEqual({revision:1,rows:[move]});
  expect(kv.set).toHaveBeenCalledOnce();
  const reset={threadId:b.id,source:"proj_a",destination:"proj_a",destinationName:"Alpha",previous:a.id,revision:1};
  expect(await store.set("one",{...reset,threadId:"thr_unrelated"})).toEqual({ok:false});
  expect(await store.set("one",reset)).toEqual({ok:true});
  expect(await store.get("one")).toEqual({revision:2,rows:[]});
});
it("refuses stale destinations, hidden, archived, foreign and lifecycle-only records",async()=>{
  for(const flags of [{visibility:"hidden"},{archivedAt:9},{id:b.id},{deletedAt:1},{parentThreadId:b.id},
    {lifecycleOwnerThreadId:b.id},{projectId:"proj_b"}]){
    const {store,kv}=setup(flags);
    expect(await store.set("one",entry)).toEqual({ok:false});
    expect(kv.set).not.toHaveBeenCalled();
  }
  expect(await setup().store.set("one",{...entry,destinationName:"Other"})).toEqual({ok:false});
});
it("restores the whole joined history while retaining a separate session's preference",async()=>{
  const {store,kv}=setup();
  const user="one";
  const old={...move,threadId:b.id,destination:"proj_c"};
  const separate={...move,threadId:"thr_separate"};
  await kv.set("sidebar-projects:"+user,{revision:5,rows:[move,separate,old]});
  const restore={threadId:b.id,source:"proj_a",destination:"proj_a",destinationName:"Alpha",previous:b.id,revision:5};
  expect(await store.set(user,{...restore,previous:a.id})).toEqual({ok:false});
  expect(await store.set(user,restore)).toEqual({ok:true});
  expect(await store.get(user)).toEqual({revision:6,rows:[separate]});
});
it("allows restoring at the placement limit without displacing unrelated chats",async()=>{
  const {store,kv}=setup();
  const rows=Array.from({length:500},(_,i)=>({...move,threadId:"thr_root"+i}));
  await kv.set("sidebar-projects:one",{revision:0,rows});
  expect(await store.set("one",entry)).toEqual({ok:false,full:true});
  expect(await store.set("one",{...entry,threadId:"thr_root8",previous:"thr_root8",destination:"proj_a",destinationName:"Alpha"})).toEqual({ok:true});
  expect((await store.get("one")).rows).toHaveLength(499);
});
