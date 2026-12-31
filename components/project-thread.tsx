import { ProjectScreen } from "./project-screen";
import { scrollEdges } from "@/lib/scroll-edges";
import { DuoChrome } from "./duo-chrome";
import { ProjectRail } from "./project-rail";
import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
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
import { VisitHeader } from "./visit-summary";
import { ProjectPage, primaryTabs, type ProjectSection } from "./project-home";
import { useIsCompactViewport } from "./ui/hooks/use-compact-viewport";
import { projectOrchestratorLabel } from "./project-lead";
import { useMediaQuery } from "./ui/hooks/use-media-query";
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
  // BB keeps an inactive tab mounted. Keep only unfinished forms and the
  // metadata needed to invalidate them if the chat changes project.
  const [draft,retain]=useState<{threadId:string;projectId:string}|null>(null);
  const retained=draft?.threadId===threadId;
  const {status,threads}=experimental_useSidebarThreads({...active,experimental_enabled:visible || retained});
  const row=threads.find(t=>t.id===threadId && !t.isHidden && !t.isArchived && t.archivedAt==null);
  if (!visible && !(retained && row?.projectId===draft.projectId)) return null;
  if (status==="loading") return <p className="p-4" role="status">Opening project…</p>;
  if (status!=="ready" || !row) return <p className="p-4" role="alert">This chat’s project is unavailable.</p>;
  return <ProjectSide key={JSON.stringify([threadId,row.projectId])} projectId={row.projectId} threadId={threadId}
    visible={visible} retain={retain}/>;
}

function ProjectSide({threadId,projectId,visible,retain}:{
  threadId:string;projectId:string;visible:boolean;retain:(draft:{threadId:string;projectId:string}|null)=>void;
}) {
  const [tab,select]=useState<ProjectSection>("overview");
  const panel=experimental_useAppPanel();
  useLayoutEffect(()=>{
    if (!visible) return;
    function visit(){
      if(request?.threadId!==threadId || request.projectId!==projectId)return;
      if(request.until>Date.now())select(request.section);
      request=undefined;
    }
    visit();
    views.add(visit);
    return ()=>{views.delete(visit);};
  },[threadId,projectId,visible]);
  return <ProjectPage projectId={projectId} tab={tab} side={{threadId,select,close:()=>panel.close(),paused:!visible,retain}}/>;
}

// Preserve BB's native thread identity, draft, history, permission picker and
// header. This row only needs metadata until the user opens the project.
export function ProjectRibbon(props:ExperimentalThreadHeaderRowProps) {
  const {values}=useSettings();
  const settings=parseSettings(values);

  return <><DuoChrome/><ParentProject key={JSON.stringify([props.projectId,props.threadId])} {...props} bots={settings.assistantThreadId}/></>;
}

function ParentProject({threadId,projectId,bots}:ExperimentalThreadHeaderRowProps & {bots:string}) {
  const nav=useBbNavigate();
  const panel=experimental_useAppPanel();
  const compact=useIsCompactViewport();
  const tablet=useMediaQuery("(pointer: coarse) and (max-width: 1100px)");
  const chatFirst=compact || tablet;
  const [screen,setScreen]=useState<{tab:ProjectSection|null;opener:HTMLElement|null}>();
  const select=useCallback((tab:ProjectSection|null)=>setScreen(prev=>({tab,opener:prev?.opener??null})),[]);
  const close=useCallback(()=>select(null),[select]);
  function show(tab:ProjectSection,focused:Element|null=document.activeElement) {
    setScreen({tab,opener:focused instanceof HTMLElement ? focused : null});
  }
  const {status,projects,threads}=experimental_useSidebarThreads(active);
  const project=projects.find(p=>p.id===projectId);
  const rows=useMemo(()=>threads.filter(t=>t.projectId===projectId && !t.isHidden && !t.isArchived && t.archivedAt==null),[threads,projectId]);
  const current=rows.find(t=>t.id===threadId);
  const eligible=status==="ready" && !!project && !!current && canLead(current);
  const {leads,error}=useProjectLeads(threads,bots,eligible,projects);
  // A phone drawer covers the conversation. On a small tablet the two
  // sidebars can leave just 250px for it. Only act on a project click,
  // never on a fold, resize, ordinary chat link or panel restore.
  useProjectOpen(threadId,projectId,eligible,()=>chatFirst ? panel.close() : open("overview"));
  if (status!=="ready" || !current) return null;
  if (!eligible || !project) return <VisitHeader root={current} threads={rows}/>;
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
  const full=()=>nav.toPluginPanel("project",{subPath:projectId,experimental_search:new URLSearchParams({from:threadId}).toString()});
  const orchestrator=lead && lead.id!==threadId ? {
    label:projectOrchestratorLabel(lead.displayTitle),
    open:()=>{beforeOpen(lead);nav.toThread(lead.id);},
  }:undefined;
  const overlay=screen && <ProjectScreen projectId={projectId} threadId={threadId} name={name}
    tab={screen.tab} select={select} close={close} opener={screen.opener}/>;
  const ribbon=(visit:ReactNode)=>chatFirst ? <div className="sp-pr-ribbon">
    <div className="sp-pr-mobile-bar">
    <nav className="sp-pr-mobile" aria-label={name+" project views"}>
      {orchestrator && <button className="sp-pr-to-lead" type="button" title={orchestrator.label}
        aria-label={"Go to "+orchestrator.label} onClick={orchestrator.open}>
        <Icon name="ChevronLeft"/><span>Orchestrator</span>
      </button>}
      <button type="button" className="sp-pr-full" title={"Open full "+name+" project"}
        aria-label={"Open full "+name+" project"} onClick={e=>show("overview",e.currentTarget)}><Icon name="Folder"/><span>{name}</span></button>
      {!orchestrator && <span aria-current="page" className="sp-pr-current" title={lead?.id===threadId?projectOrchestratorLabel(lead.displayTitle):"Chat"}>Chat</span>}
      <div ref={scrollEdges} className="sp-project-strip">
      {primaryTabs.map(([id,label])=><button type="button" key={id} onClick={e=>show(id,e.currentTarget)}>
        {label}{id==="overview" && waiting>0 && <i aria-label={waiting+" needs you"}/>}
      </button>)}
      </div>
    </nav>
    {visit}
    <div className="sp-family-slot" data-sp-family-slot={threadId}/>
    <ProjectRail go={show} orchestrator={orchestrator} waiting={waiting}/>
    </div>
  </div> : <div className="sp-pr-ribbon">
    <div role="group" aria-label="Project context">
      <button type="button" className="sp-pr-breadcrumb" title={"Open full "+name+" project"}
        aria-label={"Open full "+name+" project"} onClick={full}>
        <Icon name="Folder"/><span>{name}</span><Icon name="ChevronRight"/>
      </button>
      {lead?.id===threadId ? <span className="sp-pr-role" title={projectOrchestratorLabel(lead.displayTitle)}>Orchestrator</span> :
        orchestrator && <button className="sp-pr-to-lead" type="button" title={orchestrator.label}
          aria-label={"Go to "+orchestrator.label} onClick={orchestrator.open}>Orchestrator <Icon name="ArrowUpRight"/></button>}
      <div className="sp-pr-live" aria-hidden="true">
        {!!waiting && <span data-needs="">{waiting} needs you</span>}
        {!!working && <span>{working} working</span>}
      </div>
      {visit}
      <button type="button" className="sp-pr-tools" aria-label="Open project tools"
        title="Project threads, tasks, context, knowledge, skills, artifacts, storage and MCPs" onClick={()=>open()}>
        <Icon name="Layers"/><span>Project tools</span>
        {waiting>0 && <i aria-label={waiting+" needs you"}/>}
      </button>
    </div>
  </div>;
  return <>{overlay}<VisitHeader root={current} threads={rows}>{ribbon}</VisitHeader></>;
}
