import { useMemo, useState } from "react";
import { experimental_useSidebarThreads, useBbNavigate, useSettings, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { requestProjectOpen } from "@/hooks/use-project-open";
import { useProjectLeads } from "@/hooks/use-project-leads";
import { isDecision, reasonFor } from "@/lib/chat-activity";
import { providerLabel } from "@/lib/provider-sessions";
import { beforeOpen } from "@/lib/visits";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";
import { ProjectKnowledgeReview } from "./project-knowledge";
import { projectOrchestratorLabel } from "./project-lead";
import { ProjectSettings } from "./project-settings";

type Summary = { chats:number; working:number; waiting:number };
function threadCount(summary:Summary|undefined,lead:boolean) {
  const count=Math.max(0,(summary?.chats??0)-(lead?1:0));
  return count+(count===1?" thread":" threads");
}
function summarize(rows: Thread[]) {
  const result = new Map<string,Summary>();
  for(const row of rows) {
    const count = result.get(row.projectId) ?? {chats:0,working:0,waiting:0};
    count.chats++;
    const reason=reasonFor(row);
    if (isDecision(reason)) count.waiting++;
    else if(reason==="working" || reason==="queued") count.working++;
    result.set(row.projectId,count);
  }
  return result;
}
const filters = {all:"All", waiting:"Needs you", working:"Working"};
type Filter = keyof typeof filters;

/** Only sidebar metadata and the existing lead preference. No per-project scans. */
export function ProjectDirectory() {
  const {projects,threads,status}=experimental_useSidebarThreads({experimental_lifecycles:["active"]});
  const {values}=useSettings();
  const active=useMemo(()=>threads.filter(t=>!t.isHidden && !t.isArchived && t.archivedAt==null),[threads]);
  const {leads,error}=useProjectLeads(active,values?.assistantThreadId,status==="ready",projects);
  const counts=useMemo(()=>summarize(active),[active]);
  const [term,search]=useState("");
  const [filter,choose]=useState<Filter>("all");
  const [limit,more]=useState(36);
  const nav=useBbNavigate();
  const query=term.trim().toLocaleLowerCase();
  const all=projects.map(p=>{
    const lead=error?undefined:leads?.get(p.id)?.thread;
    const name=p.isPersonal?"Personal":p.name;
    const role=lead && (lead.displayTitle===name?"Project orchestrator":projectOrchestratorLabel(lead.displayTitle));
    return {id:p.id,name,lead,role,summary:counts.get(p.id)};
  });
  const rows=all.filter(p=>(filter==="all" || p.summary?.[filter]) &&
    (!query || [p.name,p.lead?.displayTitle].some(name=>name?.toLocaleLowerCase().includes(query))))
    .sort((a,b)=>Number(!!b.summary)-Number(!!a.summary)||a.name.localeCompare(b.name,undefined,{numeric:true}));
  function visit(id:string,lead?:Thread) {
    if (!lead) {nav.toPluginPanel("project",{subPath:id});return;}
    beforeOpen(lead);
    requestProjectOpen(lead.id,id);
    nav.toThread(lead.id);
  }
  return <section className="sp-project sp-directory" aria-label="Projects">
    <div className="sp-pr-head"><header>
      <span className="sp-pr-avatar"><Icon name="Folder"/></span>
      <div className="sp-pr-name"><h2>Projects</h2></div>
      <div className="sp-pr-actions"><ProjectSettings/></div>
    </header></div>
    <div className="sp-pr-scroll"><div className="sp-pr-inner">
      <div className="sp-dir-filter">
        <div role="group" aria-label="Filter projects">
          {(Object.keys(filters) as Filter[]).map(key=><button type="button" key={key} aria-pressed={key===filter}
            onClick={()=>{choose(key);more(36);}}>{filters[key]} <span>{key==="all"?all.length:all.filter(p=>p.summary?.[key]).length}</span></button>)}
        </div>
        <label><Icon name="Search"/><Input type="search" aria-label="Find a project" placeholder="Project or orchestrator"
          value={term} maxLength={160} onChange={e=>{search(e.target.value);more(36);}}/></label>
      </div>
      {status==="loading"?<p role="status">Loading projects…</p>:status!=="ready"?<p role="alert">Projects are unavailable.</p>:
        !rows.length ? <p>{query||filter!=="all"?"No matching projects.":"No projects to show."}</p> :
        <ul className="sp-dir-list">{rows.slice(0,limit).map(({name,id,lead,role,summary})=>
          <li key={id}>
            <button type="button" className="sp-dir-open" onClick={()=>visit(id,lead)}
              aria-label={lead?"Open "+name+" · "+role:"Open "+name+" overview"}>
              <span><Icon name="Folder"/><strong>{name}</strong><Icon name="ChevronRight"/></span>
              <small title={role}>{lead ? role+" · "+providerLabel(lead.providerId) : summary?"Project overview":"No chats yet"}</small>
            </button>
            <div>
              <button type="button" className="sp-pr-link" aria-label={"View "+name+" threads"}
                onClick={()=>nav.toPluginPanel("project",{subPath:id+"/chats"})}>{threadCount(summary,!!lead)}</button>
              {!!summary?.waiting && <span data-need="">{summary.waiting} need{summary.waiting===1?"s":""} you</span>}
              {!!summary?.working && <span>{summary.working} working</span>}
              {lead && <button className="sp-pr-link" type="button" aria-label={"Open "+name+" overview"}
                onClick={()=>visit(id)}>Overview <Icon name="ArrowUpRight"/></button>}
            </div>
          </li>)}</ul>}
      {rows.length>limit && <button type="button" className="sp-pr-link" onClick={()=>more(n=>n+36)}>More projects</button>}
      {status==="ready" && <ProjectKnowledgeReview/>}
    </div></div>
  </section>;
}
