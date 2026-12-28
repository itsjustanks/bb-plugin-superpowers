import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import type { ProjectTaskPage } from "@/lib/project-home";
import { taskStatus, type TaskRow } from "@/lib/task-contract";
import { TaskBody } from "./chat-tasks";
import { TaskLink } from "./task-link";
import { ProjectChatOptions } from "./project-chat-options";
import { TaskForm, TaskReview, type ProjectTask, type TaskWorkspace } from "./project-work";
import { projectFetch } from "./project-requests";
import { Icon } from "./ui/icon";

const states = {
  backlog:"Backlog", todo:"To do", in_progress:"In progress", in_review:"In review", done:"Done", canceled:"Canceled",
};
const rank = { in_progress:0, in_review:1, todo:2, backlog:3, done:4, canceled:5 };
type Entry=TaskRow & {board:string};
type Results={ rows:Entry[]; boards:ProjectTaskPage["boards"]; next:ProjectTaskPage["next"] };
type Page=NonNullable<ProjectTaskPage["next"]>;

type TaskProps={
  startNew?:boolean;createTask?:()=>void;active?:boolean;
  projectId:string;more?:()=>void;workspace?:TaskWorkspace;onWriting?:(open:boolean)=>void;
};

export function ProjectTasks(props:TaskProps) {
  return <TaskPane key={props.projectId} {...props}/>;
}

const openStatus=(status:Entry["status"])=>status!=="done" && status!=="canceled";

function TaskPane({projectId,more,workspace,onWriting,startNew=false,createTask,active=true}:TaskProps) {
  const [state,show]=useState<Results>();
  const [busy,wait]=useState(true);
  const [form,edit]=useState<"new"|ProjectTask|undefined>(startNew && workspace?"new":undefined);
  const [saved,confirm]=useState<Entry>();
  const [notice,notify]=useState("");
  const opener=useRef<HTMLButtonElement|null>(null);
  const add=useRef<HTMLButtonElement>(null);
  const [query,load]=useState<{page?:Page}>({});
  const [failure,fail]=useState<"off" | "unavailable">();
  const nav=useBbNavigate();
  const [filter,select]=useState("open");
  const [boardView,switchView]=useState(false);
  const previous=useRef<Results | undefined>(undefined);
  const completed=useRef<typeof query | undefined>(undefined);
  const writing=workspace && form;
  useLayoutEffect(()=>{onWriting?.(!!writing);},[writing,onWriting]);

  function begin(button:HTMLButtonElement,next:"new"|ProjectTask) {
    opener.current=button;
    notify("");
    edit(next);
  }
  function close(){
    edit(undefined);
    requestAnimationFrame(()=> (opener.current?.isConnected?opener.current:add.current)?.focus());
  }
  function refresh(){
    confirm(undefined);notify("");show(undefined);wait(true);load({});
  }
  useEffect(()=>{
    if(!active || completed.current===query)return;
    const ctl=new AbortController();
    const page=query.page;
    wait(true);
    fail(undefined);
    if (!page) { previous.current=undefined;show(undefined); }
    void projectFetch({projectId,action:"tasks",page},ctl.signal).then(result=>{
      if (ctl.signal.aborted) return;
      const ids=new Set(result.boards.map(b=>b.id));
      if(ids.size!==result.boards.length || result.board!==(page?.board??result.boards[0]?.id??null) ||
        (!result.board && result.rows.length) || (result.next && !ids.has(result.next.board)) ||
        (page && JSON.stringify(result.boards)!==JSON.stringify(previous.current?.boards)))throw Error("Boards changed");
      const all=new Map((previous.current?.rows??[]).map(t=>[t.id,t]));
      for(const row of result.rows) if (result.board) all.set(row.id,{...row,board:result.board});
      previous.current={...result,rows:[...all.values()].sort((a,b)=>rank[a.status]-rank[b.status])};
      completed.current=query;
      show(previous.current);
    }).catch(error=>{
      if(!ctl.signal.aborted){
        fail(error instanceof Error && error.message==="424" ? "off":"unavailable");
        show(undefined);
      }
    }).finally(()=>{if(!ctl.signal.aborted)wait(false);});
    return ()=>ctl.abort();
  },[query,projectId,active]);

  const single=state?.boards.length===1;
  const heading=single?state.boards[0]!.name || "Linked board":state?.boards.length?"Linked boards":"Tasks";
  const tasks=state?.rows.filter(t=>filter==="all" || openStatus(t.status))??[];
  if(saved && state?.boards.some(b=>b.id===saved.board) && !state.rows.some(t=>t.id===saved.id))tasks.unshift(saved);
  function item(task:Entry){
    const board=state && state.boards.length>1 && state.boards.find(b=>b.id===task.board)?.name;
    return <li key={task.id}><TaskLink task={task}>
      {!boardView && <span className="sp-pr-mark" data-state={task.status} aria-hidden="true"/>}
      <span><strong>{task.title || task.key}</strong>
        <small>{task.key}{!boardView && " · "+states[task.status]}{board && " · "+board}</small></span><Icon name="ArrowUpRight"/>
    </TaskLink>
      {workspace && openStatus(task.status) &&
        <button type="button" className="sp-pr-icon" title="Review in a new subthread"
          aria-label={"Review subthread for "+task.key} disabled={busy || !active} onClick={e=>begin(e.currentTarget,task)}>
          <Icon name="GitBranch"/><span>Delegate</span>
        </button>}</li>;
  }
  return <section className="sp-pr-block sp-task-pane" aria-label="Project tasks">
    {!writing && <div className="sp-pr-title sp-task-heading"><h3>{more?"Open tasks":heading}</h3>
      {more ? <button className="sp-pr-link" type="button" onClick={more}>All tasks <Icon name="ArrowRight"/></button> :
        <div className="sp-pr-actions">
          <select aria-label="Task filter" value={filter} onChange={e=>select(e.target.value)}>
            <option value="open">Open tasks</option><option value="all">All tasks</option></select>
          <button type="button" disabled={busy} aria-label="Refresh tasks" onClick={refresh}><Icon name="ArrowReloadHorizontal"/></button>
        </div>}
    </div>}
    {more && createTask && state && <button className="sp-pr-link" type="button" onClick={createTask}>
      <Icon name="Plus"/>New task
    </button>}
    {workspace && <div className="sp-task-toolbar" hidden={!!writing}>
      <div role="group" aria-label="Task view">
        <button type="button" aria-pressed={!boardView} onClick={()=>switchView(false)}>List</button>
        <button type="button" aria-pressed={boardView} onClick={()=>switchView(true)}>Board</button>
      </div>
      <button ref={add} type="button" className="sp-work-add" disabled={!active || !!failure || (busy && !!state)}
        onClick={e=>begin(e.currentTarget,"new")}><Icon name="Plus"/>New task</button>
    </div>}
    {writing && workspace && (writing==="new"?
      <TaskForm active={active} workspace={workspace} projectId={projectId} boards={busy?undefined:state?.boards}
        close={close} refresh={refresh} created={task=>{
          notify(task.key+" saved in BB Tasks.");
          confirm(task);edit(undefined);load({});
        }}/>:
      <TaskReview active={active} key={writing.id} workspace={workspace} projectId={projectId} task={writing} close={close}/>)}
    {notice && <p role="status">{notice}</p>}
    {busy && !state && <p role="status">Checking linked boards…</p>}
    {failure==="off" && <p>Enable Tasks in BB’s plugin settings to see linked boards.{" "}
      <button type="button" className="sp-pr-link" onClick={()=>nav.experimental_toSettings({section:"plugins"})}>Open Plugins</button></p>}
    {failure==="unavailable" && <p role="alert">Couldn’t read the linked boards. <button type="button" className="sp-pr-link"
      onClick={refresh}>Try again</button></p>}
    {state && !state.boards.length && !writing && <p>Save your first task to create a linked board, or link an existing board in BB Tasks.</p>}
    {state && state.boards.length>0 && !writing && !more && <div className="sp-task-summary">
      <small role="status">{tasks.length} {filter==="open"?"open ":""}{tasks.length===1?"task":"tasks"} loaded{state.next?" · More available":""}</small>
      <small>Open a task in BB Tasks to change its status.</small>
    </div>}
    {state && state.boards.length>0 && !writing && !boardView && !tasks.length && <p>{state.next ? "No matching tasks in these results yet." :
      filter==="open" ? (single?"No open tasks on this board.":"No open tasks on the linked boards.") :
      single?"No tasks on this board yet.":"No tasks on the linked boards yet."}</p>}
    {boardView && state?.boards.length?<div className="sp-task-board" hidden={!!writing}>
      {taskStatus.options.filter(status=>filter==="all" || openStatus(status)).map(status=>{
        const rows=tasks.filter(t=>t.status===status);
        return <section key={status} aria-label={states[status]}>
          <h4><span className="sp-pr-mark" data-state={status} aria-hidden="true"/>{states[status]} <span>{rows.length}</span></h4>
          {rows.length>0 && <ul>{rows.map(item)}</ul>}
        </section>;
      })}
    </div>:!!tasks.length && <ul className="sp-pr-tasks" hidden={!!writing}>{(more ? tasks.slice(0,4) : tasks).map(item)}</ul>}
    {state?.next && !form && (!more || tasks.length<4) && <button type="button" className="sp-pr-link" disabled={busy}
      onClick={()=>load({page:state.next!})}>{busy?"Loading…":"Load more tasks"}</button>}
    {state?.next && more && tasks.length>=4 && <small>Showing a preview of linked tasks.</small>}
    {state && !writing && (!more || !state.boards.length) ? <TaskLink>Open BB Tasks <Icon name="ArrowUpRight"/></TaskLink> : null}
  </section>;
}

export function ProjectChecklist({threads,initial}:{threads:Thread[];initial?:string}) {
  const [chosen,choose]=useState(initial??"");
  const thread=threads.find(t=>t.id===chosen);
  if(!threads.length)return null;
  return <section className="sp-pr-block">
    <h3>Chat checklists</h3>
    <p>Inspect a chat’s current plan and its links to BB Tasks.</p>
    <select aria-label="Chat checklist" value={thread?.id??""} onChange={e=>choose(e.target.value)}>
      <ProjectChatOptions threads={threads}/>
    </select>
    {thread && <TaskBody key={thread.id} threadId={thread.id} projectId={thread.projectId}
      chatLabel={thread.displayTitle} active={thread.status==="active"}/>}
  </section>;
}
