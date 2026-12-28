import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  experimental_ProviderModelPicker as ModelPicker, useBbNavigate, type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { PROJECT_WORK, workReply, type WorkRequest, type WorkReply, type WorkReview, type WorkRecovery } from "@/lib/project-work";
import type { ProjectTaskPage } from "@/lib/project-home";
import type { TaskRow } from "@/lib/task-contract";
import { ProjectChatOptions } from "./project-chat-options";
import { TaskLink } from "./task-link";
import { Icon } from "./ui/icon";

export type TaskWorkspace={name:string;parents:Thread[];initial?:string};
export type ProjectTask=TaskRow & {board:string};
type Boards=ProjectTaskPage["boards"];
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join("");
export async function requestProjectWork<T extends WorkRequest>(cmd:T,signal?:AbortSignal){
  const response=await fetch("/api/v1/plugins/superpowers/http"+PROJECT_WORK,{
    method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal,
    headers:{"Content-Type":"application/json"},body:JSON.stringify(cmd),
  });
  if(!response.ok)throw Error(String(response.status));
  const result=workReply.parse(await response.json());
  if(result.action!==cmd.action || result.projectId!==cmd.projectId ||
    ("board" in cmd && (!("board" in result) || result.board!==cmd.board)) ||
    ("taskId" in cmd && (!("taskId" in result) || result.taskId!==cmd.taskId)) ||
    ("parentId" in cmd && (!("parentId" in result) || result.parentId!==cmd.parentId)) ||
    ("childId" in result && result.childId===result.parentId) ||
    (result.action==="review" && ("task" in result ? result.task.id!==result.taskId : result.existing===result.parentId)))throw Error();
  return result as Extract<WorkReply,{action:T["action"]}>;
}

export function useMounted() {
  const mounted=useRef(false);
  useLayoutEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  return mounted;
}

export function useCurrent<T>(value:T) {
  const current=useRef(value);
  useLayoutEffect(()=>{current.current=value;},[value]);
  return current;
}

export function TaskForm({workspace,projectId,boards,close,created,active=true}:{
  workspace:TaskWorkspace;projectId:string;boards:Boards;close:()=>void;created:(task?:ProjectTask,board?:string)=>void;active?:boolean;
}){
  const boardOnly=boards.length===0;
  const [board,select]=useState(boards[0]?.id??"");
  const [title,name]=useState(boardOnly?workspace.name:"");
  const [prefix,code]=useState(workspace.name.toUpperCase().replace(/[^A-Z0-9]/g,"").replace(/^[^A-Z]+/,"").slice(0,4));
  const [description,describe]=useState("");
  const [priority,prioritize]=useState<Extract<WorkRequest,{action:"create"}>["priority"]>("none");
  const [busy,wait]=useState(false);
  const lock=useRef(false);
  const [failed,fail]=useState("");
  const [uncertain,block]=useState(false);
  const mounted=useMounted();
  const latest=useCurrent({active,created});
  const valid=title.trim() && (boardOnly?/^[A-Z][A-Z0-9]{0,9}$/.test(prefix):boards.some(b=>b.id===board));
  async function save() {
    if(!latest.current.active || lock.current || uncertain || !valid)return;
    lock.current=true;wait(true);fail("");
    let result:Extract<WorkReply,{action:"board"|"create"}>;
    try {
      result=boardOnly?await requestProjectWork({action:"board",projectId,nonce:nonce(),name:title.trim(),prefix}):
        await requestProjectWork({action:"create",projectId,nonce:nonce(),board,title:title.trim(),description,priority});
    } catch(error) {
      const code=error instanceof Error?error.message:"";
      const ambiguous=!["400","409","422"].includes(code);
      const message=code==="409"?"The board changed. Close this form and refresh your tasks.":
        !ambiguous?"BB Tasks couldn’t accept these details. Check the fields and try again.":
        boardOnly?"Couldn’t confirm the board. Check BB Tasks for this prefix before trying again.":
        "Couldn’t confirm the save. Check BB Tasks before creating another task.";
      if(ambiguous && mounted.current)block(true);
      if(mounted.current)fail(message);
      if(!mounted.current || !latest.current.active)toast.error(message);
      lock.current=false;
      if(mounted.current)wait(false);
      return;
    }
    if(!mounted.current || !latest.current.active)toast.success(result.action==="board"?"Board created":"Task saved in BB Tasks",{
      description:<TaskLink task={result.action==="create"?result.task:undefined}>Open BB Tasks</TaskLink>,
    });
    if(!mounted.current)return;
    block(true);
    wait(false);
    if(result.action==="board")latest.current.created(undefined,result.board);
    else latest.current.created({...result.task,board:result.board});
  }
  return <form className="sp-work-form" aria-label={boardOnly?"Create project board":"New task"}
    onSubmit={e=>{e.preventDefault();void save();}}>
    <h3>{boardOnly?"Create a linked board":"New task"}</h3>
    {boardOnly?<p>Create a board for {workspace.name} in BB Tasks.</p>:
      boards.length>1?<label>Board<select value={board} onChange={e=>select(e.target.value)} disabled={busy}>
        {boards.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>:<small>{boards[0]?.name}</small>}
    <label>{boardOnly?"Board name":"Task title"}<input autoFocus={active} required disabled={busy} value={title}
      maxLength={240} onChange={e=>name(e.target.value)} placeholder={boardOnly?"Project name":"What needs doing?"}/></label>
    {boardOnly?<label>Task prefix<input required value={prefix} maxLength={10} pattern="[A-Z][A-Z0-9]{0,9}" disabled={busy}
      placeholder="TEAM" onChange={e=>code(e.target.value.toUpperCase())}/><small>Use up to 10 letters or numbers, starting with a letter.</small></label>:
      <><label>Description<textarea rows={4} value={description} maxLength={6000} disabled={busy} placeholder="Add context and what done looks like"
        onChange={e=>describe(e.target.value)}/></label>
        <label>Priority<select value={priority} disabled={busy} onChange={e=>prioritize(e.target.value as typeof priority)}>
          {["none","low","medium","high","urgent"].map(p=><option key={p} value={p}>{p==="none"?"No priority":p[0]!.toUpperCase()+p.slice(1)}</option>)}
        </select></label><small>Saves to To do. No agent starts.</small></>}
    {failed && <p role="alert">{failed}</p>}
    <div className="sp-pr-actions"><button type="button" onClick={close} disabled={busy}>{uncertain?"Close":"Cancel"}</button>
      <button type="submit" disabled={!active || busy || !valid || uncertain} className="sp-pr-primary">{busy?"Saving…":boardOnly?"Create board":"Save task"}</button></div>
  </form>;
}

export function TaskReview({workspace,projectId,task,close,active=true}:{
  workspace:TaskWorkspace;projectId:string;task:ProjectTask;close:()=>void;active?:boolean;
}){
  const [choice,choose]=useState(workspace.initial??"");
  const parent=workspace.parents.find(t=>t.id===choice && t.projectId===projectId);
  const [review,show]=useState<WorkReview|null>();
  const [recovery,recover]=useState<WorkRecovery>();
  const [session,setSession]=useState<WorkReview["selection"]>();
  const [separate,separateFromParent]=useState(true);
  const [result,finish]=useState<Extract<WorkReply,{action:"launch"}>>();
  const [error,fail]=useState("");
  const [busy,wait]=useState(false);
  const [confirmed,confirmRelease]=useState<string>();
  const [released,setReleased]=useState(false);
  const [reviewNumber,reviewAgain]=useState(0);
  const lock=useRef(false);
  const mounted=useMounted();
  const visible=useCurrent(active);
  const nav=useBbNavigate();
  const heading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{if(visible.current)heading.current?.focus();},[result,visible]);
  const parentId=parent?.id;
  const envId=parent?.environment?.id??null;
  const {board,id:taskId}=task;
  useEffect(()=>{
    if(!parentId || result || lock.current)return;
    const ctl=new AbortController();
    show(undefined);setSession(undefined);recover(undefined);
    void requestProjectWork({action:"review",projectId,board,parentId,taskId},ctl.signal).then(data=>{
      if(ctl.signal.aborted)return;
      if("existing" in data){recover(data);return;}
      if(data.environmentId!==envId)throw Error();
      show(data);setSession(data.selection);separateFromParent(!!data.base);
    }).catch(()=>{if(!ctl.signal.aborted)show(null);});
    return ()=>ctl.abort();
  },[board,projectId,parentId,taskId,envId,result,reviewNumber]);
  const existing=recovery?.parentId===parentId?recovery:undefined;
  const ready=review && parentId && review.parentId===parentId && review.environmentId===envId && session;
  const releaseToken=existing?.releaseToken;
  async function release(){
    if(!visible.current || !releaseToken || confirmed!==releaseToken || !parentId || lock.current || error || released)return;
    lock.current=true;wait(true);
    try {
      await requestProjectWork({action:"release",projectId,board,parentId,taskId,token:releaseToken,confirmed:true});
      if(mounted.current)setReleased(true);
      if(!mounted.current || !visible.current)toast.success("Launch claim released. Review the task again to start a subthread.");
    } catch {
      const message="Couldn’t confirm the release. Check BB Tasks and the parent’s subthreads, then reopen this review.";
      if(mounted.current)fail(message);
      if(!mounted.current || !visible.current)toast.error(message);
    } finally {
      lock.current=false;
      if(mounted.current){confirmRelease(undefined);wait(false);}
    }
  }
  async function start(){
    if(!visible.current || !ready || !review || !parentId || !session || lock.current || error || result)return;
    lock.current=true;wait(true);
    try {
      const receipt=await requestProjectWork({action:"launch",projectId,board,parentId,taskId,token:review.token,
        workspace:separate?"worktree":"reuse",selection:session});
      if(mounted.current)finish(receipt);
      if(!mounted.current || !visible.current)toast.success(receipt.linked?"Subthread started and linked":"Subthread started. Check the task link.",{
        action:{label:"Open",onClick:()=>nav.toThread(receipt.childId)}});
    }catch(e){
      const message=e instanceof Error && e.message==="422" ?
        "This model can’t start here with workspace editing permissions. No child started. Review again with a compatible model or workspace.":
        e instanceof Error && e.message==="409" ?
        "This review expired or the task or chat changed. Check its subthreads before reviewing again.":
        "Couldn’t confirm the launch. Check the parent’s subthreads and BB Tasks, then reopen this review.";
      if(mounted.current)fail(message);
      if(!mounted.current || !visible.current)toast.error(message);
    }finally {if(mounted.current)wait(false);}
  }
  return <section className="sp-work-form" aria-label="Review subthread">
    <div className="sp-pr-title"><h3 ref={heading} tabIndex={-1}>{result?"Subthread started":"Review subthread"}</h3>
      <button type="button" className="sp-pr-link" disabled={busy} onClick={close}>{result||error||existing?"Close":"Cancel"}</button></div>
    <TaskLink task={review?.task??task}>{(review?.task??task).key} · {(review?.task??task).title}</TaskLink>
    {result ? <>
      <p role="status">{result.linked?"Linked in BB Tasks. The child reports back to the parent.":
        "The child started, but its link is unconfirmed. Open the child and check BB Tasks. Don’t start it again."}</p>
      <div className="sp-pr-actions"><button className="sp-pr-primary" type="button" onClick={()=>nav.toThread(result.childId)}>
        Open subthread <Icon name="ArrowUpRight"/></button></div>
    </>:<>
      {!!workspace.parents.length && <label>Parent chat<select value={parentId??""} disabled={busy || !!error || released} onChange={e=>choose(e.target.value)}>
        <ProjectChatOptions threads={workspace.parents}/></select></label>}
      {!workspace.parents.length?<><p>The task is saved. Create a chat to own this work before delegating it.</p>
        <button type="button" onClick={()=>nav.toCompose({projectId,focusPrompt:true})} className="sp-work-add">
          <Icon name="Plus"/>Start a parent chat
        </button></>:
        !parentId?<p>Choose a parent for the new subthread.</p>:released?
        <>
          <p role="status">Launch claim released. Review the task again before starting a subthread.</p>
          <button type="button" className="sp-pr-link" disabled={!active} onClick={()=>{
            recover(undefined);setReleased(false);reviewAgain(reviewNumber+1);
          }}>Review subthread again</button>
        </>:existing?
        <>
          <p role="status">{existing.existing?"A subthread already exists for this task. Check its link in BB Tasks.":
            "A previous launch or task link needs checking. Review BB Tasks and the parent’s subthreads."}</p>
          {existing.existing && <button type="button" className="sp-pr-link" onClick={()=>nav.toThread(existing.existing!)}>
            Open existing subthread <Icon name="ArrowUpRight"/>
          </button>}
          {releaseToken && !error && <>
            <p>The previous launch has no confirmed worker. A worker may still appear after a lost reply.
              Check BB Tasks and this parent’s subthreads, including pending and archived chats.
              If you find a worker for this task, keep the claim and review that worker.</p>
            <label><span><input type="checkbox" checked={confirmed===releaseToken} disabled={busy || !active}
              onChange={event=>confirmRelease(event.target.checked?releaseToken:undefined)}/>{" "}
              I checked and found no worker for this task.</span></label>
            <button type="button" className="sp-pr-link" disabled={busy || !active || confirmed!==releaseToken}
              onClick={()=>void release()}>{busy?"Releasing…":"Release launch claim"}</button>
          </>}
        </>:review===null?
        <p role="alert">Can’t dispatch this task. Check for an active worker or choose another parent with an available model.</p>:
        !ready?<p role="status">Checking task and parent…</p>:
        <>
          <div className="sp-work-model"><strong>Model</strong>
            <ModelPicker value={ready} onChange={setSession} disabled={busy || !!error}
              allowProviderChange={!!envId} routing={envId?{kind:"environment",environmentId:envId}:{kind:"project",projectId}}/></div>
          <small>{ready.providerId} · {ready.model}{ready.reasoningLevel && " · "+ready.reasoningLevel}
            {ready.serviceTier && " · "+ready.serviceTier} · Accept edits</small>
          {review.base?<label>Workspace<select value={separate?"new":"reuse"} disabled={busy || !!error}
            onChange={e=>separateFromParent(e.target.value==="new")}>
            <option value="new">New worktree from {review.base}</option>
            <option value="reuse">Share parent checkout</option>
          </select></label>:null}
          <small>{separate?"Starts from the committed branch. Local edits stay with the parent.":"Workspace · "+review.location}</small>
          <details><summary>Instructions for the agent</summary><pre>{review.prompt}</pre></details>
          <p>Starts a new agent under <strong>{review.parent}</strong> and uses your provider allowance.</p>
          {!error && <div className="sp-pr-actions"><button type="button" disabled={busy || !active} onClick={()=>void start()} className="sp-pr-primary">
            <Icon name="GitBranch"/>{busy?"Starting…":"Start subthread"}</button></div>}
        </>}
      {error && <p role="alert">{error}</p>}
    </>}
  </section>;
}
