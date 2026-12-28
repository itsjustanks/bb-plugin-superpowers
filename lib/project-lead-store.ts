import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { EMPTY_LEADS, PROJECT_LEADS_CHANNEL, type LeadEdit } from "./project-leads";
import { leadOrigins, leadState } from "./project-lead-contract";
import type { Switches } from "./provider-sessions";

const ORIGINS = "project-lead-origins";

// A personal navigation preference, like pin positions. No user titles,
// permission changes, messages, agent allocation or native tree edits.
export function createProjectLeadStore(bb:BbPluginApi) {
  const key=(user:string)=>"project-leads:"+user;
  const get=async(user:string)=>leadState.parse(await bb.storage.kv.get(key(user))??EMPTY_LEADS);
  let pending=Promise.resolve();
  const set=(user:string,{revision,projectId,threadId}:LeadEdit)=>{
    const task=pending.then(async()=>{
      const current=await get(user);
      if (current.revision!==revision) return {ok:false};
      if (threadId!==null) {
        const row=await bb.sdk.threads.get({threadId});
        if (row.id!==threadId || row.projectId!==projectId || row.visibility!=="visible" ||
            row.archivedAt!==null || row.deletedAt!==null || row.parentThreadId!==null || row.lifecycleOwnerThreadId!==null)
          throw Error("Choose an active parent chat in this project.");
      }
      const picks=current.picks.filter(p=>p.projectId!==projectId);
      if (threadId!==null) picks.push({projectId,threadId});
      const next=leadState.parse({revision:revision+1,picks});
      await bb.storage.kv.set(key(user),next);
      // Each device re-reads only its own user's choices.
      try { bb.rpc.experimental_invalidate([PROJECT_LEADS_CHANNEL]); } catch { /* Refetch on reconnect. */ }
      return {ok:true};
    });
    pending=task.then(()=>{},()=>{});
    return task;
  };

  // Keep a bounded age index separate from the native provider-switch record.
  // After an older session leaves the active list its successor should still
  // outrank newer parents. An index entry alone never proves a replacement.
  async function replacements({links}:Switches) {
    const confirmed=links.filter((l):l is typeof l & {replaced:true}=>l.replaced===true);
    if (!confirmed.length) return [];
    const ages=leadOrigins.safeParse(await bb.storage.kv.get(ORIGINS)).data??[];
    const byTo=new Map(ages.map(edge=>[edge.to,edge]));
    return confirmed.map<typeof confirmed[number] & {originAt?:number}>(edge=>{
      const age=byTo.get(edge.to);
      // BB rejects explicit undefined values, even for optional RPC fields.
      // Earlier versions recorded the switch without recording its age.
      return age?.from===edge.from ? {...edge,originAt:age.originAt} : edge;
    });
  }
  async function inherit(state:Switches,from:string,to:string,createdAt:number) {
    const edges=await replacements(state);
    if (!edges.some(e=>e.from===from && e.to===to)) return;
    const prior=edges.find(e=>e.to===from)?.originAt;
    const ages=edges.flatMap(e=>e.originAt!==undefined && e.to!==to
      ? [{from:e.from,to:e.to,originAt:e.originAt}] : []);
    ages.push({from,to,originAt:Math.min(prior??createdAt,createdAt)});
    await bb.storage.kv.set(ORIGINS,leadOrigins.parse(ages));
  }
  return {get,set,replacements,inherit};
}
