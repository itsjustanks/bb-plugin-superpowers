import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  experimental_THREAD_ACTION_GROUPS as GROUPS, experimental_useSidebarThreads, useBbNavigate,
  useComposers, useRpc, useSettings,
  type PluginSidebarProject as Project, type PluginSidebarThread as Thread, type PluginThreadActionRegistration,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { useProjectLeads } from "@/hooks/use-project-leads";
import { useSidebarView } from "@/hooks/use-sidebar-view";
import { shortcutIds } from "@/lib/assistant";
import { sidebarView } from "@/lib/device-toggle";
import type { Filing } from "@/lib/project-filing";
import type { leadRpc } from "@/lib/project-lead-contract";
import { canLead } from "@/lib/project-leads";
import { parseSettings } from "@/lib/settings";
import { emptyNewComposer, onlyEmptyComposer, reviewHandoff } from "./project-handoff";
import { ProjectSubthread } from "./project-subthread";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";
import "./project-actions.css";

type Chat = Pick<Thread,"id"|"projectId">;
type Action = {anchor?:HTMLElement} & (
  | {kind:"move"|"child";chat:Chat}
  | {kind:"bring"|"draft";projectId:string}
);

let current: Action | undefined;
const listeners = new Set<()=>void>();
function subscribe(fn:()=>void) {
  listeners.add(fn);
  return ()=>{listeners.delete(fn);};
}
function show(action?:Action) {
  if (action && current) return;
  current = action;
  listeners.forEach(fn=>fn());
}

export function startChild({id,projectId}:Chat, anchor?:HTMLElement) { show({kind:"child",chat:{id,projectId},anchor}); }
export function moveChat({id,projectId}:Chat, anchor?:HTMLElement) { show({kind:"move",chat:{id,projectId},anchor}); }
export function bringChat(projectId:string, anchor?:HTMLElement) { show({kind:"bring",projectId,anchor}); }

export const childAction: PluginThreadActionRegistration = {
  id:"project-child",title:"New subthread",group:GROUPS.open,order:82,icon:"Plus",
  item:({thread})=> thread.isHidden || thread.archivedAt!==null ? null :
    {label:"New subthread…",icon:"Plus",run:()=>startChild(thread)},
};
export const organizeAction: PluginThreadActionRegistration = {
  id:"project-move",title:"Move in sidebar",group:GROUPS.organize,order:91,icon:"Folder",
  item:({thread})=> thread.isHidden || thread.parentThreadId || thread.archivedAt!==null ? null :
    {label:"Move in sidebar…",icon:"Folder",run:()=>moveChat(thread)},
};

// BB keeps a single new-chat draft across projects. Mount without a project
// first. Applying a project directly could move someone's unfinished work.
export function openProjectDraft(nav:Pick<ReturnType<typeof useBbNavigate>,"toCompose">,projectId:string) {
  if (current) return;
  nav.toCompose({focusPrompt:false});
  if(listeners.size)show({kind:"draft",projectId});
}
function SafeDraft({projectId,close}:{projectId:string;close:()=>void}) {
  const nav=useBbNavigate();
  const composers=useComposers();
  const latest=useRef({nav,composers});
  useLayoutEffect(()=>{latest.current={nav,composers};},[nav,composers]);
  useEffect(()=>{
    const ctl=new AbortController();
    const {signal}=ctl;
    void emptyNewComposer(()=>latest.current.composers,signal).then(draft=>{
      if(signal.aborted)return;
      if(draft && onlyEmptyComposer(latest.current.composers)===draft) {
        latest.current.nav.toCompose({projectId,focusPrompt:true});
      } else {
        toast.info("Check your New chat draft. Its project hasn’t been changed.");
      }
    }).catch(()=>{if(!signal.aborted)toast.error("Choose the project in New chat.");})
      .finally(()=>{if(!signal.aborted)close();});
    return ()=>ctl.abort();
  },[projectId]);
  return null;
}
export function ProjectActionOverlay() {
  const action=useSyncExternalStore(subscribe,()=>current);
  if(!action)return null;
  const close=()=>{if(current===action)show();};
  return action.kind==="draft" ? <SafeDraft projectId={action.projectId} close={close}/> :
    <ActionDialog action={action} close={close}/>;
}

function label(p:Project){return p.isPersonal?"Personal":p.name;}
function ActionDialog({action,close}:{action:Action;close:()=>void}) {
  const {projects,threads,status}=experimental_useSidebarThreads({experimental_lifecycles:["active"]});
  const nav=useBbNavigate();
  const chat = "chat" in action ? threads.find(t=>t.id===action.chat.id && t.projectId===action.chat.projectId &&
    !t.isArchived && t.archivedAt==null && !t.isHidden && !t.lifecycleOwnerThreadId) : undefined;
  const child=action.kind==="child";
  const destination="projectId" in action ? projects.find(p=>p.id===action.projectId) : undefined;
  const title=child?"New subthread":action.kind==="bring"?"Bring a chat":"Move in sidebar";
  const restore=()=>{if(action.anchor?.isConnected && document.activeElement===document.body)action.anchor.focus({preventScroll:true});};
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogContent className={child?"sp-project sp-child-modal":"sp-project-handoff"} hideCloseButton onAfterCloseAutoFocus={restore}
      onCloseAutoFocus={event=>{if(action.anchor?.isConnected){event.preventDefault();action.anchor.focus({preventScroll:true});}}}>
      <header className={child?"sr-only":undefined}>
        <div><DialogTitle>{title}</DialogTitle><DialogDescription>
          {child ? "Review the parent and model before starting." : "Organize your Projects view without changing workspace access."}
        </DialogDescription></div>
        {!child && <button type="button" onClick={close} aria-label="Close"><Icon name="X"/></button>}
      </header>
      {status==="loading" ? <div role="status">Opening…</div> :
        status!=="ready" || ("chat" in action ? !chat : !destination) ? <div role="alert">
          This selection is no longer available. <button type="button" onClick={close}>Close</button></div> :
        child && chat ? <ProjectSubthread projectId={chat.projectId} parent={chat} close={close}
          opened={id=>{close();nav.toThread(id);}}/> :
        <MoveForm {...{projects,threads,chat,destination,close}}/>}
    </DialogContent>
  </Dialog>;
}

type Scope={projects:readonly Project[];threads:readonly Thread[]};
function MoveForm({projects,threads,chat,destination,close}:Scope & {chat?:Thread;destination?:Project;close:()=>void}) {
  const rpc=useRpc<typeof leadRpc>();
  const settings=parseSettings(useSettings().values);
  const directory=useProjectLeads(threads,settings.assistantThreadId,true,projects);
  const {grouping}=useSidebarView(settings.projects);
  const [chosen,choose]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,warn]=useState("");
  const saving=useRef(false);
  const groups=useMemo(()=>new Map(projects.map(p=>[p.id,p])),[projects]);
  const bots=shortcutIds(settings.assistantThreadId);
  const visible=(t:Thread)=>canLead(t) && groups.has(t.projectId) && t.id!==bots[0];
  const filed=(t:Thread)=>directory.placed.get(t.id)?.destination??t.projectId;
  const options=threads.filter(t=>visible(t) && filed(t)!==destination?.id).sort((a,b)=>b.updatedAt-a.updatedAt);
  const row=chat??options.find(t=>t.id===chosen);
  const source=row && groups.get(row.projectId);
  const target=destination??groups.get(chosen);
  const old=row && directory.placed.get(row.id);
  const restoring=source && target?.id===source.id;
  const selection=directory.filings;
  const valid=selection && row && visible(row) && target && target.id!==filed(row);
  const targetLabel=(p:Project)=>label(p)+(projects.some(other=>other.id!==p.id && label(p)===label(other))?" · "+p.id:"");
  const labels=new Map<string,number>();
  const optionTitle=(t:Thread)=>targetLabel(groups.get(t.projectId)!)+" · "+t.displayTitle;
  for(const t of options)labels.set(optionTitle(t),(labels.get(optionTitle(t))??0)+1);
  async function save() {
    if(!selection || !valid || !target || !row || saving.current)return;
    saving.current=true;
    setBusy(true);
    warn("");
    try {
      const response=await rpc.call("project_place_set",{revision:selection.revision,previous:old?.threadId??null,
        threadId:row.id,source:row.projectId,destination:target.id,destinationName:label(target)});
      if(!response.ok) {
        if(response.full) {
          warn("Your 500 sidebar moves are in use. Restore a chat to its original project to free a place.");
          return;
        }
        await directory.refetch();
        warn("Your list changed. Check the project and try again.");
        return;
      }
      window.dispatchEvent(new CustomEvent("superpowers:reveal-channel",{detail:target.id}));
      toast.success((restoring?"Restored to ":"Filed under ")+targetLabel(target),grouping==="channels"?undefined:{
        action:{label:"Show Projects",onClick:()=>sidebarView.set("projects")},
      });
      close();
    }catch{warn("Couldn’t confirm the move. Check your Projects list.");}
    finally{saving.current=false;setBusy(false);}
  }
  if(directory.isLoading)return <div role="status">Loading chats…</div>;
  if(directory.error || !selection)return <p role="alert">Reopen this window to refresh your Projects list.</p>;
  if(chat && !visible(chat))return <p role="status">Only regular parent chats can move. Your primary bot stays above projects.</p>;
  return <>
    <div className="sp-ho-body">
      {chat ? <p className="sp-ho-source"><Icon name="MessageSquare"/><span>{chat.displayTitle}</span></p> :
        <label className="sp-ho-field">Parent chat
          <select disabled={busy} value={row?.id??""} onChange={e=>{choose(e.target.value);warn("");}}>
            <option value="" disabled>{options.length?"Choose a chat":"No other parent chats available"}</option>
            {options.map(t=><option key={t.id} value={t.id}>{optionTitle(t)}{(labels.get(optionTitle(t))??0)>1?" · "+t.id:""}</option>)}
          </select>
        </label>}
      {!destination ? <label className="sp-ho-field">Show under
        <select disabled={busy} value={target?.id??""} onChange={e=>{choose(e.target.value);warn("");}}>
          <option value="" disabled>Choose a project</option>
          {[...projects].sort((a,b)=>label(a).localeCompare(label(b))).map(p=><option key={p.id} value={p.id}
            disabled={!!row && filed(row)===p.id}>{targetLabel(p)}{p.id===source?.id?" · Original":""}</option>)}
        </select>
      </label> : <p>Show under <strong>{targetLabel(destination)}</strong></p>}
      {source && <p className="sp-filing-note">The same chat and its subthreads use <strong>{targetLabel(source)}</strong> for files, tools and instructions.
        {" "}Only your sidebar changes.</p>}
      {target && row && !restoring && <button type="button" disabled={busy} className="sp-file-continue"
        onClick={()=>{close();reviewHandoff(row,undefined,target.id);}}>Continue in {label(target)} with a handoff<Icon name="ArrowUpRight"/></button>}
      {settings.pinsOutsideProjects && row?.isPinned && <small>Your pin stays outside projects while separate pins are on.</small>}
    </div>
    <footer>{error && <p role="alert">{error}</p>}
      <button type="button" onClick={close}>Cancel</button>
      <button data-primary type="button" onClick={()=>void save()} disabled={busy||!valid}>
        {busy?"Moving…":restoring?"Restore original":"Move in sidebar"}</button>
    </footer>
  </>;
}

export function FiledChats({threads,projects,project,placements,query,open}:Scope & {
  project:Project; placements:ReadonlyMap<string,Filing>;query:string;open:(row:Thread)=>void;
}) {
  if(!placements.size)return null;
  const rows=threads.filter(t=>canLead(t) && placements.get(t.id)?.destination===project.id &&
    t.displayTitle.toLocaleLowerCase().includes(query));
  if(!rows.length)return null;
  return <div className="sp-filed">
    <h3>Filed here</h3>
    {rows.map(row=>{
      const source=projects.find(p=>p.id===row.projectId);
      return source && <div key={row.id}>
        <button type="button" onClick={()=>open(row)}><Icon name="MessageSquare"/><span>{row.displayTitle}<small>From {label(source)}</small></span></button>
        <button type="button" aria-label={"Move in sidebar · "+row.displayTitle} onClick={e=>moveChat(row,e.currentTarget)}><Icon name="Folder"/></button>
      </div>;
    })}
  </div>;
}
