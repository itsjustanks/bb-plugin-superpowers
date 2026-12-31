import { useMemo, useState } from "react";
import {
  experimental_THREAD_CONTEXT_SEGMENT_GROUPS as groups, experimental_useSidebarThreads, useBbNavigate,
  type ExperimentalThreadContextSegmentInput as Input, type ExperimentalThreadContextSegmentProps as Props,
  type ExperimentalThreadContextSegmentRegistration as Segment, type PluginSidebarProject as Project,
} from "@get-bb/plugin-sdk/app";
import { composerActivity } from "@/lib/device-toggle";
import { useNow } from "@/hooks/use-now";
import { providerLabel } from "@/lib/provider-sessions";
import { conciseUpdate } from "@/lib/work-so-far";
import { activityDetails, activityDuration, activityOrder, featuredActivity, projectActivity, type ActivityRow } from "@/lib/thread-activity";
import { beforeOpen } from "@/lib/visits";
import { useDeviceToggle } from "./device-settings";
import { useDisplayedStep } from "./sidebar-run";
import { useTaskPlan } from "./chat-tasks";
import { AgentRun } from "./agent-run";
import { runIndex, size } from "@/lib/agent-runs";
import { OrchestratorReview } from "./orchestrator-review";
import { Icon } from "./ui/icon";
import "./thread-activity.css";

function useActivity({projectId,threadId}:Input) {
  const enabled = useDeviceToggle(composerActivity);
  const options = useMemo(() => ({
    experimental_enabled:enabled, experimental_lifecycles:["active"] as const,
  }), [enabled]);
  const {status,threads,projects} = experimental_useSidebarThreads(options);
  return useMemo(() => {
    if (!enabled || status !== "ready") return null;
    const projectNames = names(projects);
    const snapshot = projectActivity(projectId, threads, new Set(projectNames.keys()));
    const current = snapshot.rows.find(row => row.thread.id === threadId);
    if (current?.thread.projectId !== projectId) return null;
    return { ...snapshot, current, projectNames, threads, projects };
  }, [enabled,status,threads,projects,projectId,threadId]);
}

function StatusMark({kind}: Pick<ActivityRow,"kind">) {
  return <span className="sp-activity-mark" data-kind={kind} aria-hidden="true">
    {kind === "attention" && "!"}
  </span>;
}

function ActivityLabel({kind, label, text}: Pick<ActivityRow,"kind"> & {label:string; text:string}) {
  return <>
    <StatusMark kind={kind}/>
    <span className="sp-activity-verb">{label}</span>{" "}
    <strong title={text} dir="auto">{text}</strong>
  </>;
}

function Preview({row}: {row: ActivityRow}) {
  const {backgroundAgents,backgroundCommands} = row.thread.activity;
  let label: string = row.status;
  if (row.status === "Working") label = "Working on";
  if (row.status === "Background agent") label = backgroundAgents>1 ? backgroundAgents+" agents on" : "Agent on";
  if (row.status === "Background command") label = backgroundCommands>1 ? backgroundCommands+" commands in" : "Command in";
  return <ActivityLabel kind={row.kind} label={label} text={row.thread.displayTitle}/>;
}

// This composer only watches the open chat’s plan. The observer pauses
// reads in hidden panes. Sidebar previews have separate one-off reads.
function CurrentStep({row, fallback}: {row: ActivityRow; fallback: ActivityRow}) {
  const {root, plan, visible} = useTaskPlan<HTMLSpanElement>({
    threadId:row.thread.id, projectId:row.thread.projectId,
  }, true, 0, 30_000);
  const step = visible && typeof plan === "object" && plan.live
    ? plan.steps.find(s=>s.status === "active" || s.status === "blocked") : null;
  const text = step && conciseUpdate(step.text, 140);
  const blocked = step?.status === "blocked";
  useDisplayedStep(row.thread, text, blocked);
  return <span className="sp-activity-line" ref={root} data-step={text ? true : undefined}>
    {text && typeof plan === "object" ? <>
      <ActivityLabel kind={blocked ? "attention" : "running"} label={blocked ? "Blocked" : "Now"} text={text}/>{" "}
      {/* BB already renders its own progress row for provider plans. */}
      {plan.source === "reported" && plan.total > 1 && <span className="sp-activity-fraction" title={plan.completed+" of "+plan.total+" steps complete"}>
        {plan.completed}/{plan.total}<span className="sr-only"> steps complete</span>
      </span>}
    </> : <Preview row={fallback}/>}
  </span>;
}

function Summary(props:Props) {
  const data = useActivity(props);
  if (!data) return null;
  const {rows, working, attention, waiting, current} = data;
  const total = rows.length + (rows.length === 1 ? " thread" : " threads");
  const needs = attention+(attention===1 ? " needs" : " need")+" attention";
  const states = [working && working+" working", attention && needs, waiting && waiting+" waiting"].filter(Boolean);
  const featured = featuredActivity(rows,props.threadId);
  const compact = props.segments.length > 1 && !props.isExpanded;
  const title = ["Project threads", total, ...states].join(" · ");
  const currentPlan = current.status === "Working" && current.thread.status === "active";
  const more = (working || attention || waiting)-1;
  let content;
  if (!featured || compact) {
    content = <span className="sp-activity-line" aria-hidden="true">
      {featured ? <StatusMark kind={featured.kind}/> : <Icon name="Layers"/>}
      <span className="sp-activity-verb">{states[0] || total}</span>
    </span>;
  } else if (currentPlan) {
    content = <CurrentStep key={JSON.stringify([props.projectId,props.threadId,current.thread.experimental_statusChangedAt])}
      row={current} fallback={featured}/>;
  } else {
    content = <span className="sp-activity-line"><Preview row={featured}/></span>;
  }
  return <button type="button" className="sp-activity-peek" ref={props.toggleRef} onClick={props.onToggle}
    data-sp-activity-solo={props.segments.length === 1 || undefined} title={title} aria-expanded={props.isExpanded}>
    <span className="sr-only">{title}{featured && !compact && " ·"}</span>{" "}
    {content}
    {!compact && more>0 && <span className="sp-activity-more" aria-hidden="true">+{more}</span>}
    {working>0 && attention>0 && <span className="sp-activity-alert" aria-hidden="true" title={needs}>
      <StatusMark kind="attention"/>{attention}
    </span>}
    <Icon name={props.isExpanded ? "ChevronDown":"ChevronUp"}/>
  </button>;
}

const pageSize = 12;
function Results({rows,projectNames,threadId,open}:{
  rows:readonly ActivityRow[]; projectNames:ReadonlyMap<string,string>; threadId:string;
  open:(row:ActivityRow)=>void;
}) {
  const now = useNow(30_000);
  const [limit,setLimit] = useState(pageSize);
  const [query,setQuery] = useState("");
  const matches = useMemo(()=>{
    const terms = query.toLocaleLowerCase().split(/[\s/]+/u).filter(Boolean);
    const matches = terms.length ? rows.filter(({thread,parent})=>{
      const text = [thread.displayTitle, parent?.displayTitle, projectNames.get(thread.projectId),
        providerLabel(thread.providerId)]
        .join(" ").toLocaleLowerCase();
      return terms.every(term => text.includes(term));
    }) : [...rows];
    return matches.sort(activityOrder);
  },[rows,projectNames,query]);
  return <>
    {(rows.length>7 || query) && <label className="sp-activity-search">
      <Icon name="Search"/>
      <input type="search" aria-label="Filter threads" autoComplete="off"
      placeholder="Find a thread or provider" value={query} onChange={e=>{setQuery(e.currentTarget.value);setLimit(pageSize);}}/></label>}
    {!matches.length && <p>{query ? "No matching threads" : "No threads are working right now."}</p>}
    <div className="sp-thread-results">
      {matches.slice(0,limit).map(row=>{
        const {thread,kind,status,parent} = row;
        const here = thread.id === threadId;
        const duration = activityDuration(row, now);
        const provider = providerLabel(thread.providerId);
        const subtitle = [here && "This thread", projectNames.get(thread.projectId),
          ...activityDetails(row), parent && "Under "+parent.displayTitle, provider]
          .filter(Boolean).join(" · ");
        const title = [thread.displayTitle,subtitle,status,duration].filter(Boolean).join(" · ");
        return <button key={thread.id} type="button" data-state={kind} title={title}
          aria-current={here?"page":undefined} onClick={()=>open(row)}>
          <StatusMark kind={kind}/>
          <span className="sp-activity-copy">
            <strong dir="auto">{thread.displayTitle}</strong>{" "}
            <small>{subtitle}</small>
          </span>
          {" "}<span className="sp-activity-status">
            <span>{status}</span>{" "}
            {duration && <small>{duration}</small>}
          </span>
        </button>;
      })}
      {limit<matches.length && <button type="button" onClick={()=>setLimit(n=>n+pageSize)}>Show more threads</button>}
    </div>
  </>;
}

function names(projects:readonly Project[]) {
  return new Map(projects.map(p=>[p.id,p.isPersonal?"Personal":p.name]));
}

function Expanded(props:Props) {
  const [view,setView] = useState<"related"|"all"|"run">("related");
  const all=view==="all";
  const data = useActivity(props);
  const nav = useBbNavigate();
  const projectNames = useMemo(() => {
    const labels = new Map(data?.projectNames);
    if (!all) labels.delete(props.projectId);
    return labels;
  }, [all,data,props.projectId]);
  const root=useMemo(()=>{
    if(!data) return;
    const {nodes}=runIndex(data.rows);
    let branch=nodes.get(props.threadId);
    // projectActivity only returns rooted chains. Stop at the boundary
    // of the current project view even when the parent exists elsewhere.
    while(branch?.parent && nodes.has(branch.parent.id)) branch=nodes.get(branch.parent.id);
    return branch?.children.length ? branch : undefined;
  },[data,props.threadId]);
  const run=view==="run" && root;
  if (!data) return null;
  const jump = (thread:ActivityRow["thread"])=>{
    props.onToggle();
    if (thread.id===props.threadId) return;
    beforeOpen(thread);
    nav.toThread(thread.id);
  };
  const results=<Results key={all?"all":"related"} rows={all ? data.runningRows : data.rows}
    projectNames={projectNames} threadId={props.threadId} open={({thread})=>jump(thread)}/>;
  return <section className="sp-thread-activity" aria-label="Thread activity" onKeyDown={e=>{
    if (e.key==="Escape" && !e.nativeEvent.isComposing) {
      e.stopPropagation();
      e.preventDefault();
      e.currentTarget.querySelector<HTMLElement>("[data-collapse]")?.focus({preventScroll:true});
      props.onToggle();
    }
  }}>
    <header>
      <button type="button" aria-pressed={!all && !run} onClick={()=>setView("related")} title="Project threads and their children">Related <span>{data.rows.length}</span></button>
      {root && <button type="button" aria-pressed={!!run} onClick={()=>setView("run")}
        title="Follow this thread and its workers">Run <span>{size(root.below)}</span></button>}
      <button type="button" aria-pressed={all} onClick={()=>setView("all")} title="Working threads across all projects">All working <span>{data.runningRows.length}</span></button>
      <button type="button" data-collapse aria-label="Close thread activity" ref={props.collapseRef} onClick={props.onToggle}><Icon name="X"/></button>
    </header>
    {run ? <div className="sp-run-window" key={run.thread.id}>
      <AgentRun root={run} current={props.threadId} names={projectNames} open={jump}/>
    </div> : all ? results : <OrchestratorReview current={data.current.thread} threads={data.threads}
      projects={data.projects} open={jump}>{results}</OrchestratorReview>}
  </section>;
}

export const threadActivity:Segment = {
  id:"thread-activity", title:"Thread activity", group:groups.thread, order:20,
  useVisible(input) {
    const data = useActivity(input);
    return !!data && (data.rows.length>1 || data.current.thread.activity.backgroundAgents>0 || data.runningRows.length>data.working);
  },
  summary:Summary,
  details:props=>props.isExpanded ? <Expanded key={JSON.stringify([props.projectId,props.threadId])} {...props}/> : null,
};
