import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useBbNavigate, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { attentionTime, maySuggest } from "@/lib/chat-activity";
import { PROJECT_PROGRESS, progressChats, progressReply, type ProgressRow } from "@/lib/project-progress";
import { beforeOpen } from "@/lib/visits";
import { projectOrchestratorLabel } from "./project-lead";
import { Icon } from "./ui/icon";
import "./project-progress.css";

export async function readProgress(projectId:string,chats:{id:string;at:number}[],signal:AbortSignal,
  finish?:{parentId:string;changedAt:number}) {
  const response=await fetch("/api/v1/plugins/superpowers/http"+PROJECT_PROGRESS,{
    method:"POST",credentials:"same-origin",redirect:"error",cache:"no-store",signal,
    headers:{"Content-Type":"application/json"},body:JSON.stringify({projectId,chats,finish}),
  });
  if (!response.ok) throw Error();
  const data=progressReply.parse(await response.json());
  if (data.projectId!==projectId || data.rows.some(row=>!chats.some(t=>t.id===row.id && t.at===row.at)) ||
      new Set(data.rows.map(row=>row.id)).size!==data.rows.length) throw Error();
  if (finish && data.rows.some(row=>row.source!=="recap")) throw Error();
  return data;
}

type Props={projectId:string;threads:Thread[];leadId?:string;close?:()=>void;onPick?:(row:ProgressRow)=>void};

export function ProjectProgress({projectId,threads,leadId,close,onPick}:Props) {
  // An active chat can still have an older reply. Do not offer that reply
  // as a status draft while a new turn or an approval is outstanding.
  const picking=!!onPick;
  const recent=useMemo(()=>progressChats(projectId,picking?threads.filter(t=>
    maySuggest(t) && t.runtimeStatus==="idle" && t.queuedWork==="none"
  ):threads,leadId),[projectId,threads,leadId,picking]);
  if (!recent.length) return null;
  // A new scope gets a closed reader immediately, even if an old fetch
  // resolves late or the user switches back to the previous project.
  const scope=JSON.stringify([projectId,leadId,recent.map(t=>[t.id,attentionTime(t),t.status,t.queuedWork,t.hasPendingInteraction])]);
  return <Reader key={scope} projectId={projectId} threads={recent} leadId={leadId} close={close} onPick={onPick}/>;
}

function Reader({projectId,threads,leadId,close,onPick}:Props) {
  const nav=useBbNavigate();
  const id=useId();
  const [state,set]=useState<"closed"|"loading"|"error"|ProgressRow[]>("closed");
  const request=useRef<AbortController|null>(null);
  useLayoutEffect(()=>()=>request.current?.abort(),[]);
  const open=state!=="closed";

  async function toggle() {
    request.current?.abort();
    if (open) { set("closed"); return; }
    const controller=new AbortController();
    request.current=controller;
    const {signal}=controller;
    const chats=threads.map(t=>({id:t.id,at:attentionTime(t)}));
    set("loading");
    try {
      const data=await readProgress(projectId,chats,signal);
      if (!signal.aborted) set(data.rows);
    } catch { if (!signal.aborted) set("error"); }
  }

  return <section className="sp-pr-progress" data-picking={!!onPick || undefined}>
    <h3><button type="button" aria-expanded={open} aria-controls={id} onClick={toggle}>
      {onPick?"Use a recent update":"Work so far"}
      {!onPick && <small>{open && Array.isArray(state)
        ? (state.length===1?"1 update":state.length+" updates")
        : (threads.length===1?"1 recent thread":threads.length+" recent threads")}</small>}
      <Icon name={open?"ChevronDown":"ChevronRight"}/>
    </button></h3>
    <div id={id} hidden={!open} aria-live="polite">
      {state==="loading" && <p>Reading recent updates…</p>}
      {state==="error" && <p>Updates unavailable. Reopen to try again.</p>}
      {Array.isArray(state) && (!state.length ? <p>No text updates in these threads yet.</p> :
        <ul>{state.map(row=>{
          const chat=threads.find(t=>t.id===row.id)!;
          return <li key={row.id}>
            <button type="button" onClick={()=>{
              if (onPick) return onPick(row);
              close?.();beforeOpen(chat);nav.toThread(chat.id);
            }}>
              <span>{row.text}</span>
              <small><bdi>{chat.id===leadId ? projectOrchestratorLabel(chat.displayTitle) : chat.displayTitle}</bdi>
                <span>· {row.source==="recap"?"Saved recap":"Last reply"}</span>
                <Icon name={onPick?"Plus":"ArrowUpRight"}/>
              </small>
            </button>
          </li>;
        })}</ul>)}
    </div>
  </section>;
}
