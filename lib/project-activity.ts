import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { attentionTime, maySuggest } from "./chat-activity";

export type Blocker = { thread:Thread; parent?:Thread; reason:"Needs input"|"Send failed"|"Error"|"Waiting for host" };
export const suggestionLifetime = 24 * 60 * 60 * 1000;

export function blockerReason(t:Thread):Blocker["reason"]|undefined {
  if(t.hasPendingInteraction || t.indicator==="waiting-for-input") return "Needs input";
  if(t.queuedWork==="failed" || t.indicator==="queued-failed") return "Send failed";
  if(t.status==="error" || t.runtimeStatus==="error" || t.indicator==="unread-error") return "Error";
  if(t.runtimeStatus==="waiting-for-host") return "Waiting for host";
}

// Count the live BB rows once, regardless of the selected orchestrator or
// what is expanded in the sidebar. A pending draft is not a completed run.
export function projectActivity(projectId:string, threads:readonly Thread[]) {
  const visible=new Map(threads.filter(t=>t.projectId===projectId && !t.isHidden && !t.isArchived &&
    t.archivedAt==null).map(t=>[t.id,t]));
  const blockers:Blocker[]=[];
  let latest:Thread|undefined;
  let busy=false;
  for(const t of visible.values()) {
    const parentId=t.parentThreadId ?? t.lifecycleOwnerThreadId;
    const parent=parentId?visible.get(parentId):undefined;
    const reason=blockerReason(t);
    if(reason) blockers.push({thread:t,parent,reason});
    if(t.activity.backgroundAgents>0 || t.indicator==="background-agent") busy=true;
    if(!parentId || t.originKind==="fork") continue;
    if(!maySuggest(t) || t.runtimeStatus!=="idle" || t.queuedWork!=="none") busy=true;
    if(!parent || parent===t || t.experimental_statusChangedAt<=t.createdAt) continue;
    if(!latest || t.experimental_statusChangedAt>latest.experimental_statusChangedAt) latest=t;
  }
  blockers.sort((a,b)=>Number(b.reason==="Needs input")-Number(a.reason==="Needs input") ||
    attentionTime(b.thread)-attentionTime(a.thread) || a.thread.id.localeCompare(b.thread.id));
  return {blockers, lastChild:!busy && !blockers.length ? latest : undefined};
}
