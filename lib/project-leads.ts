import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { sameLevel, type Switch } from "./provider-sessions";

export const PROJECT_LEADS_CHANNEL = "project-leads";
export const EMPTY_LEADS: ProjectLeads = { revision:0, picks:[] };
export type ProjectLeads = { revision:number; picks:{projectId:string; threadId:string}[] };
export type LeadEdit = { revision:number; projectId:string; threadId:string|null };
type Candidate = Pick<Thread,"id"|"projectId"|"parentThreadId"|"lifecycleOwnerThreadId"|"isHidden"|"isArchived"|
  "archivedAt"|"createdAt"|"isPinned"|"providerId"|"originKind"|"originPluginId"|"sourceThreadId"> &
  {environment:{id:string|null}|null};
export type Lead<T extends Candidate=Thread> = { thread:T; automatic:T; candidates:T[]; saved:string|null; unavailable:boolean };
export type LeadSwitch = Switch & {originAt?:number};

export function orchestratorTitle(name:string) {
  const suffix=" (Orchestrator)";
  const label=name.trim().replace(/\s*\(Orchestrator\)$/i,"").slice(0,200-suffix.length)
    .replace(/[\uD800-\uDBFF]$/,"").trimEnd();
  if(!label || /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(label))return;
  return label+suffix;
}

export function canLead(t:Candidate) {
  return !t.parentThreadId && !t.lifecycleOwnerThreadId && !t.isHidden && !t.isArchived && t.archivedAt == null;
}

// Only a completed Replace has the meaning of "same conversation". A
// continuation, a grouping preference or a mention alone never moves a lead.
// The store accepts a replacement only after BB verifies the actual pair.
// Keep following a saved id even if the old session has since been archived.
function successors(threads:readonly Candidate[], links:readonly LeadSwitch[]) {
  const next=new Map<string,string>();
  const origins=new Map<string,number>();
  const byId=new Map(threads.map(t=>[t.id,t]));
  for (const {from,to,replaced,originAt} of links) {
    if (!replaced || from===to) continue;
    const a=byId.get(from),b=byId.get(to);
    if (a && b && (!sameLevel(a,b) || !a.environment?.id || a.environment.id!==b.environment?.id)) continue;
    // A later explicit replacement of a separated session supersedes its old link.
    next.set(from,to);
    if (b && originAt!=null && originAt<b.createdAt) origins.set(to,originAt);
  }
  function resolve(projectId:string,id:string) {
    const seen=new Set<string>();
    let last:string|undefined;
    while (!seen.has(id)) {
      seen.add(id);
      const t=byId.get(id);
      if (t) {
        if (t.projectId!==projectId || t.parentThreadId || t.lifecycleOwnerThreadId) break;
        if (canLead(t)) last=t.id;
      }
      const after=next.get(id);
      if (!after) break;
      if (seen.has(after)) return undefined;
      id=after;
    }
    return last;
  }
  return {resolve,origins};
}

// Always use the whole native inventory. Sorting a view, browsing a folder,
// opening a worker, or a new message arriving must never pick a different lead.
export function projectLeads<T extends Candidate>(
  threads:readonly T[], links:readonly LeadSwitch[], saved:ProjectLeads, bots:readonly string[],
) {
  const {resolve,origins}=successors(threads,links);
  const starts=new Map<string,number>();
  const groups=new Map<string,T[]>();
  for (const thread of threads) {
    if (!canLead(thread)) continue;
    const id=resolve(thread.projectId,thread.id)??thread.id;
    starts.set(id,Math.min(origins.get(thread.id)??thread.createdAt,starts.get(id)??Infinity));
    if (id!==thread.id) continue;
    const rows=groups.get(thread.projectId)??[];
    rows.push(thread);
    groups.set(thread.projectId,rows);
  }
  const picks=new Map(saved.picks.map(p=>[p.projectId,p.threadId]));
  const botIds=new Set(bots);
  const rank=(t:T)=>Number(botIds.has(t.id))*4 + Number(!!t.originPluginId || !!t.originKind || !!t.sourceThreadId)*2 + Number(!t.isPinned);
  const leads=new Map<string,Lead<T>>();
  for (const [projectId,candidates] of groups) {
    // Prefer established pinned parents. A replacement inherits the first
    // session's age, so a newer provider doesn't send the project elsewhere.
    candidates.sort((a,b)=>rank(a)-rank(b)||starts.get(a.id)!-starts.get(b.id)!||a.id.localeCompare(b.id));
    const automatic=candidates[0]!;
    const selected=picks.get(projectId)??null;
    const id=selected && resolve(projectId,selected);
    const choice=candidates.find(t=>t.id===id);
    leads.set(projectId,{thread:choice??automatic,automatic,candidates,saved:selected,unavailable:!!selected&&!choice});
  }
  return leads;
}
