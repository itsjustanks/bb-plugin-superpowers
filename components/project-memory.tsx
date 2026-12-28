import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  MAX_AGREEMENT, MAX_DETAILS, MAX_SUMMARY, PROJECT_MEMORY, memoryDetail, memoryIndex,
  type MemoryDetail, type MemoryIndex, type MemoryRequest,
} from "@/lib/project-memory";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";
import "./project-memory.css";

type Source = MemoryIndex["source"];
type Row = MemoryIndex["rows"][number];
type Mode = "list"|"inspect"|"edit"|"add"|"forget"|"agreements";

async function request(cmd:MemoryRequest,signal:AbortSignal) {
  const response=await fetch("/api/v1/plugins/superpowers/http"+PROJECT_MEMORY,{
    method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",
    cache:"no-store",redirect:"error",signal,body:JSON.stringify(cmd),
  });
  if(!response.ok)throw Error(String(response.status));
  const json=await response.json();
  const data=cmd.action==="inspect"?memoryDetail.parse(json):memoryIndex.parse(json);
  if(data.projectId!==cmd.projectId || data.source!==cmd.source)throw Error();
  if("id" in data && (cmd.action!=="inspect" || data.id!==cmd.id || data.version!==cmd.version))throw Error();
  return data;
}

export function ProjectMemory({projectId}:{projectId:string}) {
  // Key both inventories, drafts and pending reads together, even in a reused side panel.
  return <div key={projectId} className="sp-pr-panels sp-memory">
    <Collection projectId={projectId} source="private"/>
    <Collection projectId={projectId} source="bb"/>
  </div>;
}

function Collection({projectId,source}:{projectId:string;source:Source}) {
  const native=source==="bb";
  const [data,setData]=useState<MemoryIndex>();
  const [entry,setEntry]=useState<MemoryDetail>();
  const [mode,setMode]=useState<Mode>("list");
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState("");
  const [blocked,block]=useState(false);
  const [notice,report]=useState("");
  const pending=useRef<AbortController|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const opener=useRef<HTMLButtonElement|null>(null);
  const panel=useRef<HTMLDivElement>(null);
  const local=data?.source==="private"?data:undefined;
  const listing=mode==="list";
  const editingRules=mode==="agreements";
  const title=native?"BB Memory":"Private memories";

  function close() {
    setMode("list");setEntry(undefined);fail("");block(false);
    if(blocked)void run({action:"list",projectId,source});
    requestAnimationFrame(()=>{
      const returnTo=opener.current;
      (returnTo?.isConnected && !returnTo.disabled?returnTo:heading.current)?.focus();
    });
  }
  async function run(cmd:MemoryRequest) {
    if(pending.current)return;
    const ctl=new AbortController();
    pending.current=ctl;
    setBusy(true);fail("");report("");block(false);
    if(cmd.action==="list")setData(undefined);
    try {
      const result=await request(cmd,ctl.signal);
      if(ctl.signal.aborted)return;
      if("id" in result){
        setEntry(result);setMode("inspect");
      } else {
        setData(result);
        if(cmd.action!=="list"){
          close();
          report(cmd.action==="forget"?"Memory forgotten.":cmd.action==="agreements"?"Working agreements saved.":"Memory saved.");
        }
      }
    } catch(e) {
      if(ctl.signal.aborted)return;
      const code=e instanceof Error?e.message:"";
      const writing=cmd.action!=="list" && cmd.action!=="inspect";
      if(code==="403" || code==="404"){
        setData(undefined);setEntry(undefined);setMode("list");
      }
      block(writing && code!=="400" && code!=="413");
      fail(code==="403"?"Only the BB owner can open project memory.":
        code==="409"?"Memory changed or is busy. Refresh before trying again.":
        code==="413"?"Private memory is full. Shorten the text or forget an entry.":
        code==="400"?"Check the fields and try again.":
        writing?"Couldn’t confirm this change. Refresh before trying again.":
        native?"BB Memory is unavailable. Check that the plugin is enabled.":"Couldn’t load private memories.");
    } finally {
      if(!ctl.signal.aborted){pending.current=null;setBusy(false);}
    }
  }
  useEffect(()=>{
    // Opening the tab opts into Superpowers storage. BB's inventory is a separate opt-in.
    if(source==="private")void run({action:"list",source,projectId});
    return ()=>{pending.current?.abort();pending.current=null;};
  },[projectId,source]);
  useLayoutEffect(()=>{
    if(mode==="inspect" || mode==="forget")panel.current?.focus();
  },[mode]);

  function open(button:HTMLButtonElement,row?:Row) {
    opener.current=button;
    fail("");report("");
    if(row)void run({action:"inspect",source,projectId,id:row.id,version:row.version});
    else setMode("add");
  }
  const message=error?<p role="alert">{error}</p>:notice?<p role="status">{notice}</p>:null;
  const actions=<div className="sp-pr-actions">
    <button type="button" disabled={busy} onClick={close}>{blocked?"Refresh":"Cancel"}</button>
    <button type="submit" className="sp-pr-primary" disabled={busy || blocked}>{busy?"Saving…":"Save"}</button>
  </div>;
  const refresh=()=>void run({action:"list",projectId,source});
  return <>
    <section className={"sp-pr-block "+(native?"sp-memory-bb":"sp-memory-private")} aria-label={title}
      onKeyDown={e=>{
        if(e.key==="Escape" && !listing && !editingRules && !busy && !e.nativeEvent.isComposing){
          e.preventDefault();e.stopPropagation();close();
        }
      }}>
      <div className="sp-pr-title">
        <h3 tabIndex={-1} ref={heading}>{title}</h3>
        <div className="sp-pr-actions">
          {(data || (!native && error)) && <button type="button" aria-label={"Refresh "+title} disabled={busy || !listing}
            onClick={refresh}><Icon name="ArrowReloadHorizontal"/></button>}
          {local && listing && <button type="button" className="sp-pr-primary" disabled={busy}
            onClick={e=>open(e.currentTarget)}><Icon name="Plus"/>Add memory</button>}
        </div>
      </div>
      <p>{native?"BB can share these project summaries with agents. Changes here update BB Memory.":
        "Saved in Superpowers for this project. Private memories and agreements stay out of agent context."}</p>
      {native && !data && !busy && <button type="button" className="sp-pr-link" onClick={refresh}>
        {error?"Retry BB Memory":"Show BB memories"} <Icon name="ChevronRight"/></button>}
      {busy && listing && <p role="status">Loading…</p>}
      {!editingRules && message}
      {(listing || editingRules) && data && (data.rows.length?
        <ul>{data.rows.map(row=><li key={row.id}>
          <button type="button" className="sp-memory-row" disabled={busy || !listing} onClick={e=>open(e.currentTarget,row)}>
            <span>{"name" in row && <small>{row.name}</small>}{row.summary}</span><Icon name="ChevronRight"/>
          </button>
        </li>)}</ul>:<p>{native?"No BB memories for this project.":"No private memories yet."}</p>)}
      {entry && (mode==="inspect" || mode==="forget") &&
        <div tabIndex={-1} ref={panel} className="sp-memory-detail" role="group"
          aria-label={mode==="forget"?"Confirm forget":"Memory details"}>
          <strong>{entry.summary}</strong>
          {mode==="inspect"?<>
            <div className="sp-memory-text">{entry.details || "No additional details."}</div>
            <div className="sp-pr-actions">
              <button type="button" onClick={close}>Back</button>
              <button type="button" onClick={()=>setMode("forget")}>Forget</button>
              <button type="button" className="sp-pr-primary" onClick={()=>setMode("edit")}>Edit</button>
            </div>
          </>:<>
            <p>{native?"Forget this project memory in BB? BB retains its history.":
              "Forget this private memory? This can’t be undone."}</p>
            <div className="sp-pr-actions">
              <button type="button" disabled={busy} onClick={()=>blocked?close():setMode("inspect")}>{blocked?"Refresh":"Cancel"}</button>
              <button type="button" className="sp-pr-primary" disabled={busy || blocked} onClick={()=>void run({
                action:"forget",projectId,source,id:entry.id,version:entry.version,confirm:true,
              })}>{busy?"Forgetting…":"Confirm forget"}</button>
            </div>
          </>}
        </div>}
      {(mode==="add" || mode==="edit") && <form className="sp-work-form" aria-label={mode==="add"?"Add memory":"Edit memory"}
        onSubmit={e=>{
          e.preventDefault();
          if(blocked || busy)return;
          const form=new FormData(e.currentTarget);
          const summary=String(form.get("summary")).trim();
          const details=String(form.get("details")).trim();
          if(!summary || (native && !details)){fail("Complete the required fields.");return;}
          if(entry)void run({action:"edit",projectId,source,id:entry.id,version:entry.version,summary,details});
          else if(local)void run({action:"add",source:"private",projectId,revision:local.revision,summary,details});
        }}>
        <label>Summary<Input autoFocus name="summary" maxLength={MAX_SUMMARY} defaultValue={entry?.summary}
          required disabled={busy} placeholder="What should you remember?"/></label>
        <label>{native?"Details":"Details (optional)"}<textarea name="details" rows={5} maxLength={MAX_DETAILS}
          required={native} disabled={busy} defaultValue={entry?.details}/></label>
        <small>Keep passwords and secrets out of memory.</small>
        {actions}
      </form>}
    </section>
    {local && <section className="sp-pr-block sp-memory-rules" aria-label="Working agreements">
      <div className="sp-pr-title">
        <h3>Working agreements</h3>
        {!editingRules && <button type="button" className="sp-pr-link" disabled={busy || !listing} onClick={e=>{
          opener.current=e.currentTarget;fail("");report("");setMode("agreements");
        }}>Edit agreements</button>}
      </div>
      <p>Private to this project. Agents don’t receive these automatically.</p>
      {editingRules?<form className="sp-work-form" aria-label="Edit agreements" onKeyDown={e=>{
        if(e.key==="Escape" && !busy && !e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();close();}
      }} onSubmit={e=>{
        e.preventDefault();
        if(blocked || busy)return;
        const form=new FormData(e.currentTarget);
        void run({action:"agreements",source:"private",projectId,revision:local.revision,
          dos:String(form.get("dos")),donts:String(form.get("donts"))});
      }}>
        <label>Do’s<textarea name="dos" autoFocus rows={4} maxLength={MAX_AGREEMENT} disabled={busy}
          defaultValue={local.dos} placeholder="What works well here?"/></label>
        <label>Don’ts<textarea name="donts" rows={4} maxLength={MAX_AGREEMENT} disabled={busy}
          defaultValue={local.donts} placeholder="What should we avoid?"/></label>
        {message}{actions}
      </form>:<>
        <div><strong>Do’s</strong>{local.dos?<div className="sp-memory-text">{local.dos}</div>:<p>None yet</p>}</div>
        <div><strong>Don’ts</strong>{local.donts?<div className="sp-memory-text">{local.donts}</div>:<p>None yet</p>}</div>
      </>}
    </section>}
  </>;
}
