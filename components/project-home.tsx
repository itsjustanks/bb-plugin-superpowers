import { scrollEdges } from "@/lib/scroll-edges";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  experimental_useSidebarThreads, useBbNavigate, useSettings, type PluginNavPanelProps,
  type PluginSidebarProject as Project, type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";
import { attentionTime, isDecision, reasonFor, type Reason } from "@/lib/chat-activity";
import { swatch } from "@/lib/colors";
import { buildChats } from "@/lib/model";
import { projectKey } from "@/lib/project-home";
import { canLead } from "@/lib/project-leads";
import { earlier, projectSessions, providerLabel } from "@/lib/provider-sessions";
import { parseSettings } from "@/lib/settings";
import { useNow } from "@/hooks/use-now";
import { ChatProvider } from "./chat-context";
import { ChatIconsProvider } from "./chat-icons";
import { projectBranches, ProjectThreadRow } from "./project-thread-list";
import { channelIds, ProjectColorsProvider, useChannelColor } from "./project-colors";
import { ProjectLibrary } from "./artefacts";
import { beforeOpen } from "@/lib/visits";
import { LeadPicker, projectOrchestratorLabel } from "./project-lead";
import { ProjectCheckIn } from "./project-check-in";
import { useProjectLeads } from "@/hooks/use-project-leads";
import { ProjectKnowledge } from "./project-knowledge";
import { openProjectDraft, FiledChats, moveChat, bringChat } from "./project-actions";
import { ProjectConnections } from "./project-connections";
import { MainContext, reviewHandoff } from "./project-handoff";
import { ProjectContext } from "./project-context";
import { ProjectSettings } from "./project-settings";
import { ProjectDirectory } from "./project-directory";
import { ProjectSubthread } from "./project-subthread";
import { ProjectMemory } from "./project-memory";
import { ProjectBlockers } from "./project-activity";
import { projectActivity, blockerReason } from "@/lib/project-activity";
import { ProjectStatus } from "./project-status";
import { ProjectProgress } from "./project-progress";
import { ProjectDelegations } from "./project-delegations";
import { ProjectSwarm } from "./agent-swarm";
import { useIsCompactViewport } from "./ui/hooks/use-compact-viewport";
import { ProjectChecklist, ProjectTasks } from "./project-tasks";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";

export const primaryTabs = [
  ["overview","Overview"],["chats","Threads"],["tasks","Tasks"],["context","Context"],["artifacts","Artifacts"],
] as const;
const resources = [
  ["knowledge","Knowledge"],["memory","Memory"],["skills","Skills"],["files","Files"],["connections","MCPs"],
] as const;
export const projectTabs = [...primaryTabs,...resources] as const;
export type ProjectSection = typeof projectTabs[number][0] | "storage";
type Tab=ProjectSection;
type Side={
  threadId:string;select:(tab:Tab)=>void;close:()=>void;paused?:boolean;fullscreen?:boolean;
  retain?:(draft:{threadId:string;projectId:string}|null)=>void;
};
const filters = [
  ["all","All"],["needs","Needs you"],["working","Working"],["pinned","Pinned"],
] as const;
type Filter = typeof filters[number][0];
const status:Record<Reason,string> = { reply:"Needs you", failed:"Error", working:"Working", queued:"Queued", unread:"Unread" };

function route(subPath:string) {
  const parts=subPath.split("/");
  if(parts.length>2)return;
  try {
    const projectId=projectKey.parse(decodeURIComponent(parts[0]??""));
    const tab:Tab|undefined=parts[1]==="storage"?"storage":projectTabs.find(([key])=>key===(parts[1]??"overview"))?.[0];
    if (tab) return {projectId,tab};
  } catch { /* Unrecognised, stale or malformed deep link. */ }
}

// Native select brings the complete list above the keyboard on compact
// devices. The horizontal strip stays available for direct taps and swipes.
export function ProjectJump({selected,go,orchestrator}:{
  selected?:ProjectSection;go:(tab:ProjectSection)=>void;orchestrator?:{label:string;open:()=>void};
}) {
  const label=projectTabs.find(([key])=>key===selected)?.[1];
  const resource=resources.some(([key])=>key===selected);
  return <label className="sp-pr-jump" data-resource={resource||undefined}>
    {label && <span aria-hidden="true">{label}</span>}
    {!resource && <b aria-hidden="true">More</b>}<Icon name="ChevronDown"/>
    <select aria-label="Jump to project view" value={selected??""} onChange={e=>{
      if(e.target.value==="orchestrator"){orchestrator?.open();return;}
      const found=projectTabs.find(([key])=>key===e.target.value);
      if(found)go(found[0]);
    }}>
      {!selected && <option value="" disabled>Project views</option>}
      <optgroup label="Project">{primaryTabs.map(([key,label])=><option value={key} key={key}>{label}</option>)}</optgroup>
      <optgroup label="Resources">{resources.map(([key,label])=><option value={key} key={key}>{label}</option>)}</optgroup>
      {orchestrator && <option value="orchestrator">{orchestrator.label}</option>}
    </select>
  </label>;
}

export function ProjectHome({subPath,experimental_search}:PluginNavPanelProps) {
  if (!subPath) return <ProjectDirectory/>;
  const target=route(subPath);
  const from=new URLSearchParams(experimental_search).get("from");
  return target ? <ProjectPage key={JSON.stringify([target.projectId,from])} {...target} from={from}/> :
    <p role="alert" className="p-4">Open a project from the chat sidebar.</p>;
}

export function ProjectPage({projectId,tab:requested,side,from}:{projectId:string;tab:Tab;side?:Side;from?:string|null}) {
  const {projects,threads,status}=experimental_useSidebarThreads({
    experimental_lifecycles:["active"],
  });
  const tab=side?.paused?null:requested;
  const accent=useChannelColor(projectId,threads);
  const compact=useIsCompactViewport();
  const current=useRef<HTMLButtonElement>(null);
  // Keep unfinished edits in this pane only. Ordinary tab visits should not
  // leave background inventories, checklists or connection queries running.
  const [editingGuide,keepGuide]=useState(false);
  const [checkout,selectCheckout]=useState<string>();
  const guides=tab==="context" || tab==="skills" || tab==="files" ? tab : null;
  const selected=requested==="storage"?"chats":requested;
  const [writingTask,keepTask]=useState(false);
  const [posting,keepUpdate]=useState(false);
  const [writingKnowledge,keepKnowledge]=useState(false);
  const [writingMemory,keepMemory]=useState(false);
  const [draftParent,draft]=useState<string>();
  const trigger=useRef<HTMLButtonElement>(null);
  const newTask=useRef(false);
  const hasDraft=!!(editingGuide || writingKnowledge || writingMemory || writingTask || posting || draftParent);
  const retain=side?.retain,threadId=side?.threadId;
  useLayoutEffect(()=>{
    if(retain && threadId)retain(hasDraft?{projectId,threadId}:null);
  },[retain,threadId,projectId,hasDraft]);
  useLayoutEffect(()=>{
    if (tab==="tasks") newTask.current=false;
    const el=current.current;
    const strip=el?.parentElement;
    if (!el || !strip) return;
    function reveal() {
      if (!strip || !el || !strip.clientWidth) return;
      // Scroll only this strip, never the parent pane or the open chat.
      const viewport=strip.getBoundingClientRect(), item=el.getBoundingClientRect();
      if(item.left<viewport.left-.5)strip.scrollLeft+=item.left-viewport.left;
      else if(item.right>viewport.right+.5)strip.scrollLeft+=item.right-viewport.right;
    }
    reveal();
    if (typeof ResizeObserver==="undefined") return;
    const observer=new ResizeObserver(reveal);
    observer.observe(strip);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[tab,status,compact]);
  const project=projects.find(item=>item.id===projectId);
  const active=useMemo(()=>threads.filter(t=>t.projectId===projectId && !t.isHidden && !t.isArchived &&
      t.archivedAt==null).sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id)),[threads,projectId]);
  const {blockers,lastChild}=useMemo(()=>projectActivity(projectId,active),[projectId,active]);
  const nav=useBbNavigate();
  const settings=parseSettings(useSettings().values);
  const directory=useProjectLeads(threads,settings.assistantThreadId,!!project && status==="ready",projects);
  const lead=directory.error?undefined:directory.leads?.get(projectId)?.thread;
  const parent=side?active.find(t=>t.id===side.threadId):lead;
  const creating=active.find(row=>row.id===draftParent && canLead(row));
  if (status==="loading") return <p role="status" className="p-4">Opening project…</p>;
  if (!project || status!=="ready") return <p role="alert" className="p-4">This project is unavailable. Reopen it from the sidebar.</p>;
  const name=project.isPersonal?"Personal":project.name;
  // Only offer a return route to a live chat in this project. The URL
  // cannot redirect a draft, grant access or select an orchestration role.
  const origin=active.find(t=>t.id===(side?.threadId??from) && canLead(t));
  const backTo=origin??(compact && !from?lead:undefined);
  const expand=(view:Tab)=>nav.toPluginPanel("project",{
    subPath:projectId+(view==="overview"?"":"/"+view),
    ...(origin && {experimental_search:new URLSearchParams({from:origin.id}).toString()}),
  });
  const go=side?.select??expand;
  function newChat() {
    side?.close();
    openProjectDraft(nav,projectId);
  }
  function endDraft() {
    draft(undefined);
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  const createTask=()=>{newTask.current=true;go("tasks");};
  return <section className="sp-project" hidden={side?.paused} data-section={requested} data-side={!!side||undefined} aria-label={name+" project"}
    style={{"--pr-accent":swatch(accent)} as CSSProperties}>
    <div className="sp-pr-head">
      <header>
        <button type="button" className="sp-pr-avatar" aria-label="All projects" title="All projects"
          onClick={()=>nav.toPluginPanel("project")}><Icon name="Folder"/></button>
        <div className="sp-pr-name"><span>Project</span><h2 title={name}>{name}</h2></div>
        <div className="sp-pr-actions">
          {side && !side.fullscreen && <button type="button" className="sp-pr-gear sp-pr-expand" title="Open full project" aria-label="Open full project"
            onClick={()=>expand(requested)}><Icon name="ArrowUpRight"/></button>}
          <ProjectSettings href={project.settingsHref} name={name}/>
          {(active.length>0 || tab!=="overview") && <button type="button" className="sp-pr-primary" aria-label="New thread"
            title="Open a separate thread in this project" onClick={newChat}><Icon name="Plus"/><span>New thread</span></button>}
        </div>
      </header>
      <div className="sp-pr-tabbar">
        {(side?side.fullscreen || compact:!!backTo) && <button type="button" className="sp-pr-back-chat" aria-label="Chat"
          title={backTo?"Return to "+backTo.displayTitle:"Return to chat"} onClick={()=>{
          if(side)side.close();
          else if(backTo){beforeOpen(backTo);nav.toThread(backTo.id);}
        }}><Icon name="ChevronLeft"/><span>Chat</span></button>}
        <nav ref={scrollEdges} className="sp-project-strip" aria-label="Project views">
          {primaryTabs.map(([key,label])=><button type="button" key={key} aria-current={selected===key?"page":undefined}
            ref={selected===key?current:undefined}
            onClick={()=>{if(key!==requested)go(key);}}>{label}</button>)}
        </nav>
        <ProjectJump selected={selected} go={go} orchestrator={!hasDraft && lead && lead.id!==origin?.id ? {
          label:projectOrchestratorLabel(lead.displayTitle),
          open:()=>{side?.close();beforeOpen(lead);nav.toThread(lead.id);},
        }:undefined}/>
      </div>
    </div>
    {(tab==="knowledge" || writingKnowledge) && <div ref={scrollEdges} className="sp-pr-scroll" hidden={tab!=="knowledge"}>
      <div className="sp-pr-inner sp-pr-library">
        <ProjectKnowledge projectId={projectId} current={parent} inChat={!!side} onWriting={keepKnowledge}/>
      </div>
    </div>}
    {(tab==="memory" || writingMemory) && <div ref={scrollEdges} className="sp-pr-scroll" hidden={tab!=="memory"}>
      <div className="sp-pr-inner"><ProjectMemory key={projectId} projectId={projectId} onWriting={keepMemory}/></div>
    </div>}
    {(guides || editingGuide) && <div ref={scrollEdges} className="sp-pr-scroll" hidden={!guides}>
      <div className="sp-pr-inner">
        <ProjectContext project={project} threads={active} current={origin??parent} onReading={keepGuide}
          tab={guides} onNavigate={go} selected={checkout} select={selectCheckout} inChat={!!side}/>
      </div>
    </div>}
    {(tab==="tasks" || writingTask) && <div ref={scrollEdges} className="sp-pr-scroll" hidden={tab!=="tasks"}>
      <div className="sp-pr-inner">
        <div className="sp-pr-panels sp-pr-task-columns">
          <div className="sp-pr-task-main">
            <ProjectTasks projectId={projectId} onWriting={keepTask} startNew={newTask.current} active={tab==="tasks"}
              workspace={{name,parents:active.filter(canLead),initial:parent?.id}}/>
            {tab==="tasks" && !writingTask && side && parent && canLead(parent) &&
              <ProjectSwarm key={parent.id} projectId={projectId} threadId={parent.id} close={side.close}/>}
            {tab==="tasks" && !writingTask && <ProjectDelegations projectId={projectId} threads={active}
              parent={parent} close={side?.close}/>}
          </div>
          {tab==="tasks" && <ProjectChecklist threads={active} initial={side?.threadId}/>}
        </div>
      </div>
    </div>}
    {tab==="storage" && <div className="sp-pr-return">
      <button type="button" className="sp-pr-link" onClick={()=>go("chats")}><Icon name="ChevronLeft"/>Back to threads</button>
    </div>}
    {draftParent && <div ref={scrollEdges} className="sp-pr-scroll" hidden={tab!=="overview"}>
      <div className="sp-pr-inner sp-pr-compose">
        {creating ? <ProjectSubthread projectId={projectId} active={tab==="overview"} parent={creating} close={endDraft} opened={id=>{
          draft(undefined);
          side?.close();
          nav.toThread(id);
        }}/> : <div role="alert">The parent chat is no longer available.
          <button type="button" className="sp-pr-link" onClick={endDraft}>Back to overview</button></div>}
      </div>
    </div>}
    {((tab==="overview" && !draftParent) || posting) && <div ref={scrollEdges} className="sp-pr-scroll" hidden={tab!=="overview" || !!draftParent}>
      <div className="sp-pr-inner">
        {!!blockers.length && <ProjectBlockers key={projectId} rows={blockers} close={side?.close}/>}
        <ProjectStatus projectId={projectId} lastChild={lastChild} close={side?.close} threads={active} active={tab==="overview" && !draftParent && !side?.paused} onWriting={keepUpdate}/>
        {tab==="overview" && !draftParent && <Overview project={project} threads={active} go={go} side={side}
          directory={directory} createTask={createTask} newChat={newChat} branch={id=>draft(id)} trigger={trigger}/>}
      </div>
    </div>}
    {tab==="artifacts" || tab==="storage" ? <ProjectLibrary projectId={projectId} section={tab}/> :
      (tab==="connections" || tab==="chats") &&
      <div ref={scrollEdges} className="sp-pr-scroll" key={tab}>
        <div className="sp-pr-inner">
          {tab==="connections" ? <ProjectConnections name={name} projectId={projectId} personal={project.isPersonal} threads={active}/> :
            <ProjectChats key={projectId} all={threads} projects={projects} project={project} threads={active} go={go} side={side} settings={settings} directory={directory}/>}
        </div>
      </div>}
  </section>;
}

type PageScope = {
  project:Project; threads:Thread[]; go:(view:Tab)=>void; side?:Side; directory:ReturnType<typeof useProjectLeads>;
};
function OrchestratorStatus({directory,project}:Pick<PageScope,"directory"|"project">) {
  if (directory.error) return <p role="alert">Couldn’t load the project orchestrator. <button type="button"
    className="sp-pr-link" onClick={()=>void directory.refetch()}>Try again</button></p>;
  if (!directory.leads?.get(project.id)?.unavailable) return null;
  return <p role="status">Your saved project orchestrator is unavailable. Showing the automatic choice.{" "}
    <button className="sp-pr-link" type="button" onClick={()=>void directory.choose(project.id,null)}>Keep automatic</button></p>;
}

function ProjectChats({project,threads,go,side,settings,directory,all,projects}:PageScope & {
  all:readonly Thread[]; projects:readonly Project[];
  settings:ReturnType<typeof parseSettings>;
}) {
  const [selected,select]=useState<Filter>("all");
  const [term,search]=useState("");
  const [limit,more]=useState(36);
  const [archive,browseArchive]=useState(false);
  const [choosing,pick]=useState(false);
  const action=useRef<HTMLButtonElement>(null);
  const history=experimental_useSidebarThreads({experimental_lifecycles:["archived"],experimental_enabled:archive});
  const older=archive ? history.experimental_archived : null;
  const past=useMemo(()=>archive && history.status==="ready" ? history.threads
    .filter(t=>t.projectId===project.id && t.isArchived && t.archivedAt!=null && !t.isHidden)
    .sort((a,b)=>(b.archivedAt??0)-(a.archivedAt??0)) : [],[archive,history.status,history.threads,project.id]);
  const loading=archive && (history.status==="loading" || older?.status==="loading");
  const unavailable=archive && (history.status==="error" || older?.status==="error");
  const fold=settings.groupProviderSwitches && settings.foldChildren;
  const lead=directory.error?undefined:directory.leads?.get(project.id);
  const palette=useMemo(()=>{
    const ids=channelIds(project.id,all);
    return projects.filter(p=>ids.has(p.id));
  },[project.id,all,projects]);
  const now=useNow(30_000);
  const [collapsed,collapse]=useState(()=>new Set<string>());
  const [peek,preview]=useState<{id:string;at:number}|null>(null);
  const nav=useBbNavigate();
  function openChat(row:Thread) {
    side?.close();
    if (row.id===side?.threadId) return;
    beforeOpen(row);
    nav.toThread(row.id);
  }
  const tree=useMemo(()=>{
    // Only a Replace folds the previous chat into its successor here. A
    // mention or a group-only handoff preserves both parent choices.
    const grouped=fold && directory.replacements ? projectSessions(threads,directory.replacements) : threads;
    const all=buildChats(grouped,[project]);
    const idx=all.findIndex(row=>row.thread.id===lead?.thread.id);
    if (idx>0) all.unshift(...all.splice(idx,1));
    return all;
  },[threads,project,lead?.thread.id,fold,directory.replacements]);
  const byId=useMemo(()=>new Map(threads.map(t=>[t.id,t])),[threads]);
  const state=useMemo(()=>new Map(threads.map(t=>[t.id,reasonFor(t)])),[threads]);
  const matches=(thread:Thread,id:Filter)=>{
    const value=state.get(thread.id)??null;
    return id==="needs"?isDecision(value):id==="working"?value==="working"||value==="queued":
      id==="pinned"?thread.isPinned:true;
  };
  const query=term.trim().toLocaleLowerCase();
  const grouped=!archive && !query && selected==="all";
  const branches=useMemo(()=>projectBranches(tree,collapsed),[tree,collapsed]);
  const rows=grouped ? branches : (archive?past:threads)
    .filter(t=>(archive || matches(t,selected))&&t.displayTitle.toLocaleLowerCase().includes(query))
    .map(thread=>({thread,depth:0,count:0}));
  const page=rows.slice(0,limit);
  // Folding another branch should leave the reader in place. If the selected
  // row disappears or changes, expanding it later must not fetch a new reply.
  const visiblePreview=peek && !loading && !unavailable && page.some(({thread})=>
    thread.id===peek.id && attentionTime(thread)===peek.at);
  useLayoutEffect(()=>{if(peek && !visiblePreview)preview(null);},[peek,visiblePreview]);
  const choices=filters.map(([id,label])=>({id,label,count:threads.filter(t=>matches(t,id)).length}));
  const filter=choices.find(option=>option.id===selected)!;
  return <>
    <section className="sp-pr-block sp-pr-chats" aria-label="Project threads">
      <div className="sp-thread-tools">
        <label className="sp-thread-search"><Icon name="Search"/><Input type="search"
          placeholder="Search" aria-label="Find a project thread"
          value={term} onChange={e=>{preview(null);search(e.target.value);more(36);}}/></label>
        {archive ? <span>Archived</span> : <label className="sp-thread-filter">
          <span aria-hidden="true">{filter.label}</span><b aria-hidden="true">{filter.count}</b><Icon name="ChevronDown"/>
          <select aria-label="Filter project threads" value={selected} onChange={e=>{
            const next=choices.find(c=>c.id===e.currentTarget.value);
            if(next){preview(null);select(next.id);more(36);}
          }}>
            {choices.map(({id,label,count})=><option key={id} value={id}>{label} · {count}</option>)}
          </select>
        </label>}
        <button type="button" aria-label={archive?"Back to active threads":"Show archived threads"}
          title={archive?"Back to active threads":"Show archived threads"} aria-pressed={archive}
          onClick={()=>{preview(null);pick(false);browseArchive(!archive);search("");more(36);}}>
          <Icon name={archive?"ChevronLeft":"Archive"}/>
        </button>
      </div>
      {!archive && !choosing && selected==="all" && <FiledChats project={project} threads={all} projects={projects}
        placements={directory.placed} query={query} open={openChat}/>}
      {choosing && <div className="sp-ho-pick" role="status">
        <span>Choose a thread to hand off</span>
        <button className="sp-pr-link" type="button" autoFocus onClick={()=>{
          pick(false);requestAnimationFrame(()=>action.current?.focus());
        }}>Cancel</button>
      </div>}
      {grouped && <OrchestratorStatus directory={directory} project={project}/>}
      {loading ? <p role="status">Loading archived threads…</p> :
        unavailable ? <p role="alert">The archive is unavailable.</p> :
        !rows.length && <p>{archive && older?.hasNextPage ? "No matching threads on these archive pages." :
        query?"No matching threads.":archive?"No archived threads in this project.":selected==="needs"?"No decisions or errors waiting.":
        selected==="working"?"No threads running or queued.":selected==="pinned"?"No threads pinned in this project.":"Start a new thread in this project."}</p>}
      <ChatProvider>
        <ProjectColorsProvider projects={palette} threads={threads}>
          <ChatIconsProvider>
            <ul className="sp-thread-list">{page.map(row=>{
              const t=row.thread;
              const parent=grouped || archive?undefined:byId.get(t.parentThreadId??t.lifecycleOwnerThreadId??"");
              const isLead=!archive && lead?.thread.id===t.id;
              const at=attentionTime(t);
              return <ProjectThreadRow {...row} key={t.id} project={project} parent={parent} lead={isLead}
                now={now} current={side?.threadId===t.id} choosing={choosing}
                expanded={!collapsed.has(t.id)} toggle={()=>{
                  const next=new Set(collapsed);
                  if(!next.delete(t.id))next.add(t.id);
                  collapse(next);
                }}
                preview={!!visiblePreview && peek?.id===t.id}
                showPreview={open=>preview(open?{id:t.id,at}:null)}
                open={trigger=>{
                  if(choosing){pick(false);reviewHandoff(t,trigger);}
                  else openChat(t);
                }}>
                {canLead(t) && !earlier(t) && <button type="button" aria-label={"Move in sidebar · "+t.displayTitle}
                  onClick={e=>moveChat(t,e.currentTarget)}><Icon name="Folder"/>Move in sidebar</button>}
                {isLead && lead && <LeadPicker label="Change orchestrator" lead={lead} choose={id=>void directory.choose(project.id,id)}/>}
              </ProjectThreadRow>;
            })}</ul>
          </ChatIconsProvider>
        </ProjectColorsProvider>
      </ChatProvider>
      {rows.length>limit && <button type="button" className="sp-pr-link" onClick={()=>more(n=>n+36)}>
        Show more threads · {rows.length-limit} left</button>}
      {!loading && !unavailable && rows.length<=limit && older?.hasNextPage &&
        <button type="button" className="sp-pr-link" disabled={older.isFetchingNextPage}
          onClick={()=>void older.fetchNextPage().catch(()=>{})}>
          {older.isFetchingNextPage?"Loading…":older.isFetchNextPageError?"Retry older threads":"Load older archived threads"}
        </button>}
    </section>
    <div className="sp-pr-title sp-pr-chat-actions">
      {!archive && !choosing && <button type="button" className="sp-pr-link"
        onClick={e=>bringChat(project.id,e.currentTarget)}><Icon name="Folder"/>Bring a thread</button>}
      {!archive && !!rows.length && !choosing && <button className="sp-pr-link" ref={action}
        type="button" onClick={()=>{preview(null);pick(true);}}><Icon name="ArrowUpRight"/>Continue thread</button>}
      <button className="sp-pr-link" type="button" onClick={()=>go("storage")}><Icon name="FolderOpen"/>Storage by chat <Icon name="ChevronRight"/></button>
    </div>
  </>;
}

// The overview answers where to continue and where help is needed. The
// complete inventory, filters and archive belong in Threads.
function Overview({project,threads,go,side,directory,createTask,newChat,branch,trigger}:PageScope & {
  createTask:()=>void;newChat:()=>void;branch:(parentId:string)=>void;
  trigger:React.RefObject<HTMLButtonElement|null>;
}) {
  const nav=useBbNavigate();
  const lead=directory.error?undefined:directory.leads?.get(project.id);
  const main=lead?.thread;
  const current=side && threads.find(t=>t.id===side.threadId);
  const parent=side?current:main;
  const here=current && current.id===main?.id;
  const open=(row:Thread)=>{
    side?.close();
    if (row.id===current?.id) return;
    beforeOpen(row);
    nav.toThread(row.id);
  };
  const hasBlockers=threads.some(blockerReason);
  const activity=threads.flatMap(thread=>{
    if(blockerReason(thread)) return [];
    const reason=reasonFor(thread);
    return reason && !(reason==="unread" && thread.id===current?.id) ? [{thread,reason}] : [];
  });
  const rank=(reason:Reason)=>isDecision(reason)?0:reason==="unread"?2:1;
  activity.sort((a,b)=>rank(a.reason)-rank(b.reason));
  if (!threads.length) return <div className="sp-pr-empty">
    <header>
      <h3>Start work in {project.isPersonal?"Personal":project.name}</h3>
      <p>Open a chat when you’re ready. You can plan tasks and save context first.</p>
      <div className="sp-pr-actions">
        <button className="sp-pr-primary" type="button" onClick={newChat}>
          <Icon name="MessageSquare"/>Start a chat
        </button>
        <button type="button" onClick={createTask}><Icon name="Plus"/>New task</button>
      </div>
    </header>
    <div className="sp-pr-panels">
      <ProjectTasks projectId={project.id} more={()=>go("tasks")}/>
      <section className="sp-pr-block">
        <h3>Project setup</h3>
        <div className="sp-pr-shortcuts">
          <button type="button" onClick={()=>go("context")}><Icon name="FileText"/>Add context<Icon name="ChevronRight"/></button>
          <button type="button" onClick={()=>go("knowledge")}><Icon name="FolderOpen"/>Knowledge files<Icon name="ChevronRight"/></button>
          <button type="button" onClick={()=>go("memory")}><Icon name="BookOpen"/>Set working agreements<Icon name="ChevronRight"/></button>
          <button type="button" onClick={()=>go("chats")}><Icon name="Archive"/>Threads and archive<Icon name="ChevronRight"/></button>
        </div>
      </section>
    </div>
  </div>;
  return <div className="sp-pr-panels sp-pr-overview">
    <section className="sp-pr-today" aria-label="Project overview">
      <OrchestratorStatus directory={directory} project={project}/>
      {lead && main && <div className="sp-pr-home-chat">
        <div className="sp-pr-orchestrator">
          <h3><button type="button" className="sp-pr-resume" title={projectOrchestratorLabel(main.displayTitle)}
            aria-label={(here?"Return to ":"Open ")+projectOrchestratorLabel(main.displayTitle)} onClick={()=>open(main)}>
            {main.displayTitle.endsWith(" (Orchestrator)") ? <span>{main.displayTitle}</span> :
              <span>Project orchestrator <span>({main.displayTitle})</span></span>}
            <small>{providerLabel(main.providerId)}</small><Icon name={here?"ChevronLeft":"ArrowUpRight"}/>
          </button></h3>
          <LeadPicker lead={lead} choose={id=>void directory.choose(project.id,id)}/>
        </div>
        <MainContext key={main.id} chat={main}/>
      </div>}
      {!main && !directory.error && (directory.leads ?
        <button type="button" className="sp-pr-link" onClick={newChat}><Icon name="Plus"/>Start a project orchestrator</button> :
        <span role="status">Opening project…</span>)}
      {parent && canLead(parent) && <div className="sp-pr-compose-actions">
        <button type="button" ref={trigger} title={"Start a child of "+parent.displayTitle}
          className="sp-pr-branch" onClick={()=>branch(parent.id)}>
          <Icon name="GitBranch"/>New subthread
        </button>
        {current && !here && <span className="sp-pr-in-chat" title={parent.displayTitle}>Under {parent.displayTitle}</span>}
        {side && current && <ProjectCheckIn current={current} threads={threads} close={side.close}/>}
      </div>}
      <ProjectProgress projectId={project.id} threads={threads} leadId={main?.id} close={side?.close}/>
      <section className="sp-pr-activity">
        <div className="sp-pr-title"><h3>{activity.length||hasBlockers?"Activity":"Up to date"}</h3>
          <button type="button" className="sp-pr-link" onClick={()=>go("chats")}>Threads · {threads.length-(main ? 1 : 0)}<Icon name="ChevronRight"/></button>
        </div>
        {activity.length>0 ? <ul>{activity.slice(0,4).map(({thread,reason})=>
          <li key={thread.id}><button type="button" onClick={()=>open(thread)}>
            <Icon name={thread.parentThreadId||thread.lifecycleOwnerThreadId?"GitBranch":"MessageSquare"}/>
            <span>{thread.displayTitle}</span>
            <span className="sp-pr-flag" data-status={reason}>
              {reason==="working" && <span className="chat-spinner" aria-hidden="true"/>}{status[reason]}
            </span>
          </button></li>)}</ul> :
          <p>{hasBlockers?"See Needs attention above.":"No active work or unread replies."}</p>}
      </section>
    </section>
    <aside>
      <ProjectTasks projectId={project.id} more={()=>go("tasks")} createTask={createTask}/>
      <section className="sp-pr-block sp-pr-docs">
        <h3>Project resources</h3>
        <div className="sp-pr-shortcuts">
          <button type="button" onClick={()=>go("context")}><Icon name="FileText"/>Context and AGENTS.md<Icon name="ChevronRight"/></button>
          <button type="button" onClick={()=>go("knowledge")}><Icon name="FolderOpen"/>Knowledge files<Icon name="ChevronRight"/></button>
          <button type="button" onClick={()=>go("memory")}><Icon name="BookOpen"/>Memory and preferences<Icon name="ChevronRight"/></button>
          <button type="button" onClick={()=>go("skills")}><Icon name="Layers"/>Project skills<Icon name="ChevronRight"/></button>
          <button type="button" onClick={()=>go("artifacts")}><Icon name="Layers"/>Pages and pinned work<Icon name="ChevronRight"/></button>
        </div>
      </section>
    </aside>
  </div>;
}
