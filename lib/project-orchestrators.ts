import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { leadRpc } from "./project-lead-contract";
import { orchestratorTitle, projectLeads } from "./project-leads";
import { threadIdPattern } from "./provider-sessions";

// Never include titles, names, messages or project documents in the role.
// These instructions supplement the normal BB project and thread context.
export const verificationLoop = "Prefer agent loops for multi-step work. Set acceptance checks, act, verify and return specific gaps to the same owner. Recheck after fixes. Stop on success, a blocker, no progress or the agreed limit.";
export const roleGuide = 'You orchestrate this BB project. Check relevant AGENTS.md, skills and existing work (bb thread list --project "$BB_PROJECT_ID" --limit 20 and bb tasks project list if available). Keep small tasks local. ' +
  verificationLoop + " For authorized swarms or UltraCode, read bb guide threads and use the swarm skill if available. Reuse BB children, isolate concurrent edits and integrate here. Honor permissions, models, tiers and budgets.";

const record=z.strictObject({
  id:z.string().regex(threadIdPattern), original:z.string().nullable(), assigned:z.string(), pending:z.string().nullable().optional(),
});
type RecordRow=z.infer<typeof record>;
type Row=Awaited<ReturnType<BbPluginApi["sdk"]["threads"]["list"]>>[number];
type Settings=()=>Promise<{enabled:boolean;bots:string[]|null}>;
const key=(projectId:string)=>"orchestrator-title:"+projectId;

function ordinary(t:Pick<Row,"id"|"projectId"|"visibility"|"archivedAt"|"deletedAt"|"parentThreadId"|
  "lifecycleOwnerThreadId"|"sourceThreadId"|"originKind"|"originPluginId">,projectId:string,bots:string[]) {
  return t.projectId===projectId && t.visibility==="visible" && t.archivedAt===null && t.deletedAt===null &&
    !t.parentThreadId && !t.lifecycleOwnerThreadId && !t.sourceThreadId && !t.originKind &&
    !t.originPluginId && !bots.includes(t.id);
}

// The role follows the owner's actual sidebar election. A client's display
// title, a manual mention or another user's preference is never authority.
export function projectOrchestrators(bb:BbPluginApi,settings:Settings) {
  const roles=new Map<string,string>();
  // BB exposes no dedicated pin-change event. Compare only cheap event
  // metadata on reads and starts. A regular turn needs no extra inventory.
  const pins=new Map<string,number|null>();
  let signal:AbortSignal|undefined;
  let generation=0;
  let queue=Promise.resolve();
  const guidance=(projectId:string,id:string)=>roles.get(projectId)===id ? roleGuide : null;

  async function reconcile(scope:string|undefined,epoch:number,abort:AbortSignal) {
    const live=()=>!abort.aborted && epoch===generation;
    if(!live())return;
    const {enabled,bots}=await settings();
    if(!live())return;
    if(!enabled || !bots){roles.clear();return;}
    const {threads,projects,plugins}=bb.sdk;
    const owner=await plugins.callRpc({
      pluginId:"superpowers",method:"project_leads_get",input:null,
      outputSchema:leadRpc.project_leads_get.output,signal:abort,
    });
    const inventory=scope ? [await projects.get({projectId:scope,signal:abort})] : await projects.list({signal:abort});
    const rows=new Map<string,Row>();
    for(let offset=0;live();offset+=200) {
      const page=await threads.list({archived:false,hasParent:false,limit:200,offset,signal:abort,
        ...(scope && {projectId:scope})});
      for(const t of page) {
        if(rows.has(t.id) || rows.size>=5000)throw Error("Unstable project inventory");
        rows.set(t.id,t);
      }
      if(page.length<200)break;
    }
    if(!live())return;
    if(!scope)pins.clear();
    for(const t of rows.values())pins.set(t.id,t.pinnedAt);
    const candidates=[...rows.values()].filter(t=>t.deletedAt===null).map(t=>({
      ...t,isArchived:t.archivedAt!==null,isHidden:t.visibility!=="visible",isPinned:t.pinnedAt!==null,
      environment:t.environmentId ? {id:t.environmentId} : null,
    }));
    const leads=projectLeads(candidates,owner.replacements,owner,bots);
    const prior=new Map(owner.replacements.map(edge=>[edge.to,edge.from]));
    for(const project of inventory) {
      if(!live())return;
      const projectId=project.id;
      if(project.kind!=="standard" || projectId==="proj_personal" || scope && scope!==projectId)continue;
      const title=orchestratorTitle(project.name);
      const lead=leads.get(projectId);
      // Never rename a temporary fallback for an unavailable saved choice.
      const next=lead && !lead.unavailable && ordinary(lead.thread,projectId,bots) ? lead.thread : undefined;
      if(!title || !next) {roles.delete(projectId);continue;}
      if(roles.get(projectId)!==next.id)roles.delete(projectId);
      const saved=await bb.storage.kv.get(key(projectId));
      if(!live())return;
      const old=saved==null?null:record.parse(saved);
      const same=old?.id===next.id;
      let transferring=false;
      if(old && !same) {
        let id=next.id;
        const seen=new Set<string>();
        while(prior.has(id) && !seen.has(id)){
          seen.add(id);
          id=prior.get(id)!;
          if(id===old.id){transferring=true;break;}
        }
      }
      async function write(row:Row,value:string|null) {
        const threadId=row.id;
        const before=await threads.get({threadId,signal:abort});
        if(!live() || before.id!==threadId || !ordinary(before,projectId,bots!) ||
          before.title!==row.title || before.pinnedAt!==row.pinnedAt || before.createdAt!==row.createdAt)return false;
        if(row.title===value)return true;
        const changed=await threads.update({threadId,title:value});
        const after=await threads.get({threadId,signal:abort});
        return live() && changed.id===threadId && after.id===threadId && after.title===value &&
          ordinary(after,projectId,bots!);
      }
      if(old && !same && !transferring) {
        const former=rows.get(old.id);
        if(former && ordinary(former,projectId,bots) && former.title===old.assigned &&
           !await write(former,old.original))continue;
      }
      // An explicit later rename wins. Never continually reset a user's title.
      if(same && next.title!==old.assigned && next.title!==old.pending) {
        roles.set(projectId,next.id);
        continue;
      }
      const entry:RecordRow={id:next.id,assigned:title,
        original:same || transferring ? old!.original : next.title};
      // Keep the original through a lost write receipt. Once verified,
      // even a manual rename back to that original must be respected.
      if(!same || old.assigned!==title) {
        if(!live())return;
        await bb.storage.kv.set(key(projectId),{...entry,pending:next.title});
      }
      if(!live())return;
      if(await write(next,title) && live()) {
        if(!same || old.assigned!==title || old.pending!==undefined)
          await bb.storage.kv.set(key(projectId),entry);
        if(live())roles.set(projectId,next.id);
      }
    }
  }

  function refresh(projectId?:string) {
    if(!signal || signal.aborted || projectId==="proj_personal")return;
    const abort=signal,epoch=generation;
    queue=queue.then(()=>reconcile(projectId,epoch,abort)).catch(()=>{
      if(epoch!==generation)return;
      if(projectId)roles.delete(projectId);else roles.clear();
      if(!abort.aborted)bb.log?.warn("Could not verify the project orchestrator. Check the active parent and plugin settings.");
    });
    return queue;
  }
  function reset(){
    generation++;
    pins.clear();
    roles.clear();
    return refresh();
  }
  bb.background?.service?.("project-orchestrators",{
    async start(abort){
      if(abort.aborted)return;
      signal=abort;
      await new Promise<void>(resolve=>{
        abort.addEventListener("abort",()=>{roles.clear();resolve();},{once:true});
        void refresh();
      });
      await queue;
    },
  });
  for(const event of ["thread.created","thread.archived","thread.unarchived","thread.deleted","experimental_thread.parentChanged"] as const)
    bb.events?.on(event,({thread})=>{
      if(thread.lifecycleOwnerThreadId || event!=="experimental_thread.parentChanged" && thread.parentThreadId)return;
      pins.delete(thread.id);
      if(roles.get(thread.projectId)===thread.id)roles.delete(thread.projectId);
      void refresh(thread.projectId);
    });
  for(const event of ["experimental_thread.read","thread.active"] as const)
    bb.events?.on(event,({thread})=>{
      if(pins.has(thread.id) && pins.get(thread.id)!==thread.pinnedAt)void refresh(thread.projectId);
    });
  return {guidance,refresh,reset};
}
