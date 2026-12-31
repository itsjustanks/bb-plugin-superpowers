import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  experimental_THREAD_ACTION_GROUPS as GROUPS, experimental_useSidebarThreads, useBbNavigate, useComposers, useSdk,
  type PluginSidebarProject as Project, type PluginSidebarThread as Thread, type PluginThreadActionRegistration,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  HANDOFF_LIMIT, confirmContinuation, contextLevel, continuationDraft, eligibleOrigin, handoffText,
} from "@/lib/project-handoff";
import { useHandoff } from "./artifact-handoff";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";
import "./project-handoff.css";

type Request={id:string;projectId:string;anchor?:HTMLElement;destination?:string};
const listeners=new Set<()=>void>();
let request:Request|undefined;
function subscribe(listener:()=>void) {
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
function setRequest(next?:Request) {
  request=next;
  listeners.forEach(fn=>fn());
}

export function reviewHandoff(chat:Pick<Thread,"id"|"projectId">,anchor?:HTMLElement,destination?:string) {
  // Never keep a draft, chat contents or destination in the action registry.
  if(!request)setRequest({id:chat.id,projectId:chat.projectId,anchor,destination});
}

export const continueAction:PluginThreadActionRegistration={
  id:"continue-in-project",title:"Continue in a project",group:GROUPS.organize,order:92,icon:"ArrowUpRight",
  item:({thread})=>eligibleOrigin(thread) ? {
    label:"Continue in a project…",icon:"ArrowUpRight",run:()=>reviewHandoff(thread),
  } : null,
};

export function HandoffOverlay() {
  const active=useSyncExternalStore(subscribe,()=>request);
  if (!active)return null;
  return <HandoffDialog origin={active}/>;
}

function name(p:Project){return p.isPersonal?"Personal":p.name;}

function HandoffDialog({origin}:{origin:Request}) {
  const {threads,projects,status}=experimental_useSidebarThreads({experimental_lifecycles:["active"]});
  const chat=threads.find(t=>t.id===origin.id && t.projectId===origin.projectId && eligibleOrigin(t));
  const source=projects.find(p=>p.id===origin.projectId);
  const close=()=>{if(request===origin)setRequest();};
  const restore=()=>{
    if(origin.anchor?.isConnected && document.activeElement===document.body)origin.anchor.focus({preventScroll:true});
  };
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogContent className="sp-project-handoff" hideCloseButton onAfterCloseAutoFocus={restore}
      onCloseAutoFocus={event=>{if(origin.anchor?.isConnected){event.preventDefault();origin.anchor.focus({preventScroll:true});}}}>
      <header>
        <div>
          <DialogTitle>Continue in a project</DialogTitle>
          <DialogDescription>The original chat stays in {source?name(source):"its project"}.</DialogDescription>
        </div>
        <button type="button" aria-label="Close handoff" onClick={close}><Icon name="X"/></button>
      </header>
      {status==="loading" ? <p role="status">Checking the source chat…</p> :
        status!=="ready" || !chat || !source ? <p role="alert">The original chat is no longer available.</p> :
        origin.destination && !projects.some(p=>p.id===origin.destination) ? <p role="alert">The destination is no longer available.</p> :
        <Review initial={projects.find(p=>p.id===origin.destination)??source} key={chat.id} {...{chat,source,projects,close}}/>}
    </DialogContent>
  </Dialog>;
}

type Composers=ReturnType<typeof useComposers>;
export function onlyEmptyComposer(composers:Composers) {
  const candidates=composers.filter(c=>c.scope.kind==="new-thread");
  const c=candidates[0];
  return candidates.length===1 && c && c.scope.projectId && c.isEmpty && !c.isSubmitting &&
    !c.text && !c.draft.text && !c.draft.mentions.length && !c.draft.attachments.length &&
    !c.attachmentCount ? c : undefined;
}

export async function emptyNewComposer(read:()=>Composers,signal:AbortSignal) {
  // Wait for the root composer and its initial draft. Reject ambiguity and
  // never wait for occupied drafts to become empty.
  const until=Date.now()+3500;
  while(Date.now()<until) {
    await new Promise<void>(resolve=>setTimeout(resolve,40));
    signal.throwIfAborted();
    const composers=read();
    if(composers.some(c=>c.scope.kind==="new-thread" && c.scope.projectId))return onlyEmptyComposer(composers);
  }
}

function Review({chat,source,projects,close,initial}:{
  initial:Project;
  chat:Thread;source:Project;projects:readonly Project[];close:()=>void;
}) {
  const sdk=useSdk();
  const navigate=useBbNavigate();
  const composers=useComposers();
  const activeComposers=useRef(composers);
  useLayoutEffect(()=>{activeComposers.current=composers;},[composers]);
  const started=useRef(chat).current;
  const brief=useHandoff(started);
  const [destination,choose]=useState(initial);
  const [linked,link]=useState(initial.id===source.id);
  const [draft,write]=useState<string>();
  const [error,warn]=useState("");
  const [busy,setBusy]=useState(false);
  const [copied,ack]=useState(false);
  const inFlight=useRef<AbortController|null>(null);
  const target=projects.find(p=>p.id===destination.id && p.isPersonal===destination.isPersonal && p.name===destination.name);
  const elsewhere=destination.id!==source.id;
  const options=useMemo(()=>projects.filter(p=>p.id!==source.id).sort((a,b)=>name(a).localeCompare(name(b))),[projects,source.id]);
  const changed=chat.latestAttentionAt!==started.latestAttentionAt || chat.status!==started.status;
  const value=draft??(brief===undefined ? "" : handoffText(started,brief));
  useLayoutEffect(()=>{
    if(inFlight.current) {
      inFlight.current.abort();
      inFlight.current=null;
      setBusy(false);
      warn("A project changed. Check the destination again.");
    }
  },[chat.id,chat.projectId,source.name,target?.id,target?.name]);
  useLayoutEffect(()=>()=>{inFlight.current?.abort();},[]);
  async function open() {
    if(!target || inFlight.current || !value.trim())return;
    const controller=new AbortController();
    const {signal}=controller;
    inFlight.current=controller;
    setBusy(true);warn("");
    try {
      const next=continuationDraft(chat,target.id,value,linked);
      if(!next || !await confirmContinuation(sdk,chat,target,signal))throw Error();
      signal.throwIfAborted();
      // BB keeps an existing prompt but applies project and pin changes even
      // when it drops initialPrompt. Mount the untouched screen under this
      // dialog first. No pending action or cached prompt survives dismissal.
      navigate.toCompose({focusPrompt:false});
      const composer=await emptyNewComposer(()=>activeComposers.current,signal);
      if(!composer) {
        warn("Your New thread draft is still in place. Copy the handoff or finish that draft first.");
        return;
      }
      // Check again after mounting, which can take time on remote hosts.
      if(!await confirmContinuation(sdk,chat,target,signal))throw Error();
      signal.throwIfAborted();
      if(onlyEmptyComposer(activeComposers.current)!==composer) {
        warn("The draft changed. Your handoff is still here to copy.");
        return;
      }
      navigate.toCompose(next);
      close();
    } catch {
      if(!signal.aborted)warn("Couldn’t verify the original chat or destination. Reopen the handoff to try again.");
    } finally {
      if(!signal.aborted){setBusy(false);inFlight.current=null;}
    }
  }
  async function copy(){
    try {await navigator.clipboard.writeText(value);ack(true);}
    catch {toast.error("Select the handoff text to copy it.");}
  }
  return <>
    <div className="sp-ho-body">
      <p className="sp-ho-source" title={chat.displayTitle}><Icon name="MessageSquare"/><span>{chat.displayTitle}</span></p>
      <label className="sp-ho-field">Destination project
        <select aria-label="Destination project" value={target?.id??""} disabled={busy} onChange={e=>{
          const next=projects.find(p=>p.id===e.target.value);
          if(next){choose(next);link(next.id===source.id);warn("");}
        }}>
          {!target && <option value="" disabled>Choose a project</option>}
          <option value={source.id}>{name(source)} · Current</option>
          {options.map(p=><option key={p.id} value={p.id}>
            {name(p)}{projects.some(other=>other.id!==p.id && name(other)===name(p)) ? " · "+p.id : ""}
          </option>)}
        </select>
      </label>
      <label className="sp-ho-field">
        <span>Handoff <small>{value.length.toLocaleString()} / {HANDOFF_LIMIT.toLocaleString()}</small></span>
        <textarea aria-label="Handoff" readOnly={busy || brief===undefined} value={value} maxLength={HANDOFF_LIMIT} rows={7}
          onChange={e=>{write(e.target.value);ack(false);}} placeholder={brief===undefined ? "Reading the latest messages…" : "Add a short summary and next step"}/>
      </label>
      {brief===null || brief?.points.length===0 ? <small>No recent text available. Add what the next chat needs.</small> : null}
      {changed && <small role="status">The chat has changed since this snapshot. Check the handoff before you continue.</small>}
      <label className="sp-ho-reference">
        <input type="checkbox" checked={linked} disabled={busy} onChange={e=>link(e.target.checked)}/>
        <span>Link the original chat
          <small>{elsewhere?"Check for private details before sharing across projects.":"The new agent can look up earlier messages."}</small>
        </span>
      </label>
      {!error && <small>Only an empty draft is filled. No files or permissions are copied.</small>}
    </div>
    <footer>
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={busy || !value.trim()} onClick={()=>void copy()}>
        <Icon name={copied?"Check":"Copy"}/>{copied?"Copied":"Copy text"}
      </button>
      <button type="button" data-primary disabled={busy || !value.trim() || !target} onClick={()=>void open()}>
        {busy?"Checking…":"Open draft"}<Icon name="ArrowUpRight"/>
      </button>
    </footer>
  </>;
}

// No history walk, extra model call or timer. Read only the current context
// report for the main chat when the overview opens or a turn settles.
export function MainContext({chat}:{chat:Thread}) {
  const sdk=useSdk();
  const [sample,set]=useState<ReturnType<typeof contextLevel>>();
  const stamp=[chat.id,chat.providerId,chat.status,chat.latestAttentionAt].join("/");
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    set(undefined);
    void (async()=>{
      try {
        const data=await sdk.threads.context({threadId:chat.id,signal});
        if(!signal.aborted)set(contextLevel(data.usage));
      }catch{if(!signal.aborted)set(null);}
    })();
    return ()=>controller.abort();
  },[stamp]);
  const label=sample?.high?"Hand off to a fresh chat":"Continue in a new chat";
  return <div className="sp-ho-level" data-high={sample?.high||undefined}>
    {sample && <span title={sample.used.toLocaleString()+" of "+sample.limit.toLocaleString()+" tokens"}>
      <meter min={0} max={sample.limit} value={Math.min(sample.limit,sample.used)} aria-label="Model context used"/>
      {sample.estimated?"~":""}{sample.percent}% context
    </span>}
    <button type="button" className="sp-pr-link" aria-label={label} title={label} onClick={e=>reviewHandoff(chat,e.currentTarget)}>
      <bdi>{label}</bdi><Icon name="ArrowUpRight"/>
    </button>
  </div>;
}
