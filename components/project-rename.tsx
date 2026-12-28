import { useLayoutEffect, useRef, useState } from "react";
import type { ProjectRenameRequest } from "@/lib/project-rename";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";
import "./project-rename.css";

type Props={projectId:string;name:string;onWriting:(writing:boolean)=>void};

export function ProjectRename(props:Props) {
  return props.projectId==="proj_personal"?null:<NameEditor key={props.projectId} {...props}/>;
}

function NameEditor({projectId,name,onWriting}:Props) {
  // Keep the verified receipt visible while BB's sidebar catches up.
  const [saved,confirm]=useState<string>();
  const [draft,edit]=useState<{expectedName:string;value:string}>();
  const [busy,wait]=useState(false);
  const [error,warn]=useState("");
  const [invalid,rejectName]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const opener=useRef<HTMLButtonElement>(null);
  const latest=useRef(name);
  const current=saved??name;
  const next=draft?.value.trim()??"";
  const changed=draft && draft.expectedName!==current;
  const editing=!!draft;
  useLayoutEffect(()=>{
    latest.current=name;
    confirm(previous=>previous===name?previous:undefined);
  },[name]);
  useLayoutEffect(()=>{onWriting(editing);},[editing,onWriting]);
  useLayoutEffect(()=>()=>{pending.current?.abort();},[]);
  useLayoutEffect(()=>()=>onWriting(false),[onWriting]);

  function close(){
    edit(undefined);
    warn("");
    rejectName(false);
    requestAnimationFrame(()=>opener.current?.focus({preventScroll:true}));
  }
  async function save(){
    if(!draft || pending.current || changed || error || invalid || !next || next===current)return;
    const request:ProjectRenameRequest={projectId,expectedName:draft.expectedName,name:next};
    const ctl=new AbortController();
    pending.current=ctl;
    wait(true);
    try {
      const res=await fetch("/api/v1/plugins/superpowers/http/project-rename",{
        method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",
        cache:"no-store",redirect:"error",signal:ctl.signal,body:JSON.stringify(request),
      });
      if(!res.ok)throw Error(String(res.status));
      const receipt=await res.json();
      if(ctl.signal.aborted)return;
      if(receipt.projectId!==projectId || receipt.name!==next ||
        (latest.current!==name && latest.current!==next))throw Error();
      confirm(next);
      close();
    } catch(e) {
      if(ctl.signal.aborted)return;
      const code=e instanceof Error?e.message:"";
      if(code==="400"){rejectName(true);return;}
      warn(code==="403"?"Only the BB owner can rename this project.":
        code==="404"?"This project can’t be renamed.":
        code==="409"?"The project changed or is being renamed. Reopen it before trying again.":
        "Couldn’t confirm the rename. Check the project name in BB before trying again.");
    } finally {
      if(!ctl.signal.aborted){pending.current=null;wait(false);}
    }
  }
  if(!draft)return <div className="sp-rename">
    <div className="sp-rename-name">
      <div><small>Project name</small><strong dir="auto">{current}</strong></div>
      <button type="button" ref={opener} className="sp-pr-icon" aria-label="Rename project" title="Rename project"
        onClick={()=>edit({expectedName:current,value:current})}><Icon name="Edit"/></button>
    </div>
    {saved && <small role="status">Project renamed.</small>}
  </div>;
  const problem=changed && !busy?"The project name changed. Cancel and edit the latest name.":
    invalid?"Use a shorter, single-line project name.":error;
  return <form className="sp-rename sp-work-form" aria-label="Rename project"
    onSubmit={e=>{e.preventDefault();void save();}}
    onKeyDown={e=>{
      if(e.key==="Escape" && !pending.current && !e.nativeEvent.isComposing){
        e.preventDefault();e.stopPropagation();close();
      }
    }}>
    <label>Project name
      <Input autoFocus required dir="auto" value={draft.value} disabled={busy}
        onChange={e=>{rejectName(false);edit({...draft,value:e.currentTarget.value});}}/>
    </label>
    <div className="sp-pr-actions">
      <button type="button" onClick={close} disabled={busy}>Cancel</button>
      <button type="submit" disabled={busy || !!problem || !next || next===current} className="sp-pr-primary">
        {busy?"Saving…":"Save"}
      </button>
    </div>
    {problem && <p role="alert">{problem}</p>}
  </form>;
}
