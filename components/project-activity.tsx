import { useEffect, useId, useState } from "react";
import { useBbNavigate, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { attentionTime } from "@/lib/chat-activity";
import { suggestionLifetime, type Blocker } from "@/lib/project-activity";
import { beforeOpen } from "@/lib/visits";
import { readProgress } from "./project-progress";
import { Icon } from "./ui/icon";
import "./project-activity.css";

function blockerTotal(label:Blocker["reason"],count:number) {
  if(label==="Needs input") return count+" waiting for input";
  if(label==="Waiting for host") return count+" waiting for host";
  const reason=label==="Error"?"error":"failed send";
  return count+" "+reason+(count===1?"":"s");
}

export function ProjectBlockers({rows,close}:{rows:Blocker[];close?:()=>void}) {
  const nav=useBbNavigate();
  const [open,toggle]=useState(false);
  const list=useId();
  const counts=new Map<Blocker["reason"],number>();
  for(const {reason} of rows) counts.set(reason,(counts.get(reason)??0)+1);
  return <section className="sp-blockers" aria-label="Project blockers">
    <button type="button" aria-expanded={open} aria-controls={list} onClick={()=>toggle(!open)}>
      <span><strong>Needs attention · {rows.length}</strong>
        <small>{Array.from(counts,([label,n])=>blockerTotal(label,n)).join(" · ")}</small>
      </span>
      <Icon name={open?"ChevronDown":"ChevronRight"}/>
    </button>
    <ul hidden={!open} id={list}>{open && rows.map(({thread,parent,reason})=>
      <li key={thread.id}><button type="button" onClick={()=>{
        close?.();beforeOpen(thread);nav.toThread(thread.id);
      }}>
        <span><bdi>{thread.displayTitle}</bdi>
          <small>{reason}{parent && <> · <bdi>{parent.displayTitle}</bdi></>}</small>
        </span><Icon name="ArrowUpRight"/>
      </button></li>)}</ul>
  </section>;
}

// Keep only the dismissed transition, never a title or a summary. Dismissal
// survives tab changes on this client, not a reload or the next completion.
const dismissed=new Set<string>();
export function StatusSuggestion({child,since,review,close}:{
  child:Thread;since:number;review:(text:string)=>void;close?:()=>void;
}) {
  const at=child.experimental_statusChangedAt;
  const parent=child.parentThreadId??child.lifecycleOwnerThreadId;
  const key=JSON.stringify([child.projectId,parent,child.id,at,attentionTime(child)]);
  if(!parent || dismissed.has(key) || at<=since || Date.now()-at>suggestionLifetime) return null;
  return <Suggestion key={key} identity={key} child={child} parentId={parent} review={review} close={close}/>;
}

function Suggestion({child,identity,parentId,review,close}:{
  child:Thread;identity:string;parentId:string;review:(text:string)=>void;close?:()=>void;
}) {
  const nav=useBbNavigate();
  const {id,projectId,experimental_statusChangedAt:changedAt}=child;
  const at=attentionTime(child);
  const [recap,set]=useState<string>();
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const remaining=changedAt+suggestionLifetime-Date.now();
    if(remaining<=0)return;
    const expiry=setTimeout(()=>{controller.abort();set(undefined);},remaining);
    void readProgress(projectId,[{id,at}],signal,{parentId,changedAt}).then(data=>{
      if(!signal.aborted && data.finished?.id===id && data.finished.at===at)
        set(data.rows[0]?.text??"");
    }).catch(()=>{ /* A suggestion is optional. Manual updates remain available. */ });
    return ()=>{clearTimeout(expiry);controller.abort();};
  },[at,id,changedAt,parentId,projectId]);
  if(recap===undefined)return null;
  const title=child.displayTitle;
  const note=recap || "“"+title.slice(0,160)+"” finished its latest run.";
  return <div className="sp-suggestion">
    <div className="sp-suggestion-source">
      <strong>Suggested update</strong>
      <button className="sp-pr-link" type="button" title={title} onClick={()=>{
        close?.();beforeOpen(child);nav.toThread(id);
      }}><span>{recap && "Recap · "}<bdi>{title}</bdi></span><Icon name="ArrowUpRight"/></button>
    </div>
    <p>{note}</p>
    <button className="sp-pr-link" type="button" onClick={()=>review(note)}>Review</button>
    <button type="button" aria-label="Dismiss suggestion" onClick={()=>{
      if(dismissed.size>=64)dismissed.delete(dismissed.values().next().value!);
      dismissed.add(identity);set(undefined);
    }}><Icon name="X"/></button>
  </div>;
}
