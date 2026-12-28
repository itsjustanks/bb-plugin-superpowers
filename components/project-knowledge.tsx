import { useId, useLayoutEffect, useRef, useState } from "react";
import { experimental_copyToClipboard, useComposer, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { appendToDraft, ownsDraft } from "@/lib/composer-action";
import {
  ACCEPT_FILES, EXCERPT_LIMIT, FILE_BYTES, FILE_COUNT, LIBRARY_BYTES, PROJECT_KNOWLEDGE,
  knowledgeDetail, knowledgeIndex, knowledgeName, knowledgeReview, knowledgeText, usedBytes,
  type KnowledgeRequest, type ReferenceFile, type ReviewPage, type ReviewRequest,
} from "@/lib/project-knowledge";
import { Icon } from "./ui/icon";
import "./project-knowledge.css";

type Props={projectId:string;current?:Thread;inChat:boolean;onWriting?:(value:boolean)=>void};
type View=
  | {kind:"upload";name:string;text:string;bytes:number}
  | {kind:"read";file:ReferenceFile;text:string}
  | {kind:"remove";file:ReferenceFile};

const bytes=(n:number)=>n.toLocaleString()+" B";
async function post(cmd:KnowledgeRequest|ReviewRequest,signal:AbortSignal):Promise<unknown>{
  const response=await fetch("/api/v1/plugins/superpowers/http"+PROJECT_KNOWLEDGE,{
    method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal,
    headers:{"Content-Type":"application/json"},body:JSON.stringify(cmd),
  });
  if(!response.ok)throw Error(String(response.status));
  return response.json();
}

async function request(cmd:KnowledgeRequest,signal:AbortSignal){
  const json=await post(cmd,signal);
  const data=cmd.action==="read"?knowledgeDetail.parse(json):knowledgeIndex.parse(json);
  if(data.projectId!==cmd.projectId || ("id" in data &&
    (cmd.action!=="read" || data.id!==cmd.id || data.digest!==cmd.digest)))throw Error();
  return data;
}

export function ProjectKnowledge({projectId,current,inChat,onWriting}:Props){
  const chat=inChat?current:undefined;
  if(inChat && (!chat || chat.isArchived || chat.isHidden || chat.archivedAt!=null || chat.projectId!==projectId))return null;
  const scope=JSON.stringify([projectId,chat?.id,chat?.environment?.id]);
  return <Library key={scope} projectId={projectId} current={chat} onWriting={onWriting}/>;
}

function Library({projectId,current,onWriting}:Omit<Props,"inChat">){
  const [files,setFiles]=useState<ReferenceFile[]>();
  const [view,show]=useState<View>();
  const [busy,wait]=useState(false);
  const [error,warn]=useState("");
  const [notice,report]=useState("");
  const pending=useRef<AbortController|null>(null);
  const picker=useRef<HTMLInputElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const writing=view?.kind==="upload" || view?.kind==="remove";
  useLayoutEffect(()=>{onWriting?.(writing);},[writing,onWriting]);
  useLayoutEffect(()=>()=>onWriting?.(false),[onWriting]);
  useLayoutEffect(()=>{
    void run({action:"list",projectId});
    return ()=>{pending.current?.abort();pending.current=null;};
  },[projectId]);

  const total=usedBytes(files??[]);
  const full=total>=LIBRARY_BYTES || files?.length===FILE_COUNT;
  function change(next?:View){
    show(next);warn("");report("");
    heading.current?.focus({preventScroll:true});
  }

  async function run(cmd:KnowledgeRequest|File){
    if(pending.current)return;
    const ctl=new AbortController();
    pending.current=ctl;
    wait(true);warn("");report("");
    try{
      if(cmd instanceof File){
        const name=knowledgeName.safeParse(cmd.name);
        if(!name.success)return warn("Choose a supported file with a simple name. Keep credentials and environment files out.");
        if(!cmd.size || cmd.size>FILE_BYTES)return warn("Choose a nonempty file up to 64 KiB.");
        if(total+cmd.size>LIBRARY_BYTES)return warn("This file would exceed the 512 KiB project limit.");
        if(files?.some(f=>f.name.toLowerCase()===name.data.toLowerCase()))return warn("That name is already in use. Rename the file first.");
        const buffer=await cmd.arrayBuffer();
        if(ctl.signal.aborted)return;
        const text=knowledgeText.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(buffer));
        change({kind:"upload",name:name.data,text,bytes:buffer.byteLength});
        return;
      }
      if(cmd.action==="list")setFiles(undefined);
      const result=await request(cmd,ctl.signal);
      if(ctl.signal.aborted)return;
      if("files" in result){
        setFiles(result.files);
        if(cmd.action!=="list"){
          change();
          report(cmd.action==="upload"?"File uploaded.":"File removed.");
        }
      }else{
        const file=files?.find(f=>f.id===result.id && f.digest===result.digest);
        if(!file || file.name!==result.name || file.bytes!==result.bytes)throw Error();
        change({kind:"read",file,text:result.text});
      }
    }catch(e){
      if(ctl.signal.aborted)return;
      const code=e instanceof Error?e.message:"";
      warn(cmd instanceof File?"Choose readable UTF-8 text without binary data or credentials.":
        code==="409"?"A file with this name or content already exists.":
        code==="413"?"This project has reached its file or storage limit.":
        code==="404"?"This file or project is unavailable. Refresh the list.":
        "Couldn’t confirm the request. Refresh the list before trying again.");
    }finally{
      if(!ctl.signal.aborted){pending.current=null;wait(false);}
    }
  }

  return <div className="sp-pr-panels sp-knowledge">
    <section className="sp-pr-block">
      <div className="sp-pr-title">
        <h3 tabIndex={-1} ref={heading}>Project knowledge</h3>
        <div className="sp-pr-actions">
          {!view?<><button type="button" aria-label="Refresh knowledge files" disabled={busy}
            onClick={()=>void run({action:"list",projectId})}><Icon name="ArrowReloadHorizontal"/></button>
            <button type="button" disabled={busy || !files || full} onClick={()=>picker.current?.click()}>
              <Icon name="Plus"/>Choose file
            </button></>:view.kind==="read" &&
            <button type="button" onClick={()=>change()}><Icon name="ArrowLeft"/>All files</button>}
        </div>
      </div>
      <input ref={picker} hidden type="file" aria-label="Choose reference file" accept={ACCEPT_FILES}
        onChange={e=>{
          const file=e.currentTarget.files?.[0];
          e.currentTarget.value="";
          if(file)void run(file);
        }}/>
      {!view && files && <>
        <small>{files.length} / {FILE_COUNT} files · {bytes(total)} / 512 KiB · 64 KiB each
          {!full && <span>TXT, MD, MDX, CSV or JSON · Stored only in Superpowers</span>}
        </small>
        {!!files.length && <ul>{files.map(file=><li key={file.id}>
          <button type="button" className="sp-note-open" disabled={busy}
            onClick={()=>void run({projectId,action:"read",id:file.id,digest:file.digest})}>
            <Icon name="FileText"/><strong>{file.name}</strong><small>{bytes(file.bytes)}</small>
          </button>
          <button type="button" className="sp-pr-icon" disabled={busy} aria-label={"Remove "+file.name}
            onClick={()=>change({kind:"remove",file})}><Icon name="Trash2"/></button>
        </li>)}</ul>}
        {full && <p>Remove a file to make room.</p>}
      </>}
      {view?.kind==="read" && <Excerpt file={view.file} text={view.text} current={current}/>}
      {view?.kind==="upload" && <>
        <strong>{view.name} · {bytes(view.bytes)}</strong>
        <textarea readOnly aria-label="Review file before upload" value={view.text}/>
        <p>Check for sensitive details. Superpowers keeps this copy separate from chats and your repository.</p>
      </>}
      {view?.kind==="remove" && <p>Remove <bdi>{view.file.name}</bdi> from project knowledge? This cannot be undone.</p>}
      {error && <p role="alert">{error}</p>}
      {(busy || notice) && <p role="status">{busy?"Working…":notice}</p>}
      {view && view.kind!=="read" && <div className="sp-pr-actions">
        <button type="button" disabled={busy} onClick={()=>change()}>Cancel</button>
        <button type="button" className="sp-pr-primary" disabled={busy || !!error} onClick={()=>void run(
          view.kind==="upload"?{action:"upload",projectId,name:view.name,text:view.text}:
            {action:"remove",projectId,id:view.file.id,digest:view.file.digest,confirm:true}
        )}>{view.kind==="upload"?"Upload file":"Confirm removal"}</button>
      </div>}
    </section>
  </div>;
}

function Excerpt({file,text,current}:{file:ReferenceFile;text:string;current?:Thread}){
  const hint=useId();
  const field=useRef<HTMLTextAreaElement>(null);
  const [excerpt,select]=useState("");
  const [notice,report]=useState("");
  const valid=!!excerpt.trim() && excerpt.length<=EXCERPT_LIMIT;
  async function copy(){
    if(!valid)return;
    try{
      if(await experimental_copyToClipboard({text:excerpt})){report("Selection copied.");return;}
    }catch{ /* Keep the native selection available. */ }
    report("Use your device’s Copy command.");
  }
  return <>
    <strong>{file.name} · {bytes(file.bytes)}</strong>
    <textarea ref={field} readOnly aria-label="Reference text" aria-describedby={hint} value={text} onSelect={e=>{
      const {value,selectionStart,selectionEnd}=e.currentTarget;
      select(value.slice(selectionStart,selectionEnd));report("");
    }}/>
    <small id={hint}>{excerpt.length?excerpt.length+" / "+EXCERPT_LIMIT+" characters selected":
      "Select up to "+EXCERPT_LIMIT+" characters to reuse."}</small>
    <div className="sp-pr-actions">
      {text.length<=EXCERPT_LIMIT && <button type="button" onClick={()=>{
        const area=field.current;
        if(!area)return;
        area.focus({preventScroll:true});
        area.select();
        select(area.value);report("");
      }}>Select all</button>}
      <button type="button" disabled={!valid} onClick={copy}>Copy selection</button>
      {current && <Insert current={current} name={file.name} excerpt={valid?excerpt:""} report={report}/>}
    </div>
    {notice && <p role="status">{notice}</p>}
  </>;
}

function Insert({current,name,excerpt,report}:{current:Thread;name:string;excerpt:string;report:(s:string)=>void}){
  const composer=useComposer();
  const owner=useRef(composer.scope.kind==="thread"?{...composer.scope,key:composer.key}:null).current;
  if(!owner || owner.projectId!==current.projectId || owner.threadId!==current.id ||
    owner.environmentId!==(current.environment?.id??null) || !ownsDraft(composer,owner))return null;
  return <button type="button" className="sp-pr-primary" disabled={!excerpt || composer.isSubmitting} onClick={()=>{
    if(!excerpt || excerpt.length>EXCERPT_LIMIT)return;
    try{
      const quote="Reference from "+name+"\n\n"+excerpt.split("\n").map(line=>"> "+line).join("\n");
      if(appendToDraft(composer,owner,quote)){report("Selection added to the draft.");return;}
    }catch{ /* BB may have closed this composer. */ }
    report("Open the original chat to add this selection.");
  }}>Add to draft</button>;
}

// Mount in the Projects directory so review still works without a project
// route. Opening this control is the only way to start the inventory read.
export function ProjectKnowledgeReview(){
  const [open,toggle]=useState(false);
  return <div className="sp-knowledge">
    <button type="button" className="sp-pr-link" aria-expanded={open} onClick={()=>toggle(!open)}>
      Review files from unlisted projects <Icon name={open?"ChevronUp":"ChevronDown"}/>
    </button>
    {open && <Review/>}
  </div>;
}

function Review(){
  const [page,setPage]=useState<ReviewPage>();
  const [selected,choose]=useState<ReferenceFile>();
  const [busy,wait]=useState(false);
  const [error,warn]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useLayoutEffect(()=>{
    void run({action:"review"});
    return ()=>{pending.current?.abort();pending.current=null;};
  },[]);
  async function run(cmd:ReviewRequest){
    if(pending.current)return;
    const ctl=new AbortController();
    pending.current=ctl;
    wait(true);warn(false);
    try{
      const result=await post(cmd,ctl.signal);
      if(ctl.signal.aborted)return;
      if(cmd.action==="review")setPage(knowledgeReview.parse(result));
      else{
        const index=knowledgeIndex.parse(result);
        if(index.projectId!==cmd.projectId || index.files.some(f=>f.id===cmd.id))throw Error();
        setPage({index,more:!!page?.more});
      }
    }catch{
      if(!ctl.signal.aborted){setPage(undefined);warn(true);}
    }finally{
      if(!ctl.signal.aborted){pending.current=null;wait(false);choose(undefined);}
    }
  }
  const index=page?.index;
  return <section className="sp-pr-block sp-knowledge-review">
    {busy && <p role="status">Checking stored files…</p>}
    {error && <p role="alert">Couldn’t verify the project list or file. Close and reopen to check again.</p>}
    {page && !index && <p>No files outside the current project list.</p>}
    {index && <>
      <p>BB isn’t listing <bdi>{index.projectId}</bdi>. The project may still exist. Remove only copies you no longer need.</p>
      {selected?<div>
        <p>Permanently remove <bdi>{selected.name}</bdi> ({bytes(selected.bytes)}) from Superpowers?</p>
        <div className="sp-pr-actions">
          <button type="button" disabled={busy} onClick={()=>choose(undefined)}>Cancel</button>
          <button type="button" className="sp-pr-primary" disabled={busy} onClick={()=>void run({
            action:"remove-unlisted",projectId:index.projectId,id:selected.id,digest:selected.digest,confirm:true,
          })}>Confirm removal</button>
        </div>
      </div>:<>
        {index.files.length?<ul>{index.files.map(file=><li key={file.id}>
          <strong>{file.name}</strong><small>{bytes(file.bytes)}</small>
          <button type="button" className="sp-pr-link" disabled={busy} aria-label={"Remove "+file.name}
            onClick={()=>choose(file)}>Remove</button>
        </li>)}</ul>:<p role="status">Last file removed.</p>}
        {page?.more && <button type="button" className="sp-pr-link" disabled={busy}
          onClick={()=>void run({action:"review",after:index.projectId})}>Next project <Icon name="ChevronRight"/></button>}
      </>}
    </>}
  </section>;
}
