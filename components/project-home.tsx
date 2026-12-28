import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  experimental_useSidebarThreads, UrlLink, useBbNavigate, type PluginNavPanelProps,
  type PluginSidebarProject as Project, type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";
import { isDecision, reasonFor, type Reason } from "@/lib/chat-activity";
import { swatch } from "@/lib/colors";
import { buildChats, childTree } from "@/lib/model";
import { projectKey } from "@/lib/project-home";
import { providerLabel } from "@/lib/provider-sessions";
import { useChannelColor } from "./project-colors";
import { ProjectLibrary } from "./artefacts";
import { ProjectConnections } from "./project-connections";
import { ProjectChecklist, ProjectTasks } from "./project-tasks";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";

const tabs = [
  ["overview","Overview"],["tasks","Tasks"],["artifacts","Artifacts"],["storage","Storage"],["connections","MCPs"],
] as const;
type Tab = typeof tabs[number][0];
const filters = [
  ["all","Chats"],["needs","Needs you"],["working","Working"],["pinned","Pinned"],
] as const;
type Filter = typeof filters[number][0];
const status:Record<Reason,string> = { reply:"Needs you", failed:"Error", working:"Working", queued:"Queued", unread:"Unread" };

function route(subPath:string) {
  const parts=subPath.split("/");
  if(parts.length>2)return;
  try {
    const projectId=projectKey.parse(decodeURIComponent(parts[0]??""));
    const tab=tabs.find(([key])=>key===(parts[1]??"overview"))?.[0];
    if (tab) return {projectId,tab};
  } catch { /* Unrecognised, stale or malformed deep link. */ }
}

export function ProjectHome({subPath}:PluginNavPanelProps) {
  const target=route(subPath);
  return target ? <ProjectPage key={target.projectId} {...target}/> :
    <p role="alert" className="p-4">Open a project from the chat sidebar.</p>;
}

function ProjectPage({projectId,tab}:{projectId:string;tab:Tab}) {
  const {projects,threads,status}=experimental_useSidebarThreads({
    experimental_lifecycles:["active"],
  });
  const accent=useChannelColor(projectId,threads);
  const current=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    const el=current.current;
    const strip=el?.parentElement;
    if (!el || !strip) return;
    if (el.offsetLeft<strip.scrollLeft) strip.scrollLeft=el.offsetLeft;
    else if(el.offsetLeft+el.offsetWidth>strip.scrollLeft+strip.clientWidth)
      strip.scrollLeft=el.offsetLeft+el.offsetWidth-strip.clientWidth;
  },[tab,status]);
  const project=projects.find(item=>item.id===projectId);
  const active=useMemo(()=>threads.filter(t=>t.projectId===projectId && !t.isHidden && !t.isArchived &&
      t.archivedAt==null).sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id)),[threads,projectId]);
  const nav=useBbNavigate();
  if (status==="loading") return <p role="status" className="p-4">Opening project…</p>;
  if (!project || status!=="ready") return <p role="alert" className="p-4">This project is unavailable. Reopen it from the sidebar.</p>;
  const name=project.isPersonal?"Personal":project.name;
  const go=(view:Tab)=>nav.toPluginPanel("project",{subPath:projectId+(view==="overview"?"":"/"+view)});
  return <section className="sp-project" data-section={tab} aria-label={name+" project"}
    style={{"--pr-accent":swatch(accent)} as CSSProperties}>
    <div className="sp-pr-head">
      <header>
        <span className="sp-pr-avatar"><Icon name="Folder"/></span>
        <div className="sp-pr-name"><span>Project</span><h2 title={name}>{name}</h2></div>
        <div className="sp-pr-actions">
          {project.settingsHref && <UrlLink href={project.settingsHref} title="Project settings"
            className="sp-pr-gear"><Icon name="Settings"/><span className="sr-only">Project settings</span></UrlLink>}
          <button type="button" className="sp-pr-primary" aria-label="New chat"
            onClick={()=>nav.toCompose({projectId,focusPrompt:true})}><Icon name="Plus"/><span>New chat</span></button>
        </div>
      </header>
      <nav aria-label="Project views">
        {tabs.map(([key,label])=><button type="button" key={key} aria-current={tab===key?"page":undefined}
          ref={tab===key?current:undefined}
          onClick={()=>{if(key!==tab)go(key);}}>{label}</button>)}
      </nav>
    </div>
    {tab==="artifacts" || tab==="storage" ? <ProjectLibrary projectId={projectId} section={tab}/> :
      <div className="sp-pr-scroll" key={tab}>
        <div className="sp-pr-inner">
          {tab==="connections" ? <ProjectConnections name={name} projectId={projectId} personal={project.isPersonal} threads={active}/> :
            tab==="tasks" ? <div className="sp-pr-panels"><ProjectTasks projectId={projectId}/><ProjectChecklist threads={active}/></div> :
            <Overview project={project} threads={active} go={go}/>}
        </div>
      </div>}
  </section>;
}

function Overview({project,threads,go}:{project:Project;threads:Thread[];go:(view:Tab)=>void}) {
  const [selected,select]=useState<Filter>("all");
  const [term,search]=useState("");
  const [limit,more]=useState(36);
  const [archive,browseArchive]=useState(false);
  const history=experimental_useSidebarThreads({experimental_lifecycles:["archived"],experimental_enabled:archive});
  const older=archive ? history.experimental_archived : null;
  const past=useMemo(()=>archive && history.status==="ready" ? history.threads
    .filter(t=>t.projectId===project.id && t.isArchived && t.archivedAt!=null && !t.isHidden)
    .sort((a,b)=>(b.archivedAt??0)-(a.archivedAt??0)) : [],[archive,history.status,history.threads,project.id]);
  const loading=archive && (history.status==="loading" || older?.status==="loading");
  const unavailable=archive && (history.status==="error" || older?.status==="error");
  const [expanded,expand]=useState(new Set<string>());
  const nav=useBbNavigate();
  const tree=useMemo(()=>buildChats(threads,[project]),[threads,project]);
  const byId=useMemo(()=>new Map(threads.map(t=>[t.id,t])),[threads]);
  const state=useMemo(()=>new Map(threads.map(t=>[t.id,reasonFor(t)])),[threads]);
  const matches=(thread:Thread,id:Filter)=>{
    const value=state.get(thread.id)??null;
    return id==="needs"?isDecision(value):id==="working"?value==="working"||value==="queued":
      id==="pinned"?thread.isPinned:true;
  };
  const query=term.trim().toLocaleLowerCase();
  const grouped=!archive && !query && selected==="all";
  const rows=grouped ? tree.flatMap(chat=>[
    {thread:chat.thread,depth:0,count:chat.children.length},
    ...(expanded.has(chat.thread.id)?childTree(chat).map(node=>({...node,count:0})):[]),
  ]) : (archive?past:threads).filter(t=>(archive || matches(t,selected))&&t.displayTitle.toLocaleLowerCase().includes(query))
    .map(thread=>({thread,depth:0,count:0}));
  return <>
    <div className="sp-pr-summary" role="group" aria-label="Filter project chats">
      {filters.map(([key,label])=>{
        const total=threads.filter(t=>matches(t,key)).length;
        return <button key={key} data-kind={key} data-empty={!total || undefined} type="button"
          aria-pressed={!archive && selected===key} onClick={()=>{browseArchive(false);select(key);search("");more(36);}}>
          <span>{label}</span>{" "}<strong>{total}</strong>
        </button>;
      })}
    </div>
    <div className="sp-pr-panels">
      <section className="sp-pr-block sp-pr-chats" aria-label="Project chats">
        <div className="sp-pr-title">
          <h3>{archive?"Archived":selected==="all"?"All chats":filters.find(([k])=>selected===k)?.[1]}</h3>
          <label><Icon name="Search"/><Input type="search" placeholder="Find a chat" aria-label="Find a project chat"
            value={term} onChange={e=>{search(e.target.value);more(36);}}/></label>
          <button type="button" aria-label={archive?"Back to active chats":"Show archived chats"}
            title={archive?"Back to active chats":"Show archived chats"} aria-pressed={archive}
            onClick={()=>{browseArchive(!archive);search("");more(36);}}><Icon name={archive?"ArrowLeft":"Archive"}/></button>
        </div>
        {loading ? <p role="status">Loading archived chats…</p> :
          unavailable ? <p role="alert">The archive is unavailable.</p> :
          !rows.length && <p>{archive && older?.hasNextPage ? "No matching chats on these archive pages." :
          query?"No matching chats.":archive?"No archived chats in this project.":selected==="needs"?"No decisions or errors waiting.":
          selected==="working"?"No chats running or queued.":selected==="pinned"?"No chats pinned in this project.":"Start a new chat in this project."}</p>}
        <ul>{rows.slice(0,limit).map(({thread:t,depth,count})=>{
          const flag=archive?null:state.get(t.id);
          const parent=archive?null:byId.get(t.parentThreadId??t.lifecycleOwnerThreadId??"");
          const open=expanded.has(t.id);
          const title=t.displayTitle;
          return <li key={t.id} data-nested={!!depth || undefined} style={{"--depth":Math.min(depth,3)} as CSSProperties}>
            <button type="button" className="sp-pr-chat" onClick={()=>nav.toThread(t.id)}>
              <span className="sp-pr-chat-icon" data-pinned={t.isPinned||undefined}>
                <Icon name={archive?"Archive":t.isPinned?"Pin":depth?"CornerDownRight":"MessageSquare"}/>
              </span>
              <span><strong>{title}</strong>{" "}<small>{providerLabel(t.providerId)}{parent&&!grouped && " · "+parent.displayTitle}
                {archive && t.archivedAt!=null && " · "+new Date(t.archivedAt).toLocaleDateString()}</small></span>{" "}
              {flag && <span className="sp-pr-flag" data-status={flag}>
                {flag==="working" && <span className="chat-spinner" aria-hidden="true"/>}
                {status[flag]}
              </span>}
            </button>
            {!!count && <button type="button" className="sp-pr-children" aria-expanded={open}
              aria-label={(open?"Collapse ":"Expand ")+title+" subthreads"} onClick={()=>{
                const ids=new Set(expanded);
                if (open)ids.delete(t.id);
                else ids.add(t.id);
                expand(ids);
              }}>{count}<Icon name={open?"ChevronDown":"ChevronRight"}/></button>}
          </li>;
        })}</ul>
        {rows.length>limit && <button type="button" className="sp-pr-link" onClick={()=>more(n=>n+36)}>
          Show more chats · {rows.length-limit} left</button>}
        {!loading && !unavailable && rows.length<=limit && older?.hasNextPage &&
          <button type="button" className="sp-pr-link" disabled={older.isFetchingNextPage}
            onClick={()=>void older.fetchNextPage().catch(()=>{})}>
            {older.isFetchingNextPage?"Loading…":older.isFetchNextPageError?"Retry older chats":"Load older archived chats"}
          </button>}
      </section>
      <aside>
        <ProjectTasks projectId={project.id} more={()=>go("tasks")}/>
        <section className="sp-pr-block">
          <h3>Project tools</h3>
          <div className="sp-pr-shortcuts">
            {([["artifacts","Layers","Pages and pinned work"],["storage","FolderOpen","Storage by chat"],
              ["connections","Plug02","MCP connections"]] as const).map(([key,icon,label])=>
              <button type="button" key={key} onClick={()=>go(key)}><Icon name={icon}/>{label}<Icon name="ChevronRight"/></button>)}
          </div>
        </section>
      </aside>
    </div>
  </>;
}
