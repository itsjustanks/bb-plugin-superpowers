import { useLayoutEffect, useMemo, useState } from "react";
import {
  experimental_useAppPanel, experimental_useSidebarThreads, experimental_useTabVisible, useBbNavigate, useSettings,
  type ExperimentalThreadHeaderRowProps, type ExperimentalThreadTabProps,
} from "@get-bb/plugin-sdk/app";
import { useProjectLeads } from "@/hooks/use-project-leads";
import { useProjectOpen } from "@/hooks/use-project-open";
import { isDecision, reasonFor } from "@/lib/chat-activity";
import { canLead } from "@/lib/project-leads";
import { parseSettings } from "@/lib/settings";
import { beforeOpen } from "@/lib/visits";
import { ProjectPage, ProjectJump, projectTabs, type ProjectSection } from "./project-home";
import { useIsCompactViewport } from "./ui/hooks/use-compact-viewport";
import { Icon } from "./ui/icon";

export const projectTab = {
  id:"project-tools", title:"Project", icon:"Folder", context:{kind:"thread"},
  availability:"action", layout:"flush", component:ThreadProject,
} as const;

const active = {experimental_lifecycles:["active"]} as const;

// BB identifies action tabs by their params. A one-shot navigation request
// keeps a single Project tab across sections, including a closed drawer.
let request:{threadId:string;projectId:string;section:ProjectSection;until:number}|undefined;
const views=new Set<()=>void>();

// Use the pane's own thread id. Never trust a persisted project id from a tab
// or use the route's selected chat to infer the scope of a second pane.
function ThreadProject({threadId}:ExperimentalThreadTabProps) {
  const visible=experimental_useTabVisible();
  const {status,threads}=experimental_useSidebarThreads({...active,experimental_enabled:visible});
  const row=threads.find(t=>t.id===threadId && !t.isHidden && !t.isArchived && t.archivedAt==null);
  if (!visible) return null;
  if (status==="loading") return <p className="p-4" role="status">Opening project…</p>;
  if (status!=="ready" || !row) return <p className="p-4" role="alert">This chat’s project is unavailable.</p>;
  return <ProjectSide key={JSON.stringify([threadId,row.projectId])} projectId={row.projectId} threadId={threadId}/>;
}

function ProjectSide({threadId,projectId}:{threadId:string;projectId:string}) {
  const [tab,select]=useState<ProjectSection>("overview");
  const panel=experimental_useAppPanel();
  useLayoutEffect(()=>{
    function visit(){
      if(request?.threadId!==threadId || request.projectId!==projectId)return;
      if(request.until>Date.now())select(request.section);
      request=undefined;
    }
    visit();
    views.add(visit);
    return ()=>{views.delete(visit);};
  },[threadId,projectId]);
  return <ProjectPage projectId={projectId} tab={tab} side={{threadId,select,close:()=>panel.close()}}/>;
}

// Preserve BB's native thread identity, draft, history, permission picker and
// header. This row only needs metadata until the user opens the project.
export function ProjectRibbon(props:ExperimentalThreadHeaderRowProps) {
  const {values}=useSettings();
  const settings=parseSettings(values);

  return <ParentProject key={props.threadId} {...props} bots={settings.assistantThreadId}/>;
}

function ParentProject({threadId,projectId,bots}:ExperimentalThreadHeaderRowProps & {bots:string}) {
  const nav=useBbNavigate();
  const panel=experimental_useAppPanel();
  const compact=useIsCompactViewport();
  const {status,projects,threads}=experimental_useSidebarThreads(active);
  const project=projects.find(p=>p.id===projectId);
  const rows=useMemo(()=>threads.filter(t=>t.projectId===projectId && !t.isHidden && !t.isArchived && t.archivedAt==null),[threads,projectId]);
  const current=rows.find(t=>t.id===threadId);
  const eligible=status==="ready" && !!project && !!current && canLead(current);
  const {leads,error}=useProjectLeads(threads,bots,eligible,projects);
  // A drawer would cover the chat on a phone. Land on the conversation
  // with a visible tab strip, even if BB restored an unrelated file.
  useProjectOpen(threadId,projectId,eligible,()=>compact ? panel.close() : open("overview"));
  if (!eligible || !project) return null;
  const lead=error?undefined:leads?.get(projectId)?.thread;
  const name=project.isPersonal?"Personal":project.name;
  const waiting=rows.filter(t=>isDecision(reasonFor(t))).length;
  const working=rows.filter(t=>["queued","working"].includes(reasonFor(t)??"")).length;
  function open(section?:ProjectSection) {
    request=section?{threadId,projectId,section,until:Date.now()+5000}:undefined;
    if (panel.openTab({tab:projectTab})) {
      if(section)views.forEach(visit=>visit());
    } else {
      request=undefined;
      nav.toPluginPanel("project",{subPath:section && section!=="overview"?projectId+"/"+section:projectId});
    }
  }
  const full=()=>nav.toPluginPanel("project",{subPath:projectId});
  const toLead=lead && lead.id!==threadId && <button className="sp-pr-to-lead" type="button" title={lead.displayTitle}
    aria-label={"Go to main chat · "+lead.displayTitle}
    onClick={()=>{beforeOpen(lead);nav.toThread(lead.id);}}>Main chat <Icon name="ArrowUpRight"/></button>;
  if(compact)return <div className="sp-pr-ribbon">
    <div className="sp-pr-mobile-bar">
    <nav className="sp-pr-mobile" aria-label={name+" project views"}>
      <button type="button" className="sp-pr-full" title={"Open full "+name+" project"}
        aria-label={"Open full "+name+" project"} onClick={full}><Icon name="Folder"/></button>
      <span aria-current="page" className="sp-pr-current" title={lead?.id===threadId?"Main chat":"Chat"}>Chat</span>
      <div className="sp-project-strip">
      {projectTabs.map(([id,label])=><button type="button" key={id} onClick={()=>open(id)}>
        {label}{id==="overview" && waiting>0 && <i aria-label={waiting+" needs you"}/>}
      </button>)}
      {toLead}
      </div>
    </nav>
    <ProjectJump go={open}/>
    </div>
  </div>;
  return <div className="sp-pr-ribbon">
    <div role="group" aria-label="Project context">
      <button type="button" className="sp-pr-breadcrumb" title={"Open full "+name+" project"}
        aria-label={"Open full "+name+" project"} onClick={full}>
        <Icon name="Folder"/><span>{name}</span><Icon name="ChevronRight"/>
      </button>
      {lead?.id===threadId ? <span className="sp-pr-role">Main chat</span> : toLead}
      <div className="sp-pr-live" aria-hidden="true">
        {!!waiting && <span data-needs="">{waiting} needs you</span>}
        {!!working && <span>{working} working</span>}
      </div>
      <button type="button" className="sp-pr-tools" aria-label="Open project tools"
        title="Project chats, tasks, context, artifacts, storage and MCPs" onClick={()=>open()}>
        <Icon name="Layers"/><span>Project tools</span>
        {waiting>0 && <i aria-label={waiting+" needs you"}/>}
      </button>
    </div>
  </div>;
}
