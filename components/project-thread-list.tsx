import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  experimental_ProviderIcon as ProviderIcon,
  type PluginSidebarProject as Project, type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";
import { counts, workSummary, type WorkCounts } from "@/lib/agent-runs";
import { activityKind, liveStatus } from "@/lib/thread-activity";
import { WorkMix } from "./agent-run";
import { attentionTime, reasonFor } from "@/lib/chat-activity";
import { childTree, type Chat, type ChildNode } from "@/lib/model";
import { earlier, providerLabel } from "@/lib/provider-sessions";
import { laneOf } from "@/lib/status";
import { shortChatTime } from "@/lib/time";
import { useChat } from "./chat-context";
import { Avatar, StatusBadge } from "./chat-row";
import { projectOrchestratorLabel } from "./project-lead";
import { readProgress } from "./project-progress";
import { Icon } from "./ui/icon";
import "./project-thread-list.css";

type Branch = ChildNode & { count:number; queue?:WorkCounts };

// Keep the sidebar's order, including earlier provider sessions. A collapsed
// branch skips just its descendants, so siblings retain their own state.
export function projectBranches(tree:Chat[], collapsed:ReadonlySet<string>) {
  const visible:Branch[]=[];
  for (const root of tree) {
    const nodes:ChildNode[]=[{thread:root.thread,depth:0},...childTree(root)];
    // A node owns the contiguous rows before its next sibling or the
    // next shallower row. Walk backwards to count all depths in one pass.
    const ends:number[]=[];
    const spans:number[]=[];
    for (let i=nodes.length-1;i>=0;i--) {
      const depth=nodes[i]!.depth;
      spans[i]=(ends[depth]??nodes.length)-i-1;
      ends[depth]=i;
      ends[depth+1]=i;
    }
    for (let i=0;i<nodes.length;i++) {
      const node=nodes[i]!;
      const count=spans[i]!;
      if (count && collapsed.has(node.thread.id)) {
        // Collapsed spans never overlap. Earlier sessions are history, not workers.
        const queue=counts();
        for(let j=i+1;j<=i+count;j++) {
          const {thread}=nodes[j]!;
          if(!earlier(thread) && !thread.isHidden && !thread.isArchived && thread.archivedAt==null &&
            thread.originKind!=="fork" && !thread.sourceThreadId) queue[activityKind(liveStatus(thread))]++;
        }
        visible.push({...node,count,queue});
        i+=count;
      } else visible.push({...node,count});
    }
  }
  return visible;
}

function PreviewText({thread}:{thread:Thread}) {
  const [result,set]=useState<"loading"|"error"|"empty"|{text:string;source:string}>("loading");
  const [attempt,retry]=useState(0);
  const {id,projectId}=thread;
  const at=attentionTime(thread);
  useLayoutEffect(()=>{
    const request=new AbortController();
    const {signal}=request;
    readProgress(projectId,[{id,at}],signal).then(({rows})=>{
      if(!signal.aborted)set(rows[0]??"empty");
    }).catch(()=>{if(!signal.aborted)set("error");});
    return ()=>request.abort();
  },[id,projectId,at,attempt]);
  return <div role="status" className="sp-thread-excerpt">
    {result==="loading" ? "Loading preview…" :
     result==="empty" ? "No saved recap or reply yet." :
     result==="error" ? <>Preview unavailable. <button type="button" onClick={()=>{
       set("loading");retry(n=>n+1);
     }}>Try again</button></> :
     <><small>{result.source==="recap"?"Saved recap":"Last reply"}</small><p>{result.text}</p></>}
  </div>;
}

const statuses={reply:"Needs you",failed:"Error",working:"Working",queued:"Queued",unread:"Unread"};
type RowProps=Branch & {
  project:Project; parent?:Thread; lead:boolean; current:boolean; choosing:boolean;
  expanded:boolean; toggle:()=>void; open:(trigger:HTMLButtonElement)=>void;
  preview:boolean; showPreview:(value:boolean)=>void; now:number; children?:ReactNode;
};

export function ProjectThreadRow({thread,project,parent,depth,count,queue,lead,current,choosing,
  expanded,toggle,open,preview,showPreview,now,children}:RowProps) {
  const {i18n}=useChat();
  const region=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const title=thread.displayTitle;
  const archive=thread.isArchived;
  const reason=archive?null:reasonFor(thread);
  const unread=!archive && (thread.isUnread || reason==="unread");
  const lane=archive?null:laneOf(thread);
  const state=reason && statuses[reason];
  const provider=providerLabel(thread.providerId);
  const at=thread.archivedAt??attentionTime(thread);
  const label=lead ? (current?"Return to ":"Open ")+projectOrchestratorLabel(title) :
    [title,earlier(thread) && "Earlier session",provider,parent?.displayTitle,state].filter(Boolean).join(" · ");
  const summary=!expanded && !archive && queue ? workSummary(queue) : "";
  const canPreview=!archive && !choosing;
  const opened=canPreview && preview;
  return <li data-lead={lead||undefined} data-nested={!!depth||undefined}
    data-preview={opened||undefined} style={{"--depth":Math.min(depth,3)} as CSSProperties}
    onKeyDown={e=>{
      if (!opened || e.key!=="Escape" || e.defaultPrevented || e.target instanceof HTMLSelectElement) return;
      e.preventDefault();e.stopPropagation();showPreview(false);trigger.current?.focus({preventScroll:true});
    }}>
    <div className="sp-thread-line">
      <button type="button" className="sp-pr-chat" aria-current={current?"page":undefined}
        title={title} aria-label={choosing?"Continue "+title:label}
        aria-description={lead?[provider,state].filter(Boolean).join(" · "):undefined}
        onClick={e=>open(e.currentTarget)}>
        <Avatar row={{thread,project,lane}} size={depth?"sm":"md"}/>
        <span className="sp-thread-caption">
          <span><strong dir="auto">{title}</strong>
            {thread.isPinned && <Icon name="Pin"/>}
          </span>
          <small title={[state,lead && "Orchestrator",provider].filter(Boolean).join(" · ")}>
            {!archive && (!lane && (reason==="failed" || reason==="queued") ?
              <span data-status={reason}>{state}</span> :
              <StatusBadge row={{thread,lane,busyChildren:0}} active={current} short/>)}
            {lead && <span data-position="">Orchestrator</span>}
            {earlier(thread) && <span data-position="">Earlier session</span>}
            <ProviderIcon providerKind="agent" provider={{id:thread.providerId}}/>
            <bdi>{provider}{parent && " · "+parent.displayTitle}</bdi>
          </small>
        </span>
        <span className="sp-thread-meta" aria-hidden="true">
          <time title={new Date(at).toLocaleString()}>{shortChatTime(at,now,i18n)}</time>
          {unread && <i/>}
        </span>
      </button>
      {canPreview && <button type="button" ref={trigger} className="sp-thread-preview-toggle" aria-expanded={opened}
        aria-controls={opened?region:undefined} aria-label={(opened?"Close preview of ":"Preview ")+title}
        title={opened?"Close preview":"Preview thread"} onClick={()=>showPreview(!opened)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/>
          <circle cx="12" cy="12" r="3"/>
        </svg>
      </button>}
      {count>0 && <button type="button" className="sp-pr-children" aria-expanded={expanded}
        aria-description={summary || undefined} aria-label={(expanded?"Collapse ":"Expand ")+title+" subthreads"} onClick={toggle}>
        {count}<Icon name={expanded?"ChevronDown":"ChevronRight"}/>
      </button>}
    </div>
    {summary && queue && <button className="sp-thread-queue" type="button" aria-expanded={false}
      aria-label={"Show subthreads of "+title+" · "+summary} onClick={toggle}>
      <Icon name="GitBranch"/><span>{summary}</span><WorkMix work={queue}/>
    </button>}
    {opened && <section id={region} aria-label={title+" preview"} className="sp-thread-preview">
      <header><strong dir="auto">{title}</strong>
        <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"})}</time>
      </header>
      {thread.status==="pending"?<p>Waiting for this thread to start.</p>:<PreviewText thread={thread}/>}
      <div className="sp-thread-options">
        <button type="button" onClick={e=>open(e.currentTarget)}>{current?"Return to chat":"Open thread"}<Icon name="ChevronRight"/></button>
        {children}
      </div>
    </section>}
  </li>;
}
