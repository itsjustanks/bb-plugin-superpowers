import { useMemo, useState, type ReactNode } from "react";
import {
  useComposer, useSettings, useSidebarThreadDraftIds, type PluginSidebarProject as Project,
  type PluginSidebarThread as Thread, type PluginComposerApi,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { chatActivity, type Destination } from "@/lib/chat-activity";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { buildChats } from "@/lib/model";
import { canLead } from "@/lib/project-leads";
import { parseSettings } from "@/lib/settings";
import { useProjectLeads } from "@/hooks/use-project-leads";
import { useSuggestedReplies } from "@/hooks/use-suggested-replies";
import { useMutedThreads } from "@/hooks/use-muted";
import { Icon } from "./ui/icon";

type Props={
  current:Thread;
  threads:readonly Thread[];
  projects:readonly Project[];
  open:(thread:Thread)=>void;
  children:ReactNode;
};

export function OrchestratorReview(props:Props) {
  const {values}=useSettings();
  const {current,threads,projects}=props;
  const eligible=canLead(current) && projects.some(p=>p.id===current.projectId);
  const {leads,error,isLoading,placed}=useProjectLeads(threads,parseSettings(values).assistantThreadId,eligible,projects);
  const lead=leads?.get(current.projectId);
  const local=useMemo(()=>threads.filter(t=>t.projectId===current.projectId &&
    !t.isHidden && !t.isArchived && t.archivedAt==null && !placed.has(t.id)),[threads,current.projectId,placed]);
  if(!eligible || error || isLoading || lead?.unavailable || lead?.thread.id!==current.id)return props.children;
  return <Queue key={current.id} {...props} threads={local}/>;
}

const label=(item:Destination)=>item.reason==="reply"?"Decision needed":
  item.reason==="suggestion"?"Suggested reply":
    item.thread.queuedWork==="failed" || item.thread.indicator==="queued-failed"?"Send failed":"Run failed";

// A reference is authored only by a click in the actual orchestrator pane.
// Never forward drafts, predicted text, permission payloads or message bodies.
export function stageReview(c:PluginComposerApi,owner:DraftOwner,item:Destination) {
  const {thread,reason}=item;
  if(!ownsDraft(c,owner) || c.isSubmitting || thread.projectId!==owner.projectId ||
    thread.id===owner.threadId || thread.isHidden || thread.isArchived || thread.archivedAt!=null ||
    c.draft.mentions.some(m=>m.kind==="thread" && m.threadId===thread.id) ||
    !["reply","suggestion","failed"].includes(reason))return false;
  const gap=c.text ? (c.text.endsWith("\n")?"\n":"\n\n") : "";
  c.insert([gap+"Review this thread ("+label(item)+") ",
    {kind:"thread",threadId:thread.id,projectId:thread.projectId,label:thread.displayTitle,from:0,to:0},
    ". Recommend a next step. Leave approvals and sending to me."],{at:"end"});
  return true;
}

function Queue({current,threads,projects,children,open}:Props) {
  const composer=useComposer();
  const [show,set]=useState(false);
  const [limit,more]=useState(8);
  const {muted}=useMutedThreads(threads);
  const drafts=useSidebarThreadDraftIds(threads);
  const chats=useMemo(()=>buildChats(threads,projects,{foldChildren:true}),[threads,projects]);
  const suggested=useSuggestedReplies(chats,null,muted,drafts,true,show);
  const rows=useMemo(()=>chatActivity(chats,muted,drafts,suggested).needs
    .filter(item=>item.thread.id!==current.id && item.reason!=="draft"),[chats,muted,drafts,suggested,current.id]);
  if(!rows.length)return children;
  const required=rows.filter(r=>r.reason!=="suggestion").length;
  const optional=rows.length-required;
  const scope=composer.scope;
  const owner=scope.kind==="thread" && scope.threadId===current.id && scope.projectId===current.projectId
    ? {...scope,key:composer.key}:undefined;
  const summary=[required>0 && required+" to review",optional>0 && optional+" suggested"].filter(Boolean).join(" · ");
  return <>
    <button className="sp-review-toggle" type="button" aria-expanded={show} onClick={()=>set(v=>!v)}>
      <strong>Orchestrator inbox</strong><span>{summary}</span>
      <Icon name={show?"ChevronUp":"ChevronDown"}/>
    </button>
    {show ? <div className="sp-thread-results sp-review-inbox">
      <small>{owner?"Open a thread to respond, or add a review request to this draft.":"Open a thread to respond."}</small>
      {rows.slice(0,limit).map(item=>{
        const {thread}=item;
        const staged=owner && composer.draft.mentions.some(m=>m.kind==="thread" && m.threadId===thread.id);
        return <div className="sp-review-item" key={thread.id}>
          <button type="button" onClick={()=>open(thread)}>
            <span className="sp-activity-copy">
              <strong dir="auto">{thread.displayTitle}</strong>
              <small>{label(item)}</small>
            </span>
          </button>
          {owner && <button type="button" aria-label={"Add "+thread.displayTitle+" to orchestrator draft"}
            disabled={staged || composer.isSubmitting} onClick={()=>{
              try { if(stageReview(composer,owner,item))return; }catch{/* editor closed */}
              toast.error("Check the orchestrator draft before continuing.");
            }}>{staged?"In draft":"Add to draft"}</button>}
        </div>;
      })}
      {limit<rows.length && <button type="button" onClick={()=>more(v=>v+8)}>Show more</button>}
    </div>:children}
  </>;
}
