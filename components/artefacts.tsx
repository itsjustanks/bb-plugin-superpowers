import { useEffect, useMemo, useRef, useState } from "react";
import {
  experimental_useSidebarThreads, experimental_useTabVisible, useBbNavigate, useComposer,
  type ComposerPlusMenuItem, type ExperimentalThreadTabProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { useArtefacts } from "@/hooks/use-artefacts";
import { canHavePage, pageRequest, pageUrl, SHELF_BATCH, THREAD_PAGES, type Artefact, type CatalogueChat } from "@/lib/artefacts";
import { appendToDraft } from "@/lib/composer-action";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";
import { filePath, matchesFilter, Tile, type Entry, type Filter } from "./artifact-tile";
import { ArtifactStorage } from "./artifact-storage";
import { Handoff } from "./artifact-handoff";
import "./artefacts.css";

export const artefactsTab = {
  id:"artefacts", title:"Artifacts", icon:"Layers", context:{kind:"thread"},
  availability:"action", layout:"flush", component:ThreadArtefacts,
} as const;

export const artefactsMenu: ComposerPlusMenuItem = {
  id:"artefacts", label:"Artifacts", icon:"Layers", description:"Open this chat’s pages and pinned outputs",
  disabled: composer => composer.scope.kind !== "thread",
  run({composer,panel}) {
    if (composer.scope.kind !== "thread") return;
    if (!panel.openTab({tab:artefactsTab})) toast.error("Open Artifacts from BB’s main menu.");
  },
};

function ThreadArtefacts({threadId}: ExperimentalThreadTabProps) {
  const shown = experimental_useTabVisible();
  return <Library key={threadId} threadId={threadId} shown={shown}/>;
}
export function AllArtefacts() { return <Library/>; }

// A draft created before the spelling change is already a request.
const priorRequest = pageRequest.replaceAll("artifact","artefact").replaceAll("Artifact","Artefact");
const hasPageRequest = (text: string) => text.includes(pageRequest) || text.includes(priorRequest);

function NewPage({chat}: {chat:CatalogueChat}) {
  const composer = useComposer();
  if (composer.scope.kind !== "thread" || composer.scope.threadId !== chat.id ||
      composer.scope.projectId !== chat.projectId || composer.scope.environmentId !== (chat.environment?.id ?? null)) return null;
  const owner = {...composer.scope,key:composer.key};
  const added = hasPageRequest(composer.text);
  const add = () => {
    try {
      if (hasPageRequest(composer.text)) return;
      if (!appendToDraft(composer,owner,pageRequest)) throw Error();
      toast.success("Page request added to the draft.");
    } catch { toast.error("This chat changed. Reopen Artifacts in the right chat."); }
  };
  return <button type="button" className="sp-art-button" disabled={added || composer.isSubmitting} onClick={add}>
    <Icon name="Plus"/>{added ? "Added to draft" : "Draft a page request"}
  </button>;
}

type Document = Extract<Artefact,{kind:"page"}>;

type Choice = {chatId:string; path:string};
type View = "library" | "storage" | "handoff";
const filters: [Filter,string][] = [["all","All"],["pinned","Pinned"],["page","Pages"],["file","Files"],["message","Messages"]];
const active = {experimental_lifecycles:["active" as const]};
const archive = {experimental_lifecycles:["archived" as const]};
const match = (value: string, needle: string) => value.toLocaleLowerCase().includes(needle);

type ProjectShelf = {projectId:string; section:"artifacts" | "storage"};
export function ProjectLibrary(props: ProjectShelf) {
  return <Library key={props.projectId + "/" + props.section} scope={props}/>;
}

function Library({threadId,shown=true,scope}:{threadId?:string;shown?:boolean;scope?:ProjectShelf}) {
  const [archived,setArchived] = useState(false);
  const {threads,projects,status,experimental_archived:older} = experimental_useSidebarThreads(archived ? archive : active);
  const navigate = useBbNavigate();
  const [term,search] = useState("");
  const [chosen,filter] = useState("");
  const project = scope?.projectId ?? chosen;
  const [limit,more] = useState(SHELF_BATCH);
  const [kind,select] = useState<Filter>("all");
  const [view,setView] = useState<View>(scope?.section==="storage" ? "storage" : "library");
  const [list,setList] = useState(false);
  const [options,showOptions] = useState(false);
  const [version,reload] = useState(0);
  const library = view === "library";
  const [choice,choose] = useState<Choice>();
  const opener = useRef<HTMLButtonElement | null>(null);
  const [chatSearch,findChat] = useState("");
  const needle = (library ? term : chatSearch).trim().toLocaleLowerCase();
  const names = useMemo(() => new Map(projects.map(p=>[p.id,p.name])),[projects]);
  const visible = useMemo(() => status !== "ready" ? [] : threads.filter(t => !t.isHidden &&
    (archived ? t.isArchived && t.archivedAt != null : !t.isArchived && t.archivedAt == null) &&
    (!threadId || t.id === threadId) && (!project || t.projectId === project))
    .sort((a,b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)),[status,threads,project,threadId,archived]);
  // A known chat name is searchable before requesting its file list.
  const matchesChat = (chat:CatalogueChat) => match(chat.displayTitle,needle) || match(names.get(chat.projectId) || "",needle);
  const byTitle = needle ? visible.filter(matchesChat) : [];
  const selected = [...new Set([...byTitle,...visible.slice(0,limit)])].slice(0,limit);
  const {shelves,pages,reset} = useArtefacts(selected,visible.map(t=>t.id),shown && library);
  const rows: Entry[] = [];
  let partial = 0, complete = 0;
  for (const chat of visible) {
    const shelf = shelves.get(chat.id);
    if (!shelf) continue;
    if (!shelf.pinsOnly) complete++;
    if (shelf.partial || shelf.truncated) partial++;
    for (const item of shelf.items) {
      if (item.kind === "page" && !canHavePage(chat)) continue;
      rows.push({chat,item,project:names.get(chat.projectId) || "Project"});
    }
  }
  const filtered = rows.filter(({chat,item}) => !needle || matchesChat(chat) || match(item.title,needle) ||
    match(filePath(item),needle));
  const counts = filters.map(([key,label])=>({key,label,count:filtered.filter(({item})=>matchesFilter(item,key)).length}));
  const items = filtered.filter(row => matchesFilter(row.item,kind))
    .sort((a,b)=>(b.item.pin?.at ?? 0) - (a.item.pin?.at ?? 0));
  const loading = status === "loading" || selected.some(t=>!shelves.has(t.id) || shelves.get(t.id)?.pinsOnly);
  const current = visible[0];
  const parentId = threadId && (current?.parentThreadId || current?.sourceThreadId);
  const parent = parentId && threads.find(t => t.id === parentId && !t.isHidden && !t.isArchived && t.archivedAt == null);
  const document = choice && rows.find(({chat,item})=>chat.id === choice.chatId &&
    item.kind === "page" && item.path === choice.path);
  const back = () => {
    choose(undefined);
    requestAnimationFrame(()=>opener.current?.focus({preventScroll:true}));
  };
  function open({chat,item}:Entry,button:HTMLButtonElement) {
    if (item.kind === "page") {
      opener.current = button;
      choose({chatId:chat.id,path:item.path});
      return;
    }
    const {target} = item.pin;
    if (target.kind === "message") {
      navigate.toThread(chat.id,{messageSeq:target.seq});
      return;
    }
    try {
      if (target.kind === "workspace" && chat.environment?.id !== target.environmentId) {
        toast.error("The workspace changed. Check the original chat."); return;
      }
      const file = target.kind === "workspace" ? target : {...target,threadId:chat.id};
      if (navigate.experimental_openFilePreview({target:file,location:null})) return;
    } catch { /* File access and preview belong to BB. */ }
    toast.error("BB couldn’t open this file. Check the original chat.");
  }
  const remaining = visible.length - complete;
  return <section className="sp-art" aria-label={scope ? (library ? "Project artifacts" : "Project storage") : threadId ? "Chat artifacts" : "All artifacts"} data-thread={!!threadId || undefined}>
    <div className="sp-art-scroll" hidden={!!choice}>
      <div className="sp-art-content">
        <header>
          {scope ? <div><h2>{library ? "Saved work" : "Storage by chat"}</h2>
            <p>{archived ? "From archived chats in this project" : library ? "Pages, files and pinned messages in this project" : "BB’s latest available measurements"}</p></div> :
          <div><h2>{threadId ? "This chat" : "Artifacts"}</h2>
            <p>{threadId ? current?.displayTitle : archived
              ? "From archived chats" : "Your pages, files and saved messages"}</p></div>}
          <div className="sp-art-actions">
            {!threadId && <button type="button" className="sp-art-button sp-art-options" aria-label={scope ? "Chat filters" : "Project and chat filters"}
              aria-expanded={options} data-active={!!chosen || archived || undefined} onClick={()=>showOptions(!options)}>
              <Icon name="SlidersHorizontal"/>{(!!chosen || archived) && <span>{Number(!!chosen)+Number(archived)}</span>}
            </button>}
            <button type="button" className="sp-art-button sp-art-refresh" aria-label="Refresh" title="Refresh" onClick={()=>{
              if (library) reset();
              reload(n=>n+1);
            }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 9a8.5 8.5 0 1 0 .16 5M20 4v5h-5"/>
            </svg></button>
            {threadId && <button type="button" className="sp-art-button" onClick={()=>navigate.toPluginPanel("artefacts")}>
              All artifacts<Icon name="ArrowUpRight"/></button>}
          </div>
        </header>
        {!scope && <div className="sp-art-nav" role="group" aria-label="Artifact view">
          <button type="button" aria-pressed={library} onClick={()=>setView("library")}>Library</button>
          {threadId && <button type="button" aria-pressed={view==="handoff"} onClick={()=>setView("handoff")}>Handoff</button>}
          <button type="button" aria-pressed={view==="storage"} onClick={()=>setView("storage")}>Storage</button>
        </div>}
        {status === "error" || (threadId && !current && status === "ready") ?
          <p role="alert">This chat list is unavailable. Reopen it in BB.</p> : <>
          {(!threadId || (library && (rows.length > 5 || term))) && <div className="sp-art-search" data-options={options||undefined}>
            <label><Icon name="Search"/><Input type="search"
              placeholder={library ? "Find an artifact or chat" : "Find a chat"}
              aria-label={library ? "Find an artifact or chat" : "Find a chat"}
              value={library ? term : chatSearch} onChange={e=>(library ? search : findChat)(e.target.value)}/></label>
            {!threadId && !scope && <select aria-label="Project" value={project} onChange={e=>{
              filter(e.target.value); more(SHELF_BATCH);
            }}><option value="">All projects</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}
            {!threadId && <select aria-label="Chat status" value={archived ? "archived" : "active"} onChange={e=>{
              setArchived(e.target.value==="archived"); filter(""); more(SHELF_BATCH);
            }}><option value="active">Active chats</option><option value="archived">Archived chats</option></select>}
          </div>}
          {view === "storage" ? shown && status==="ready" && <ArtifactStorage
            key={JSON.stringify([version,archived,threadId,current && threadId ? current.projectId : null])}
            chats={needle ? byTitle : visible} projectId={scope?.projectId} projects={names} threadId={threadId} archived={archived}/>
            : view === "handoff" ? shown && current && threadId && <Handoff
              key={JSON.stringify([version,current.id,current.projectId,current.environment?.id])} chat={current}/>
            : <>
          {(!threadId || rows.length > 5 || kind !== "all") && <div className="sp-art-toolbar">
            <div role="group" aria-label="Artifact type" className="sp-art-filters">
              {counts.map(({key,label,count})=><button key={key} type="button" onClick={()=>select(key)}
                aria-pressed={kind===key}>{label} <span>{count}</span></button>)}
            </div>
            <select className="sp-art-compact-filter" aria-label="Show artifacts" value={kind}
              onChange={event=>select(event.target.value as Filter)}>
              {counts.map(({key,label,count})=><option key={key} value={key}>{key==="all"?"All artifacts":label} ({count})</option>)}
            </select>
            {!threadId && <button type="button" className="sp-art-layout" aria-label="List view"
              title={list?"Switch to grid":"Switch to list"} aria-pressed={list} onClick={()=>setList(!list)}>
              <svg viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" fill="none">
                <path d={list?"M3 3h5v5H3z M12 3h5v5h-5z M3 12h5v5H3z M12 12h5v5h-5z":
                  "M3 5h.1M7 5h10M3 10h.1M7 10h10M3 15h.1M7 15h10"}/>
              </svg>
            </button>}
          </div>}
          {!!items.length && <ul className="sp-art-list" data-list={list||!!threadId||undefined}>
            {items.map(row=><Tile key={row.chat.id+":"+row.item.key} row={row} open={open}
              source={!threadId ? ()=>navigate.toThread(row.chat.id) : undefined}/>)}
          </ul>}
          {loading && <p role="status">Looking for pages and pins…</p>}
          {!loading && !items.length && <div className="sp-art-empty">
            <Icon name="Layers"/>
            <h3>{needle || kind !== "all" ? "No matches here" : "No artifacts here yet"}</h3>
            <p>{needle || kind !== "all" ? "Try another name or change the filter."
              : archived ? "Choose another project or switch to active chats."
              : threadId && current && !canHavePage(current) ? "Pin a message or file in this chat to see it here."
              : "Pin a message or file in a chat, or ask for a reusable page like a dashboard or a report."}</p>
          </div>}
          {!!partial && <p role="status">Some results are missing or the file list was cut short. Refresh to check again.</p>}
          {!threadId && !!remaining && !loading && <button type="button" className="sp-art-button"
            onClick={()=>more(n=>n+SHELF_BATCH)}>Check more chats · {remaining} left</button>}
          {threadId && current && !canHavePage(current) && <div className="sp-art-footer">
            <p>Thread Pages needs a top-level chat with a workspace. Pinned outputs work here.</p>
            {parent && <button type="button" className="sp-art-button" onClick={()=>navigate.toThread(parent.id)}>
              Open original chat<Icon name="ArrowUpRight"/></button>}
          </div>}
          {threadId && current && canHavePage(current) && <div className="sp-art-footer">
            {pages==="ready" && <><NewPage chat={current}/><p>Describe what you want in the composer. Review before sending.</p></>}
            {pages==="unavailable" && <Companion/>}
          </div>}
          </>}
          {scope && archived && older?.hasNextPage && <button type="button" className="sp-art-button"
            disabled={older.isFetchingNextPage} onClick={()=>void older.fetchNextPage()}>
            {older.isFetchingNextPage ? "Loading older chats…" : "Load older archived chats"}</button>}
        </>}
      </div>
    </div>
    {choice && (document && document.item.kind==="page"
      ? <Reader chat={document.chat} item={document.item} ready={pages==="ready"} back={back}/>
      : <div className="sp-art-empty"><p>That page is no longer available.</p>
        <button type="button" className="sp-art-button" onClick={back}>Back to artifacts</button></div>)}
  </section>;
}

function Companion() {
  return <p>For interactive pages, enable <a href={THREAD_PAGES} target="_blank" rel="noopener noreferrer">Thread Pages</a> and refresh.
    Pinned outputs work on their own.</p>;
}

function Reader({chat,item,ready,back}:{chat:CatalogueChat;item:Document;ready:boolean;back:()=>void}) {
  const href = pageUrl(chat.id,item.path);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(()=>{ref.current?.focus();},[]);
  return <div className="sp-art-reader">
    <header><button ref={ref} type="button" className="sp-art-button" onClick={back}>Back</button>
      <strong>{item.title}</strong>
      {ready && href && <a href={href} aria-label="Open original page in new tab" title="Open original page"
        target="_blank" rel="noopener noreferrer"><Icon name="ArrowUpRight"/></a>}
    </header>
    {ready && href
      ? <iframe key={href} title={item.title} src={href} referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" allow="camera 'none'; microphone 'none'; geolocation 'none'"/>
      : <div className="sp-art-empty"><Companion/></div>}
  </div>;
}
