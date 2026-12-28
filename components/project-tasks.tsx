import { useEffect, useRef, useState } from "react";
import { useBbNavigate, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import type { ProjectTaskPage } from "@/lib/project-home";
import type { TaskRow } from "@/lib/task-contract";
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

export function ProjectTasks({projectId,more,workspace,onWriting,startNew=false,createTask,active=true}:{
  startNew?:boolean;createTask?:()=>void;active?:boolean;
  projectId:string;more?:()=>void;workspace?:TaskWorkspace;onWriting?:(open:boolean)=>void;
}) {
  const [state,show]=useState<Results>();
  const [busy,wait]=useState(true);
  const [form,edit]=useState<"new"|ProjectTask>();
  const requested=useRef<string | boolean>(startNew);
  const [saved,confirm]=useState<Entry>();
  const [notice,notify]=useState("");
  const opener=useRef<HTMLButtonElement|null>(null);
  function begin(button:HTMLButtonElement,next:"new"|ProjectTask) {
    opener.current=button;
    notify("");
    onWriting?.(true);
    edit(next);
  }
  function close(){
    onWriting?.(false);
    edit(undefined);
    requestAnimationFrame(()=>opener.current?.focus());
  }
  const [query,load]=useState<{page?:Page}>({});
  const [failure,fail]=useState<"off" | "unavailable">();
  const nav=useBbNavigate();
  const [filter,select]=useState("open");
  const previous=useRef<Results | undefined>(undefined);
  useEffect(()=>{
    const ctl=new AbortController();
    const page=query.page;
    wait(true);
    fail(undefined);
    if (!page) { previous.current=undefined;show(undefined); }
    void projectFetch({projectId,action:"tasks",page},ctl.signal).then(result=>{
      if (ctl.signal.aborted) return;
      if (page && (page.board!==result.board || JSON.stringify(result.boards)!==JSON.stringify(previous.current?.boards)))
        throw Error("Boards changed");
      const all=new Map((previous.current?.rows??[]).map(t=>[t.id,t]));
      for(const row of result.rows) if (result.board) all.set(row.id,{...row,board:result.board});
      previous.current={...result,rows:[...all.values()].sort((a,b)=>rank[a.status]-rank[b.status])};
      show(previous.current);
      // Consume the transition only against a fresh read. Rendering after
      // board creation can still see the previous (empty) board inventory.
      const wanted=requested.current;
      if (wanted && workspace && !page) {
        requested.current=false;
        if (typeof wanted==="string" && (result.boards.length!==1 || result.boards[0]?.id!==wanted)) {
          notify("The list of boards changed. Choose a board for the new task.");
        } else {
          onWriting?.(true);
          edit("new");
        }
      }
    }).catch(error=>{
      if(!ctl.signal.aborted){
        fail(error instanceof Error && error.message==="424" ? "off":"unavailable");
        show(undefined);
      }
    })
      .finally(()=>{if(!ctl.signal.aborted)wait(false);});
    return ()=>ctl.abort();
  },[query,projectId]);
  const tasks=state?.rows.filter(t=>filter==="all" || (t.status!=="done" && t.status!=="canceled"))??[];
  if(saved && state?.boards.some(b=>b.id===saved.board) && !state.rows.some(t=>t.id===saved.id))tasks.unshift(saved);
  const writing=workspace && state && form;
  return <section className="sp-pr-block" aria-label="Project tasks">
    {!writing && <div className="sp-pr-title"><h3>{more?"Open tasks":"Linked boards"}</h3>
      {more ? <button className="sp-pr-link" type="button" onClick={more}>All tasks <Icon name="ArrowRight"/></button> :
        <div className="sp-pr-actions">
          <select aria-label="Task filter" value={filter} disabled={!!form} onChange={e=>select(e.target.value)}>
            <option value="open">Open tasks</option><option value="all">All tasks</option></select>
          <button type="button" disabled={busy || !!form} aria-label="Refresh tasks" onClick={()=>{confirm(undefined);notify("");load({});}}><Icon name="ArrowReloadHorizontal"/></button>
        </div>}
    </div>}
    {more && createTask && state && <button className="sp-pr-link" type="button" onClick={createTask}>
      <Icon name="Plus"/>New task
    </button>}
    {workspace && state && <button type="button" className="sp-work-add" disabled={busy} hidden={!!form}
      onClick={e=>begin(e.currentTarget,"new")}><Icon name="Plus"/>{state.boards.length?"New task":"Create linked board"}</button>}
    {writing && state && workspace && (writing==="new"?
      <TaskForm active={active} workspace={workspace} projectId={projectId} boards={state.boards} close={close} created={(task,board)=>{
        if (board) requested.current=board;
        notify(task?task.key+" saved in BB Tasks.":"Board linked to this project.");
        onWriting?.(false);confirm(task);edit(undefined);load({});
      }}/>:
      <TaskReview active={active} key={writing.id} workspace={workspace} projectId={projectId} task={writing} close={close}/>)}
    {notice && <p role="status">{notice}</p>}
    {busy && !state && <p role="status">Checking linked boards…</p>}
    {failure==="off" && <p>Enable Tasks in BB’s plugin settings to see linked boards.{" "}
      <button type="button" className="sp-pr-link" onClick={()=>nav.experimental_toSettings({section:"plugins"})}>Open Plugins</button></p>}
    {failure==="unavailable" && <p role="alert">Couldn’t read the linked boards. <button type="button" className="sp-pr-link"
      onClick={()=>load({})}>Try again</button></p>}
    {state && !state.boards.length && !writing && <p>Your first task needs a linked BB Tasks board. Create one here or link an existing board in BB Tasks.</p>}
    {state && state.boards.length>0 && !writing && !tasks.length && <p>{state.next ? "No matching tasks in these results yet." :
      filter==="open" ? "No open tasks on the linked boards." : "No tasks on the linked boards yet."}</p>}
    {!!tasks.length && <ul className="sp-pr-tasks" hidden={!!writing}>{(more ? tasks.slice(0,4) : tasks).map(task=>
      <li key={task.id}><TaskLink task={task}>
        <span className="sp-pr-mark" data-state={task.status} aria-hidden="true"/>
        <span><strong>{task.title || task.key}</strong>
          <small>{task.key} · {states[task.status]}{state && state.boards.length>1 &&
            " · "+state.boards.find(b=>b.id===task.board)?.name}</small></span><Icon name="ArrowUpRight"/>
      </TaskLink>
        {workspace && task.status!=="done" && task.status!=="canceled" &&
          <button type="button" className="sp-pr-icon" title="Review in a new subthread"
            aria-label={"Review subthread for "+task.key} disabled={busy} onClick={e=>begin(e.currentTarget,task)}>
            <Icon name="GitBranch"/><span>Delegate</span>
          </button>}</li>)}</ul>}
    {state?.next && !form && (!more || tasks.length<4) && <button type="button" className="sp-pr-link" disabled={busy}
      onClick={()=>load({page:state.next!})}>{busy?"Loading…":"Load more tasks"}</button>}
    {state?.next && more && tasks.length>=4 && <small>Showing a preview of linked tasks.</small>}
    {state && (!more || !state.boards.length) ? <TaskLink>Open BB Tasks <Icon name="ArrowUpRight"/></TaskLink> : null}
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
