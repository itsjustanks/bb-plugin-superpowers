import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { activityDuration, activityKind, liveStatus, parentOf } from "@/lib/thread-activity";
import { providerLabel } from "@/lib/provider-sessions";
import type { FollowUp } from "@/lib/chat-activity";
import { useFinishedThreads } from "@/hooks/use-finished-threads";
import { longRun, ThreadHealth } from "./thread-health";
import { useNow } from "@/hooks/use-now";
import { useT } from "./chat-context";
import { ThreadDetails, previewKey } from "./thread-peek";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";
import "./activity-sheet.css";

type Source = {
  threads:readonly Thread[];
  followUps?:ReadonlyMap<string,FollowUp>;
  centre?:boolean;
  projects?:ReadonlyMap<string,string>;
  onOpen:(id:string,split:boolean)=>void;
};
const sections=["attention","running","waiting","finished","optional","quiet"] as const;
const labels={
  attention:"status.waiting", running:"status.working", waiting:"pulse.wait", finished:"pulse.done",
  optional:"focus.followUps", quiet:"pulse.other",
} as const;
const laneWindow=30 * 60_000;
const filters=["live","attention","running","waiting","finished","all"] as const;
type Filter=typeof filters[number];
const visible=(t:Thread)=>!t.isHidden && !t.isArchived && t.archivedAt==null;

const empty:readonly Thread[]=[];
export function ActivityRows({threads,followUps,onOpen,projects,centre=false}:Source) {
  const t=useT();
  const now=useNow(30_000);
  const {done,checking}=useFinishedThreads(centre?threads:empty,now);
  const [lanes,setLanes]=useState(false);
  const timing=centre && lanes;
  const [filter,select]=useState<Filter>("live");
  const [query,search]=useState("");
  const [limit,show]=useState(30);
  const [expanded,toggle]=useState<string|null>(null);
  const matches=useMemo(()=>{
    const terms=query.trim().toLocaleLowerCase().split(/\s+/);
    const byId=centre ? new Map(threads.filter(visible).map(thread=>[thread.id,thread])) : null;
    const seen=new Set<string>();
    return threads.flatMap(thread=>{
      if(!visible(thread) || seen.has(thread.id))return [];
      seen.add(thread.id);
      const status=liveStatus(thread);
      const kind=activityKind(status);
      const follow=kind==="quiet" && followUps?.get(thread.id);
      const complete=kind==="quiet" && (centre ? done.has(thread.id) : thread.indicator==="unread-success");
      const detail=follow ? t(follow==="draft"?"row.draft":"focus.suggestion")
        : complete ? t("status.done") : status==="Needs input" ? t("status.waitingReply") :
        status==="Queue failed" ? t("status.sendFailed") : status==="Error" ? t("status.error") : status;
      const group:typeof sections[number]=kind!=="quiet" ? kind : complete ? "finished" : follow ? "optional" : "quiet";
      const project=projects?.get(thread.projectId);
      const provider=providerLabel(thread.providerId);
      const parent=byId?.get(parentOf(thread)??"");
      const haystack=[project,thread.displayTitle,provider,detail,parent?.displayTitle].join(" ").toLocaleLowerCase();
      if(!terms.every(term=>haystack.includes(term)))return [];
      return [{thread,status,detail,group,provider,project,parent}];
    }).sort((a,b)=>sections.indexOf(a.group)-sections.indexOf(b.group) ||
      b.thread.experimental_statusChangedAt-a.thread.experimental_statusChangedAt || a.thread.id.localeCompare(b.thread.id));
  },[threads,query,followUps,projects,t,done,centre]);
  const rows=!centre || filter==="all" ? matches : matches.filter(row=>filter==="live" ?
    row.group!=="quiet" && row.group!=="optional" : row.group===filter);
  const choose=(tab:Filter)=>{select(tab);show(30);toggle(null);};
  const options=filters.map(value=>({
    value, label:t(value==="live"?"pulse.overview":value==="all"?"focus.allChats":value==="finished"?"status.done":labels[value]),
    count:value==="live" || value==="all" ? null : matches.filter(r=>r.group===value).length,
  }));
  return <div className="sp-pulse">
    <div className="sp-pulse-toolbar">
      <label className="sp-pulse-search"><Icon name="Search"/>
        <input type="search" aria-label={t("pulse.search")} placeholder={t(centre?"pulse.find":"pulse.search")} value={query}
          onChange={e=>{search(e.target.value);show(30);toggle(null);}}/>
      </label>
      {centre && <div className="sp-pulse-mode" role="group" aria-label={t("pulse.view")}>
        <button type="button" aria-pressed={!timing} onClick={()=>setLanes(false)}>{t("pulse.inbox")}</button>
        <button type="button" aria-pressed={timing} onClick={()=>setLanes(true)}>{t("pulse.lanes")}</button>
      </div>}
    </div>
    {centre && <div className="sp-pulse-filters" role="group" aria-label={t("pulse.filter")}>
      {options.map(({value,label,count})=>
        <button key={value} type="button" aria-pressed={filter===value} onClick={()=>choose(value)}>
          {label}{count!==null && <small>{count}</small>}
        </button>)}
      <label className="sp-pulse-picker">
        {options.find(o=>o.value===filter)?.label}<Icon name="ChevronDown"/>
        <select value={filter} aria-label={t("pulse.filter")} onChange={e=>{
          const found=options.find(o=>o.value===e.target.value);
          if(found)choose(found.value);
        }}>
          {options.map(({value,label,count})=><option key={value} value={value}>
            {label}{count!==null?" · "+count:""}
          </option>)}
        </select>
      </label>
      <span className="sp-pulse-total">{t("project.threads",{count:rows.length})}</span>
    </div>}
    {timing && rows.length>0 && <div className="sp-lane-key">
      <span>{t("pulse.elapsed")}</span><span>{t("pulse.now")}</span>
    </div>}
    <div className="sp-pulse-rows" data-timing={timing || undefined} key={filter+query}>
      {!rows.length && <p role="status">{checking?t("peek.loading"):t("pulse.none")}</p>}
      {rows.slice(0,limit).map(({thread,status,group,detail,provider,project,parent},i)=>{
        const open=expanded===thread.id;
        const elapsed=activityDuration({thread,status},now);
        // Only a confirmed active turn has an attributable start time.
        // Unknown starts get a state marker, never a made-up duration.
        const span=elapsed ? Math.min(100,(now-thread.experimental_statusChangedAt)/laneWindow*100) : 0;
        return <div key={thread.id} data-group={group}>
          {rows[i-1]?.group!==group && <h3>{t(!centre && group==="finished"?"status.done":labels[group])} <span>{rows.filter(row=>row.group===group).length}</span></h3>}
          <div className="sp-pulse-row" data-open={open || undefined}>
            <button type="button" onClick={e=>onOpen(thread.id,e.ctrlKey || e.metaKey)}>
              <i aria-hidden="true"/>
              <span className="sp-pulse-copy"><strong dir="auto">{thread.displayTitle}</strong>
                <small>{[longRun(thread,now)?t("pulse.long"):detail,parent?.displayTitle,project,provider].filter(Boolean).join(" · ")}</small>
              </span>
              {elapsed ? <time>{elapsed}</time> : centre && group==="attention" &&
                <b className="sp-pulse-review">{t("pulse.review")}</b>}
              {timing && <span className="sp-lane-track" aria-hidden="true">
                {elapsed && <span style={{width:span+"%"}}/>}
              </span>}
            </button>
            <button type="button" aria-label={t("peek.preview",{title:thread.displayTitle})} aria-expanded={open}
              onClick={()=>toggle(open?null:thread.id)}><Icon name={open?"ChevronDown":"ChevronRight"}/></button>
          </div>
          {open && <div className="sp-pulse-detail" key={previewKey(thread)}>
            {parent && <button type="button" className="sp-pulse-parent"
              onClick={e=>onOpen(parent.id,e.ctrlKey || e.metaKey)}>
              <Icon name="GitBranch"/>{t("pulse.parent")} <bdi>{parent.displayTitle}</bdi>
            </button>}
            <ThreadDetails thread={thread}/>
            <ThreadHealth thread={thread} now={now}/>
          </div>}
        </div>;
      })}
      {limit<rows.length && <button className="sp-pulse-more" type="button" onClick={()=>show(limit+30)}>{t("list.loadMore")}</button>}
    </div>
  </div>;
}

export function ActivitySheet({title,subtitle,children,badge,...source}:Source & {
  title:string;subtitle:string;children:ReactNode;badge?:boolean;
}) {
  const t=useT();
  // A compact Dialog keeps a drawer portal mounted even when closed. Only
  // mount the selected project and allow its exit animation to finish.
  const [visible,set]=useState<boolean>();
  useEffect(()=>{
    if(visible!==false)return;
    const timer=setTimeout(()=>set(undefined),400);
    return ()=>clearTimeout(timer);
  },[visible]);
  const button=useRef<HTMLButtonElement>(null);
  const returning=useRef(false);
  return <>
    <button type="button" className={badge===undefined?"sp-pulse-launch":"sp-pulse-count"}
      ref={button} data-unread={badge || undefined} title={title+" · "+subtitle}
      aria-label={title+" · "+subtitle} aria-haspopup="dialog" aria-expanded={!!visible}
      onClick={()=>{returning.current=true;set(true);}}>{children}</button>
    {visible!==undefined && <Dialog open={visible} onOpenChange={set}>
      <DialogContent hideCloseButton className="sp-pulse-sheet gap-0 p-0" onCloseAutoFocus={e=>e.preventDefault()}
        onAfterCloseAutoFocus={()=>{if(returning.current)button.current?.focus({preventScroll:true});}}>
        <div className="sp-pulse-head"><DialogTitle>{title}</DialogTitle>
          <DialogDescription>{subtitle}</DialogDescription>
          <DialogClose className="sp-pulse-close" type="button" aria-label={t("pulse.close")}><Icon name="X"/></DialogClose>
        </div>
        {visible && <ActivityRows {...source} onOpen={(id,split)=>{
          returning.current=false;set(false);source.onOpen(id,split);
        }}/> }
      </DialogContent>
    </Dialog>}
  </>;
}
