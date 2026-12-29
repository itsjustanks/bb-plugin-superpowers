import { useMemo, useState } from "react";
import {
  experimental_THREAD_CONTEXT_SEGMENT_GROUPS as groups, experimental_useSidebarThreads, useBbNavigate,
  type ExperimentalThreadContextSegmentInput as Input, type ExperimentalThreadContextSegmentProps as Props,
  type ExperimentalThreadContextSegmentRegistration as Segment, type PluginSidebarProject as Project,
} from "@get-bb/plugin-sdk/app";
import { composerActivity } from "@/lib/device-toggle";
import { activityOrder, projectActivity, type ActivityRow } from "@/lib/thread-activity";
import { beforeOpen } from "@/lib/visits";
import { useDeviceToggle } from "./device-settings";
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
    return { ...snapshot, current, projectNames };
  }, [enabled,status,threads,projects,projectId,threadId]);
}

function Summary(props:Props) {
  const data = useActivity(props);
  if (!data) return null;
  const {rows, working, attention, waiting} = data;
  const total = rows.length + (rows.length === 1 ? " thread" : " threads");
  const needs = attention+(attention===1 ? " needs" : " need")+" attention";
  const states = [working && working+" working", attention && needs, waiting && waiting+" waiting"].filter(Boolean);
  const main = working ? "running" : attention ? "attention" : waiting ? "waiting" : null;
  const preview = main && !props.isExpanded && props.segments.length <= 1
    ? rows.find(row => row.kind === main && row.thread.id !== props.threadId)?.thread.displayTitle
    : null;
  const title = ["Project threads", total, ...states, preview].filter(Boolean).join(" · ");
  return <button type="button" className="sp-activity-peek" ref={props.toggleRef} onClick={props.onToggle}
    title={title} aria-label={title} aria-expanded={props.isExpanded}>
    <Icon name="Layers"/>
    <span>{main ? "Threads · "+states[0] : total}</span>
    {working>0 && attention>0 && <b>{attention}</b>}
    {preview && <span className="sp-activity-label">{preview}</span>}
    <Icon name={props.isExpanded ? "ChevronDown":"ChevronUp"}/>
  </button>;
}

const pageSize = 12;
function Results({rows,projectNames,threadId,open}:{
  rows:readonly ActivityRow[]; projectNames:ReadonlyMap<string,string>; threadId:string;
  open:(row:ActivityRow)=>void;
}) {
  const [limit,setLimit] = useState(pageSize);
  const [query,setQuery] = useState("");
  const matches = useMemo(()=>{
    const terms = query.toLocaleLowerCase().split(/[\s/]+/u).filter(Boolean);
    const matches = terms.length ? rows.filter(({thread,parent})=>{
      const text = [thread.displayTitle, parent?.displayTitle, projectNames.get(thread.projectId)]
        .join(" ").toLocaleLowerCase();
      return terms.every(term => text.includes(term));
    }) : [...rows];
    return matches.sort(activityOrder);
  },[rows,projectNames,query]);
  return <>
    {(rows.length>7 || query) && <input type="search" aria-label="Filter threads" autoComplete="off"
      placeholder="Find a thread" value={query} onChange={e=>{setQuery(e.currentTarget.value);setLimit(pageSize);}}/>}
    {!matches.length && <p>{query ? "No matching threads" : "No threads are working right now."}</p>}
    <div className="sp-thread-results">
      {matches.slice(0,limit).map(row=>{
        const {thread,kind,status,parent} = row;
        const here = thread.id === threadId;
        const agents = thread.activity.backgroundAgents;
        const subtitle = [here && "This thread", projectNames.get(thread.projectId),
          parent && "Under "+parent.displayTitle, agents>0 && agents+(agents===1?" background agent":" background agents")]
          .filter(Boolean).join(" · ");
        const title = [thread.displayTitle,subtitle,status].filter(Boolean).join(" · ");
        return <button key={thread.id} type="button" data-state={kind} title={title}
          aria-current={here?"page":undefined} onClick={()=>open(row)}>
          <i aria-hidden="true"/>
          <span><strong>{thread.displayTitle}</strong>{subtitle && <small>{subtitle}</small>}</span>
          <span>{status}</span>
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
  const [all,setAll] = useState(false);
  const data = useActivity(props);
  const nav = useBbNavigate();
  const projectNames = useMemo(() => {
    const labels = new Map(data?.projectNames);
    if (!all) labels.delete(props.projectId);
    return labels;
  }, [all,data,props.projectId]);
  if (!data) return null;
  const open = ({thread}:ActivityRow)=>{
    props.onToggle();
    if (thread.id===props.threadId) return;
    beforeOpen(thread);
    nav.toThread(thread.id);
  };
  return <section className="sp-thread-activity" aria-label="Thread activity" onKeyDown={e=>{
    if (e.key==="Escape" && !e.nativeEvent.isComposing) {
      e.stopPropagation();
      e.preventDefault();
      e.currentTarget.querySelector<HTMLElement>("[data-collapse]")?.focus({preventScroll:true});
      props.onToggle();
    }
  }}>
    <header>
      <button type="button" aria-pressed={!all} onClick={()=>setAll(false)} title="Project threads and their children">Related <span>{data.rows.length}</span></button>
      <button type="button" aria-pressed={all} onClick={()=>setAll(true)} title="Working threads across all projects">All working <span>{data.runningRows.length}</span></button>
      <button type="button" data-collapse aria-label="Close thread activity" ref={props.collapseRef} onClick={props.onToggle}><Icon name="X"/></button>
    </header>
    <Results key={all?"all":"related"} rows={all ? data.runningRows : data.rows}
      projectNames={projectNames} threadId={props.threadId} open={open}/>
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
