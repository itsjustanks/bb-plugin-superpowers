import { describe, expect, it, vi } from "vitest";
import { nestable, dropIntent, moveRoot } from "../lib/thread-nesting";
import { projectSessions } from "../lib/provider-sessions";
import { thread } from "./fixtures";

const a=thread("thr_a",{title:"Inbox",isPinned:true,pinnedAt:9,sectionId:"first"});
const b=thread("thr_b",{title:"Work",isPinned:true,pinnedAt:8,sectionId:"second"});
const c=thread("thr_c");
const pair={child:a,parent:b};
function setup() {
  const rows=[a,b].map(t=>({...t,environmentId:null,visibility:"visible",deletedAt:null as number|null}));
  const get=vi.fn(async({threadId}:{threadId:string})=>rows.find(t=>t.id===threadId));
  const update=vi.fn(async({threadId,...args}:{threadId:string;parentThreadId:string|null;sectionId?:string|null})=>
    Object.assign(rows.find(t=>t.id===threadId)!,args));
  return {sdk:{get,update} as never, get,update,child:rows[0]!,parent:rows[1]!};
}
describe("Move under another chat",()=>{
  it("keeps a normal pin drag vertical and only indents deliberately",()=>{
    expect(dropIntent(a,b,32,false)).toBe("order");
    expect(dropIntent(a,b,38,false)).toBe("nest");
    expect(dropIntent(a,b,0,true)).toBe("nest");
    expect(dropIntent(a,c,0,false)).toBe("nest");
    expect(dropIntent(c,a,0,false)).toBe("nest");
    expect(dropIntent(a,a,50,false)).toBeNull();
    expect(dropIntent(a,undefined,50,false)).toBeNull();
    expect(dropIntent(a,b,55,false,false)).toBe("order");
  });
  it("keeps provider sessions, forks, managed work and orphaned children out of ownership changes",()=>{
    for(const change of [{parentThreadId:"missing"},{archivedAt:1},{isHidden:true},{isArchived:true},
      {lifecycleOwnerThreadId:"owner"},{sourceThreadId:"origin"},{originPluginId:"another"}])
      expect(nestable({...a,...change})).toBe(false);
    const environment={id:"e"} as never;
    const linked=projectSessions([{...a,environment},{...b,environment,createdAt:a.createdAt+1,providerId:"codex"}],
      [{from:a.id,to:b.id,separate:false}]);
    expect(linked.every(t=>!nestable(t))).toBe(true);
    expect(dropIntent(a,{...b,parentThreadId:"other"},45,false)).toBeNull();
  });
  it("changes just the real parent and restores even the old section on Undo",async()=>{
    const {sdk,update,child}=setup();
    await moveRoot(sdk,pair);
    expect(update).toHaveBeenCalledWith({threadId:a.id,parentThreadId:b.id});
    expect(child).toMatchObject({pinnedAt:9,sectionId:"first"});
    await moveRoot(sdk,pair,true);
    expect(update).toHaveBeenLastCalledWith({threadId:a.id,parentThreadId:null,sectionId:"first"});
  });
  it("leaves both workspaces intact when moving between projects",async()=>{
    const {sdk,child,parent}=setup();
    parent.projectId="proj_b";
    await moveRoot(sdk,{child:a,parent:{...b,projectId:"proj_b"}});
    expect(child).toMatchObject({projectId:"proj_a",parentThreadId:b.id});
    expect(parent.projectId).toBe("proj_b");
  });
  it.each(["child","parent"] as const)("rechecks the %s before accepting a drop or an undo",async side=>{
    for(const change of [{id:"wrong"},{title:"Renamed"},{projectId:"elsewhere"},{environmentId:"new"},
      {visibility:"hidden"},{archivedAt:1},{deletedAt:1},{parentThreadId:"other"},{lifecycleOwnerThreadId:"owner"}]){
      const h=setup();
      Object.assign(h[side],change);
      await expect(moveRoot(h.sdk,pair)).rejects.toThrow();
      expect(h.update).not.toHaveBeenCalled();
    }
    const h=setup();
    await moveRoot(h.sdk,pair);
    h[side].parentThreadId="else";
    await expect(moveRoot(h.sdk,pair,true)).rejects.toThrow();
    expect(h.update).toHaveBeenCalledOnce();
  });
  it("does not retry a missing acknowledgment",async()=>{
    const h=setup();
    h.update.mockResolvedValueOnce(h.child);
    await expect(moveRoot(h.sdk,pair)).rejects.toThrow();
    expect(h.update).toHaveBeenCalledOnce();
  });
});
