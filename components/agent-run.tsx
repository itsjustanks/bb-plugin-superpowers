import { useState, type CSSProperties } from "react";
import { experimental_ProviderIcon as ProviderIcon, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { useNow } from "@/hooks/use-now";
import { providerLabel } from "@/lib/provider-sessions";
import { activityDuration } from "@/lib/thread-activity";
import { runPage, size, workSummary, type RunNode, type WorkCounts } from "@/lib/agent-runs";
import { Icon } from "./ui/icon";
import "./agent-run.css";

export function WorkMix({work}:{work:WorkCounts}) {
  return <span className="sp-run-mix" aria-hidden="true">
    {(["attention","running","waiting","quiet"] as const).map(kind=>work[kind]>0 &&
      <i key={kind} data-work={kind} style={{flex:work[kind]}}/>)}
  </span>;
}

export function childCount(n:number) {
  return n+(n===1?" child chat":" child chats");
}

type Props={
  root:RunNode; open:(thread:Thread)=>void; current?:string; hideRoot?:boolean; fleet?:boolean;
  names?:ReadonlyMap<string,string>;
};

function Chat({node,now,here,open,subtitle}:{
  node:RunNode; now:number; here:boolean; open:Props["open"]; subtitle?:string;
}) {
  const {thread,status,kind}=node;
  const elapsed=activityDuration(node,now);
  const provider=providerLabel(thread.providerId);
  const title=[thread.displayTitle,provider,subtitle,status,elapsed].filter(Boolean).join(" · ");
  return <button type="button" className="sp-run-chat" title={title} aria-current={here?"page":undefined}
    aria-label={thread.displayTitle+" "+status} aria-description={[subtitle,provider,elapsed].filter(Boolean).join(" · ")}
    onClick={()=>open(thread)}>
    <span className="sp-run-face" aria-hidden="true">
      <ProviderIcon providerKind="agent" provider={{id:thread.providerId}}/>
      <i data-work={kind}/>
    </span>
    <span className="sp-run-title"><bdi>{thread.displayTitle}</bdi>
      {subtitle && <small>{subtitle}</small>}
    </span>
    <span className="sp-run-state" data-work={kind}>{status}{elapsed && <time>{elapsed}</time>}</span>
  </button>;
}

// A tree of visible chats, never a claim that the latest turns started
// together. The bar shows a distribution of states, not percent complete.
export function AgentRun({root,open,current,hideRoot,fleet,names}:Props) {
  const now=useNow(30_000);
  const [folded,fold]=useState(new Set<string>());
  const [limit,show]=useState(6);
  const {rows,more}=runPage(root,folded,limit);
  const total=size(root.below);
  const summary=workSummary(root.below);
  return <div className="sp-run" role="group" aria-label={"Subthreads of "+root.thread.displayTitle}>
    {!hideRoot && <div className="sp-run-head">
      <Chat node={root} open={open} here={current===root.thread.id} now={now}
        subtitle={[childCount(total),fleet ? providerLabel(root.thread.providerId) : summary].filter(Boolean).join(" · ")}/>
      {!fleet && <WorkMix work={root.below}/>}
    </div>}
    <ul>
      {rows.map(({node,depth,last,rails})=>{
        const {thread,below}=node;
        const expanded=!folded.has(thread.id);
        const nested=!!node.children.length;
        const context=[names?.get(thread.projectId),depth>1 && "Under "+node.parent?.displayTitle,
          nested && (workSummary(below) || childCount(size(below)))].filter(Boolean).join(" · ");
        return <li key={thread.id} data-last={last || undefined} style={{"--run-depth":Math.min(depth,4)} as CSSProperties}>
          {rails.map(column=><i key={column} className="sp-run-line" aria-hidden="true"
            style={{"--run-depth":column} as CSSProperties}/>)}
          <Chat node={node} open={open} here={current===thread.id} now={now} subtitle={context}/>
          {nested && <button type="button" className="sp-run-fold" aria-expanded={expanded}
            aria-label={(expanded?"Collapse ":"Expand ")+thread.displayTitle+" workers"}
            onClick={()=>fold(prev=>{
              const next=new Set(prev);
              if(expanded) next.add(thread.id); else next.delete(thread.id);
              return next;
            })}>
            {size(below)}<Icon name={expanded?"ChevronDown":"ChevronRight"}/>
          </button>}
        </li>;
      })}
    </ul>
    {(more || limit>6 && rows.length>6) && <button className="sp-run-more" type="button"
      onClick={()=>show(more?limit+6:6)}>{more?"Show more child chats":"Show fewer child chats"}</button>}
  </div>;
}
