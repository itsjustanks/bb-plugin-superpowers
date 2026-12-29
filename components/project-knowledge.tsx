import { useId, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { experimental_copyToClipboard, useComposer, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { projectKey } from "@/lib/project-home";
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
  | {kind:"upload";name:string;text:string;bytes:number;digest?:string}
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
  if(!projectKey.safeParse(projectId).success)return null;
  const chat=inChat?current:undefined;
  if(inChat && (!chat || chat.isArchived || chat.isHidden || chat.archivedAt!=null || chat.projectId!==projectId))return null;
  const env=chat?.environment;
  const scope=JSON.stringify([projectId,chat?.id,chat?.host?.id,env?.id,env?.path,env?.branchName]);
  return <Library key={scope} scope={chat?scope:undefined} projectId={projectId} current={chat} onWriting={onWriting}/>;
}

// BB replaces the entire tab when switching between the drawer and the
// desktop pane. Carry just one local review across that boundary in memory.
type Upload=Extract<View,{kind:"upload"}>;
let folded:{scope:string;review:Upload;until:number;timer:number}|undefined;
function carryReview(scope:string,review:Upload){
  window.clearTimeout(folded?.timer);
  folded={scope,review,until:Date.now()+120_000,
    timer:window.setTimeout(()=>{folded=undefined;},120_000)};
}
function takeReview(scope:string){
  if(folded?.scope!==scope)return;
  const saved=folded;
  window.clearTimeout(saved.timer);
  folded=undefined;
  if(saved.until>Date.now())return saved.review;
}

// Preview uses the same filename, text and quota checks as the store. Only
// the confirmed upload sends content. The store rechecks collisions atomically.
function checkFile<T extends Pick<File,"name"|"size">>(file:T,files:ReferenceFile[]){
  const name=knowledgeName.safeParse(file.name);
  if(!name.success)return "Choose a supported file with a simple name. Keep credentials and environment files out.";
  if(!file.size || file.size>FILE_BYTES)return "Choose a nonempty file up to 64 KiB.";
  if(files.length>=FILE_COUNT || usedBytes(files)+file.size>LIBRARY_BYTES)return "This file would exceed the project limit.";
  if(files.some(f=>f.name.toLowerCase()===name.data.toLowerCase()))return "That name is already in use. Rename the file first.";
  return {file,name:name.data};
}

type Selection={file:File;name:string};

async function preview({file,name}:Selection,files:ReferenceFile[],signal:AbortSignal){
  const buffer=await file.arrayBuffer();
  signal.throwIfAborted();
  if(buffer.byteLength!==file.size)throw Error();
  const text=knowledgeText.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(buffer));
  let digest:string|undefined;
  if(globalThis.crypto?.subtle){
    const hash=await crypto.subtle.digest("SHA-256",buffer);
    digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
    if(files.some(f=>f.digest===digest))return "This content is already in project knowledge.";
  }
  return {kind:"upload" as const,name,text,bytes:file.size,digest};
}

function DropZone({disabled,select}:{disabled:boolean;select:(files:FileList|null)=>void}){
  const picker=useRef<HTMLInputElement>(null);
  const hint=useId();
  const [over,setOver]=useState(false);
  function drag(event:DragEvent<HTMLButtonElement>){
    event.preventDefault();event.stopPropagation();
    event.dataTransfer.dropEffect=disabled?"none":"copy";
    setOver(!disabled);
  }
  return <>
    <input ref={picker} hidden type="file" aria-label="Choose reference file" accept={ACCEPT_FILES}
      disabled={disabled} onChange={event=>{
        select(event.currentTarget.files);
        event.currentTarget.value="";
      }}/>
    <button type="button" className="sp-knowledge-drop" aria-disabled={disabled}
      data-over={over && !disabled || undefined} aria-describedby={hint} aria-label="Drop a file or browse"
      onClick={()=>{if(!disabled)picker.current?.click();}}
      onDragEnter={drag} onDragOver={drag} onDragLeave={()=>setOver(false)}
      onDrop={event=>{
        event.preventDefault();event.stopPropagation();setOver(false);
        if(disabled)return;
        const transfer=event.dataTransfer;
        const folder=transfer.items?.[0]?.webkitGetAsEntry?.()?.isDirectory;
        select(folder?null:transfer.files);
      }}>
      <Icon name="FileText"/>
      <span>{over && !disabled?"Drop to review":<>Drop a file or <u>browse</u></>}</span>
      <small id={hint}>TXT, MD, MDX, CSV or JSON · Up to 64 KiB</small>
    </button>
  </>;
}

const progress={
  list:"Loading files…",read:"Opening file…",check:"Checking file on this device…",
  upload:"Uploading file…",remove:"Removing file…",
};

function Library({projectId,current,onWriting,scope}:Omit<Props,"inChat">&{scope?:string}){
  const [files,setFiles]=useState<ReferenceFile[]>();
  const [view,show]=useState<View>();
  const [operation,wait]=useState<keyof typeof progress>();
  const busy=!!operation;
  const [error,warn]=useState("");
  const [notice,report]=useState("");
  const pending=useRef<AbortController|null>(null);
  const review=useRef<{drawer:boolean;value:Upload}|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const writing=operation==="check" || view?.kind==="upload" || view?.kind==="remove";
  useLayoutEffect(()=>{onWriting?.(writing);},[writing,onWriting]);
  useLayoutEffect(()=>()=>onWriting?.(false),[onWriting]);
  useLayoutEffect(()=>{
    review.current=scope && view?.kind==="upload" && !busy && !error
      ?{drawer:window.innerWidth<=767,value:view}:null;
  },[scope,view,busy,error]);
  useLayoutEffect(()=>()=>{
    const local=review.current;
    if(scope && local && !pending.current && local.drawer!==(window.innerWidth<=767))carryReview(scope,local.value);
  },[scope]);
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

  function dismiss(){
    change();
    if(error)void run({action:"list",projectId});
  }

  function select(selection:FileList|null){
    if(pending.current || !files || full || view)return;
    if(!selection || selection.length!==1 || !(selection[0] instanceof File)){
      report("");warn("Choose one file at a time. Folders can’t be uploaded.");return;
    }
    const checked=checkFile(selection[0],files);
    if(typeof checked==="string"){
      report("");warn(checked);return;
    }
    void run(checked);
  }

  async function run(cmd:KnowledgeRequest|Selection){
    if(pending.current)return;
    const ctl=new AbortController();
    pending.current=ctl;
    wait("file" in cmd?"check":cmd.action);warn("");report("");
    try{
      if("file" in cmd){
        if(!files)return;
        const result=await preview(cmd,files,ctl.signal);
        if(ctl.signal.aborted)return;
        if(typeof result==="string")warn(result);
        else change(result);
        return;
      }
      if(cmd.action==="list")setFiles(undefined);
      const result=await request(cmd,ctl.signal);
      if(ctl.signal.aborted)return;
      if("files" in result){
        if(cmd.action==="remove" && result.files.some(f=>f.id===cmd.id))throw Error();
        if(cmd.action==="upload" && (view?.kind!=="upload" || !result.files.some(f=>
          f.name===view.name && f.bytes===view.bytes && (!view.digest || f.digest===view.digest))))throw Error();
        setFiles(result.files);
        if(cmd.action==="list"){
          const saved=scope && takeReview(scope);
          if(saved){
            const checked=checkFile({name:saved.name,size:saved.bytes},result.files);
            if(typeof checked==="string")warn(checked);
            else if(saved.digest && result.files.some(f=>f.digest===saved.digest))warn("This content is already in project knowledge.");
            else {show(saved);report("Review restored. Nothing has been uploaded.");}
          }
        }else{
          change();
          report(cmd.action==="upload"?cmd.name+" uploaded.":"File removed.");
        }
      }else{
        const file=files?.find(f=>f.id===result.id && f.digest===result.digest);
        if(!file || file.name!==result.name || file.bytes!==result.bytes)throw Error();
        change({kind:"read",file,text:result.text});
      }
    }catch(e){
      if(ctl.signal.aborted)return;
      if(scope && "action" in cmd && cmd.action==="list")takeReview(scope);
      const code=e instanceof Error?e.message:"";
      if(!("file" in cmd) && (code==="403" || code==="404")){
        setFiles(undefined);change();
      }
      warn("file" in cmd?"Choose readable UTF-8 text without binary data or credentials.":
        code==="403"?"Only the BB owner can open project knowledge.":
        code==="409"?"A file with this name or content already exists.":
        code==="413"?"This project has reached its file or storage limit.":
        code==="404"?"This file or project is unavailable. Refresh the list.":
        "Couldn’t confirm the request. Refresh the list before trying again.");
    }finally{
      if(!ctl.signal.aborted){pending.current=null;wait(undefined);}
    }
  }

  const feedback=error?<p role="alert">{error}</p>:
    operation || notice?<p role="status">{operation?progress[operation]:notice}</p>:null;

  return <div className="sp-pr-panels sp-knowledge">
    <section className="sp-pr-block" aria-label="Project knowledge"
      onDragOver={e=>{e.preventDefault();e.stopPropagation();}}
      onDrop={e=>{e.preventDefault();e.stopPropagation();}}
      onKeyDown={e=>{
        if(view && !busy && e.key==="Escape" && !e.nativeEvent.isComposing){
          e.preventDefault();e.stopPropagation();dismiss();
        }
      }}>
      <div className="sp-pr-title" data-library-list={!view || undefined}>
        <h3 tabIndex={-1} ref={heading}>Project knowledge</h3>
        <div className="sp-pr-actions">
          {!view?<button type="button" aria-label="Refresh knowledge files" disabled={busy}
            onClick={()=>void run({action:"list",projectId})}><Icon name="ArrowReloadHorizontal"/></button>
            :view.kind==="read" && <button type="button" onClick={()=>change()}><Icon name="ChevronLeft"/>All files</button>}
        </div>
      </div>
      {!view && feedback}
      {!view && files && <>
        <small>{files.length} / {FILE_COUNT} files · {bytes(total)} of 512 KiB used</small>
        {!!files.length && <ul>{files.map(file=><li key={file.id}>
          <button type="button" className="sp-note-open" disabled={busy}
            onClick={()=>void run({projectId,action:"read",id:file.id,digest:file.digest})}>
            <Icon name="FileText"/><strong>{file.name}</strong><small>{bytes(file.bytes)}</small>
          </button>
          <button type="button" className="sp-pr-icon" disabled={busy} aria-label={"Remove "+file.name}
            onClick={()=>change({kind:"remove",file})}><Icon name="Trash2"/></button>
        </li>)}</ul>}
        <p>Files stay in Superpowers, separate from your repository. Chats only receive text you choose to share.</p>
        {full ? <p>Remove a file to make room.</p> : <DropZone disabled={busy} select={select}/>}
      </>}
      {view?.kind==="read" && <Excerpt file={view.file} text={view.text} current={current}/>}
      {view?.kind==="upload" && <>
        <strong>{view.name} · {bytes(view.bytes)}</strong>
        <textarea readOnly aria-label="Review file before upload" value={view.text}/>
        <p>Review for sensitive details before uploading. Only Superpowers stores this copy.</p>
      </>}
      {view?.kind==="remove" && <p>Remove <bdi>{view.file.name}</bdi> from project knowledge? This cannot be undone.</p>}
      {view && feedback}
      {view && view.kind!=="read" && <div className="sp-pr-actions">
        <button type="button" disabled={busy} onClick={dismiss}>{error?"Refresh":"Cancel"}</button>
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
      Review files from unlisted projects <Icon name={open?"ChevronDown":"ChevronRight"}/>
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
