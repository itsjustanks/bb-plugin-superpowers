import { useEffect, useRef, useState } from "react";
import { experimental_ProviderModelPicker as ModelPicker, useBbNavigate, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { SUBTHREAD_INSTRUCTIONS_MAX, subthreadDraft, type SubthreadReview, type WorkReply } from "@/lib/project-work";
import { requestProjectWork, useCurrent, useMounted } from "./project-work";
import { Icon } from "./ui/icon";

type Props = { projectId:string; parent:Thread; close:()=>void; opened:(threadId:string)=>void; active?:boolean };
type LaunchState = "idle" | "starting" | "started" | "blocked";
type LaunchReceipt = Extract<WorkReply,{action:"subthread-launch"}>;

export function ProjectSubthread(props:Props) {
  const { projectId, parent } = props;
  if(parent.projectId!==projectId || parent.isHidden || parent.isArchived || parent.archivedAt!=null)return null;
  return <SubthreadForm key={JSON.stringify([projectId,parent.id,parent.environment?.id,parent.providerId])} {...props}/>;
}

function SubthreadForm({ projectId,parent,close,opened,active=true }:Props) {
  const [title,setTitle]=useState("");
  const [instructions,setInstructions]=useState("");
  const [review,setReview]=useState<SubthreadReview|null>();
  const [session,setSession]=useState<SubthreadReview["selection"]>();
  const [workspace,setWorkspace]=useState<"worktree"|"reuse">("reuse");
  const [state,setState]=useState<LaunchState>("idle");
  const [error,setError]=useState("");
  const [child,setChild]=useState<LaunchReceipt>();
  const sent=useRef(false);
  const mounted=useMounted();
  const latest=useCurrent({active,opened});
  const nav=useBbNavigate();
  const parentId=parent.id;
  const providerId=parent.providerId;
  const environmentId=parent.environment?.id??null;
  const parentName=parent.displayTitle || review?.parent || parentId;

  useEffect(()=>{
    const ctl=new AbortController();
    void requestProjectWork({action:"subthread-review",projectId,parentId},ctl.signal).then(data=>{
      if(ctl.signal.aborted)return;
      if(data.environmentId!==environmentId || data.selection.providerId!==providerId)throw Error();
      setSession(data.selection);
      setWorkspace(data.base?"worktree":"reuse");
      setReview(data);
    }).catch(()=>{if(!ctl.signal.aborted)setReview(null);});
    return ()=>ctl.abort();
  },[projectId,parentId,environmentId,providerId]);

  const draft=subthreadDraft.safeParse({title:title.trim(),instructions});
  const allowProviderChange=!!review?.environmentId;
  const ready=active && review && session && (allowProviderChange || session.providerId===providerId) &&
    draft.success && state==="idle"
    ? {token:review.token,fields:draft.data,session} : null;
  async function start(){
    if(!ready || sent.current)return;
    sent.current=true;
    setState("starting");
    let receipt:LaunchReceipt;
    try {
      receipt=await requestProjectWork({action:"subthread-launch",projectId,parentId,token:ready.token,
        ...ready.fields,workspace,selection:ready.session});
    } catch (err) {
      const code=err instanceof Error?err.message:"";
      const message=code==="422"?"This provider or model can’t start here with Accept edits. Reopen the form and choose a compatible option.":
        code==="409"?"The parent chat or its launch settings changed. Close the form and review again.":
        code==="412"?"These instructions were already submitted with this title. Check the parent’s subthreads for the result.":
        "Couldn’t confirm the start. Check the parent’s subthreads before trying again.";
      if(mounted.current){setState("blocked");setError(message);}
      if(!mounted.current || !latest.current.active)toast.error(message);
      return;
    }
    if(mounted.current){setChild(receipt);setState("started");}
    if(mounted.current && latest.current.active){
      if(!receipt.existing)latest.current.opened(receipt.childId);
    } else toast.success(receipt.existing?"Existing subthread found":receipt.pending?"Subthread queued":"Subthread started under "+parentName,{
      action:{label:"Open",onClick:()=>nav.toThread(receipt.childId)},
    });
  }

  return <form className="sp-pr-block sp-work-form sp-work-subthread" aria-label="New subthread"
    onSubmit={event=>event.preventDefault()}>
    <header>
      <h3>New subthread</h3>
      <p>Parent chat · <strong>{parentName}</strong></p>
    </header>
    <label>Title (optional)<input value={title} maxLength={240} disabled={state!=="idle"}
      onChange={event=>setTitle(event.target.value)}/></label>
    <label>Instructions<textarea autoFocus required rows={4} value={instructions}
      maxLength={SUBTHREAD_INSTRUCTIONS_MAX} disabled={state!=="idle"}
      onChange={event=>setInstructions(event.target.value)}/></label>
    {review===undefined && <p role="status">Checking the parent chat…</p>}
    {review===null && <p role="alert">This chat can’t start a subthread right now. Check its workspace and model in BB.</p>}
    {review && session && <>
      <div className="sp-work-model" role="group" aria-label="Model">
        <strong>Model</strong>
        <ModelPicker value={session} onChange={setSession} allowProviderChange={allowProviderChange} disabled={state!=="idle"}
          routing={environmentId?{kind:"environment",environmentId}:{kind:"project",projectId}}/>
      </div>
      {review.base ? <label>Workspace<select value={workspace} disabled={state!=="idle"}
        onChange={event=>setWorkspace(event.target.value==="worktree"?"worktree":"reuse")}>
        <option value="worktree">New managed worktree</option>
        <option value="reuse">Share parent checkout</option>
      </select></label> : <p>Workspace · {review.location}</p>}
      {review.base && <small>{workspace==="worktree"?<>Starts from <strong>{review.base}</strong>. Parent local edits stay in its checkout.</>:
        "Shares the parent’s checkout and its local edits."}</small>}
      <p>Starts an agent with Accept edits and uses your provider allowance. The child reports back to {parentName}.</p>
    </>}
    {error && <p role="alert">{error}</p>}
    {state==="starting" && <p role="status">Starting subthread…</p>}
    {child && <p role="status">{child.existing?"This brief already has a subthread.":
      child.pending?"Subthread queued.":"Subthread started."}</p>}
    <div className="sp-pr-actions">
      <button type="button" onClick={close} disabled={state==="starting"}>{state==="blocked" || state==="started"?"Close":"Cancel"}</button>
      {child ? <button type="button" className="sp-pr-primary" onClick={()=>nav.toThread(child.childId)}>Open subthread</button> :
      <button type="button" className="sp-pr-primary" disabled={!ready} onClick={()=>void start()}>
        <Icon name="GitBranch"/>Start subthread
      </button>}
    </div>
  </form>;
}
