import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { UPDATE_LIMIT, stages, type ProjectLog } from "@/lib/project-info";
import { infoFetch } from "./project-info-request";
import { StatusSuggestion } from "./project-activity";
import { ProjectProgress } from "./project-progress";
import { Icon } from "./ui/icon";
import "./project-status.css";

type Update=ProjectLog["entries"][number];
const names:Record<Update["stage"],string>={
  on_track:"On track",at_risk:"At risk",off_track:"Off track",paused:"On hold",complete:"Complete",
};
const stamp=(at:number)=>new Date(at).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"});

export function ProjectStatus(props:{
  lastChild?:Thread;close?:()=>void;
  projectId:string; active:boolean; onWriting:(open:boolean)=>void;threads?:Thread[];
}) {
  return <Status key={props.projectId} {...props}/>;
}

function Status({projectId,active,onWriting,threads,lastChild,close}:Parameters<typeof ProjectStatus>[0]){
  const [page,setPage]=useState<ProjectLog|null>();
  const [nonce,refresh]=useState(0);
  const [editing,edit]=useState(false);
  const [past,history]=useState(false);
  const [removing,remove]=useState<string>();
  const [message,write]=useState("");
  const [stage,select]=useState<Update["stage"]>("on_track");
  const [error,warn]=useState("");
  const [saving,busy]=useState(false);
  const pending=useRef(false);
  const live=useRef(false);
  const visible=useRef(active);
  const trigger=useRef<HTMLButtonElement>(null);
  const note=useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(()=>{visible.current=active;},[active]);
  useLayoutEffect(()=>{live.current=true;return ()=>{live.current=false;};},[]);
  useEffect(()=>{
    const ctl=new AbortController();
    void infoFetch({action:"status",projectId},ctl.signal)
      .then(log=>{if(!ctl.signal.aborted)setPage(log);})
      .catch(()=>{if(!ctl.signal.aborted)setPage(null);});
    return ()=>ctl.abort();
  },[projectId,nonce]);
  useEffect(()=>{onWriting(editing||saving);},[editing,saving,onWriting]);
  const latest=page?.entries[0];
  function reload(){
    setPage(undefined);
    remove(undefined);
    warn("");
    refresh(n=>n+1);
  }
  function cancel(){
    edit(false);
    write("");
    warn("");
    remove(undefined);
    if(visible.current)requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  async function save(id?:string){
    if(!page || pending.current || !active || error)return;
    pending.current=true;
    busy(true);
    const base={projectId,revision:page.revision};
    try{
      const log=await infoFetch(id?{...base,action:"remove-update",id}:{...base,action:"update",stage,message});
      if(live.current){setPage(log);cancel();}
      if(!live.current||!visible.current)toast.success(id?"Project update removed":"Project status saved");
    }catch(err){
      const text=err instanceof Error && err.message==="409"?"Project status changed. Review the latest update before saving.":
        "Couldn’t confirm the change. Refresh to check the latest update.";
      if(live.current)warn(text);
      if(!live.current||!visible.current)toast.error(text);
    }finally{
      pending.current=false;
      if(live.current)busy(false);
    }
  }
  return <section className="sp-health" aria-label="Project status">
    <div className="sp-health-head">
      <span data-stage={latest?.stage}><i aria-hidden/>{latest?names[latest.stage]:"Project status"}</span>
      {latest && <time dateTime={new Date(latest.at).toISOString()} title={new Date(latest.at).toLocaleString()}>{stamp(latest.at)}</time>}
      {!editing && (page ? <button className="sp-pr-link" type="button" ref={trigger} disabled={saving} onClick={()=>{
        select(latest?.stage??"on_track");edit(true);history(false);remove(undefined);
      }}><Icon name="Plus"/>{latest?"Update":"Set status"}</button> :
        page===null ? <button className="sp-pr-link" type="button" onClick={reload}>Retry status</button> :
        <small role="status">Checking…</small>)}
    </div>
    {!past && latest?.message && <p>{latest.message}</p>}
    {active && page && lastChild && !editing && !past && !saving && !error &&
      <StatusSuggestion child={lastChild} since={latest?.at??0} close={close} review={text=>{
        if(!visible.current || pending.current)return;
        write(text);select(latest?.stage??"on_track");edit(true);remove(undefined);
      }}/>}
    {error && <p role="alert">{error} <button type="button" className="sp-pr-link" onClick={reload}>Refresh</button></p>}
    {editing ? <form onSubmit={e=>{e.preventDefault();void save();}}>
      <label>Status
        <select value={stage} disabled={saving} autoFocus onChange={e=>select(stages.parse(e.target.value))}>
          {stages.options.map(key=><option key={key} value={key}>{names[key]}</option>)}
        </select>
      </label>
      <label>Update <small>Optional · {message.length}/{UPDATE_LIMIT}</small>
        <textarea ref={note} value={message} maxLength={UPDATE_LIMIT} disabled={saving} rows={3} aria-label="Status update"
          placeholder="What changed, what’s next, or what’s blocking progress?" onChange={e=>write(e.target.value)}/>
      </label>
      {active && threads && !message && !saving && !error && <ProjectProgress projectId={projectId}
        threads={threads} onPick={row=>{
          if (!visible.current || pending.current || !note.current || note.current.value) return;
          write(row.text);
          note.current.focus();
        }}/>}
      <small>For your project overview only. The latest eight updates are kept.</small>
      <div className="sp-pr-actions">
        <button type="button" disabled={saving} onClick={cancel}>Cancel</button>
        {page===null ? <button type="button" onClick={reload}>Retry</button> :
        <button className="sp-pr-primary" type="submit" disabled={!page||saving||!!error}>{saving?"Saving…":"Save update"}</button>}
      </div>
    </form> : latest && <>
      <button type="button" className="sp-pr-link" aria-expanded={past} disabled={saving}
        onClick={()=>{history(!past);remove(undefined);}}>Update history<Icon name={past?"ChevronDown":"ChevronRight"}/></button>
      {past && <ol aria-label="Project update history">{page.entries.map(entry=><li key={entry.id}>
        <div className="sp-health-head"><span data-stage={entry.stage}><i aria-hidden/>{names[entry.stage]}</span>
          <time title={new Date(entry.at).toLocaleString()}>{stamp(entry.at)}</time>
          <button type="button" disabled={saving} className="sp-pr-link" onClick={()=>remove(entry.id)}
            aria-label={"Remove "+names[entry.stage]+" update from "+stamp(entry.at)}><Icon name="Trash2"/></button>
        </div>
        {entry.message && <p>{entry.message}</p>}
        {removing===entry.id && <div className="sp-pr-actions">
          <span>Remove this update?</span>
          <button type="button" disabled={saving} onClick={()=>remove(undefined)}>Cancel</button>
          <button type="button" disabled={saving || !!error} onClick={()=>void save(entry.id)}>Remove</button>
        </div>}
      </li>)}</ol>}
    </>}
  </section>;
}
