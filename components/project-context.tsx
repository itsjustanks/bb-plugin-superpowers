import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  experimental_FilePreview as FilePreview, useBbNavigate, useSdk, type PluginSidebarProject as Project, type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  checkout, editableText, projectSkillPath, projectSkills, readProjectDoc, recheckCheckout, saveProjectDoc,
  type Checkout, type DocumentTarget, type ProjectDoc, type ProjectSkill,
} from "@/lib/project-context";
import { folderResult, previewTarget, requestGuide } from "@/lib/project-guides";
import { documents, isRootGuide, rootGuides } from "@/lib/project-documents";
import { ProjectGuide } from "./project-guide";
import { ProjectNotes } from "./project-notes";
import { ProjectRename } from "./project-rename";
import { ProjectKnowledge } from "./project-knowledge";
import { ProjectSources } from "./project-sources";
import { Input } from "./ui/input";
import { Icon } from "./ui/icon";
import "./project-resources.css";

// Render only the response for the current selection, even for a host which
// finishes a directory scan after the user has changed checkouts.
function useRead<T>(key:string,load:(signal:AbortSignal)=>Promise<T>,{delay=0,active=true}={}) {
  const request=useMemo(()=>({key}),[key]);
  const [data,show]=useState<{request:typeof request;result:T|null}>();
  useEffect(()=>{
    // Pause hidden panels without losing the revision behind an open draft.
    if(!active || request===data?.request)return;
    const controller=new AbortController();
    const signal=controller.signal;
    const timeout=setTimeout(()=>{
      void load(signal).then(result=>{if(!signal.aborted)show({request,result});})
        .catch(()=>{if(!signal.aborted)show({request,result:null});});
    },delay);
    return ()=>{clearTimeout(timeout);controller.abort();};
  },[request,active]);
  return request===data?.request?data.result:undefined;
}

type Open=(target:DocumentTarget)=>void;
const basename=(path:string)=>path.split(/[/\\]/).filter(Boolean).at(-1);
const label=(s:Checkout)=>[basename(s.root),s.branch].filter(Boolean).join(" · ");

type GuideTab = "context" | "skills" | "files";
type GuideProps = {
  project: Project; threads: Thread[]; current?: Thread; onReading?: (open: boolean) => void;
  onNavigate?: (tab: "knowledge" | "skills" | "memory") => void;
  tab: GuideTab | null; selected?: string; select: (id: string) => void; inChat: boolean;
};

export function ProjectContext(props:GuideProps) {
  return <Context key={props.project.id} {...props}/>;
}

function Context({project,threads,current:parent,onReading,onNavigate,tab,selected,select,inChat}:GuideProps) {
  const visible=(t:Thread)=>t.projectId===project.id && !t.isHidden && !t.isArchived && t.archivedAt==null;
  const current=parent && visible(parent)?parent:undefined;
  const sources=new Map<string,Thread>();
  for(const t of current?[current,...threads]:threads){
    const env=t.environment;
    if(visible(t) && env?.id && !sources.has(env.id))sources.set(env.id,t);
  }
  const [writing, keepNotes] = useState(false);
  const [renaming,keepName]=useState(false);
  const [adding,keepUpload]=useState(false);
  const [attempt,refresh]=useState(0);
  const sdk=useSdk();
  const [doc,open]=useState<{source:Checkout;target:DocumentTarget;tab:GuideTab}>();
  // An open editor stays with its original checkout even if a new
  // orchestrator takes over. Never substitute a new workspace for the old.
  const choice=selected??(doc?doc.source.environmentId:current?.environment?.id)??"";
  const row=sources.get(choice);
  const key=JSON.stringify([project.id,project.isPersonal,choice,!!row,row?.host?.id,row?.environment?.path,row?.environment?.branchName,attempt]);
  const scroll=useRef<HTMLDivElement>(null);
  const opener=useRef<HTMLElement|null>(null);
  const source=useRead(key,async signal=>{
    if(!choice && project.isPersonal || (choice && !row))throw Error();
    const s=await checkout(sdk,project.id,choice||null,signal);
    if(row?.host?.id && row.host.id!==s.hostId)throw Error();
    if(row?.environment?.path && row.environment.path!==s.root)throw Error();
    if(row?.environment?.branchName && row.environment.branchName!==s.branch)throw Error();
    return s;
  },{active:!!tab});
  const reading = !!doc && doc.tab===tab;
  const sameCheckout=!!source && !!doc && source.hostId===doc.source.hostId && source.root===doc.source.root &&
    source.environmentId===doc.source.environmentId && source.branch===doc.source.branch;
  const inProgress = !!doc || writing || renaming || adding;
  useLayoutEffect(()=>{onReading?.(inProgress);},[inProgress,onReading]);
  function back(saved:boolean){
    open(undefined);
    if(saved)refresh(a=>a+1);
    requestAnimationFrame(()=>{
      (opener.current?.isConnected?opener.current:scroll.current)?.focus();
    });
  }
  function inspect(target:DocumentTarget) {
    opener.current=document.activeElement as HTMLElement;
    if (doc) {
      toast.message("Finish the open document in "+doc.tab+" first.");
      return;
    }
    if (source && tab) open({source,target,tab});
  }
  return <>
  {doc && <div hidden={!reading}>
    {"file" in doc.target?<ProjectGuide source={doc.source} file={doc.target.file} active={reading}
      current={sameCheckout} close={back} back={doc.tab==="files"?"Files":"Context"}/>:
      <Reader source={doc.source} target={doc.target} close={back} origin={doc.tab} active={reading} current={sameCheckout}/>}
  </div>}
  <div className="sp-pr-context" hidden={reading || !tab} ref={scroll} tabIndex={-1}>
    <div className="sp-pr-source">
      <Icon name="GitBranch"/>
      <div>
        <strong>{source?label(source):"Project checkout"}</strong>
        <small title={source?.root}>{source?(source.environmentId?"Chat workspace":"Project source"):
          (project.isPersonal?"Choose a chat with a workspace.":"Main folder only")}</small>
      </div>
      {!!sources.size && <select disabled={!!doc} value={choice} aria-label="Project checkout" onChange={e=>select(e.target.value)}>
        <option value="" disabled={project.isPersonal}>{project.isPersonal?"Choose a chat":"Project source"}</option>
        {choice && !row && <option value={choice} disabled>Checkout unavailable</option>}
        {[...sources].map(([id,t])=><option key={id} value={id}>
          {[t.displayTitle,t.environment?.branchName || t.environment?.name || basename(t.environment?.path??"")].filter(Boolean).join(" · ")}
        </option>)}
      </select>}
      <button type="button" className="sp-pr-icon" disabled={!!doc} aria-label="Refresh project context" onClick={()=>refresh(a=>a+1)}>
        <Icon name="ArrowReloadHorizontal"/>
      </button>
    </div>
    {source===undefined?<p role="status">Checking the workspace…</p>:source===null &&
      <p role="alert">{project.isPersonal && !choice?"Personal has no shared project folder. Open a chat with a checkout to see its files.":
        "This checkout is unavailable. Check the machine or choose another workspace."}</p>}
    <div className="sp-pr-panels sp-pr-single">
      {tab==="context" && <Resources ready={!!source} open={inspect} onNavigate={onNavigate} busy={inProgress}/>}
      {tab==="skills" && source && <SkillList key={key} source={source} open={inspect} active={!reading}/>}
      {tab==="files" && source && !reading && <Folder key={key} source={source} open={inspect}/>}
    </div>
  </div>
  {(writing || renaming || adding || tab==="context") && <div className="sp-pr-profile" hidden={tab!=="context" || reading}>
    {!project.isPersonal && <ProjectRename projectId={project.id} name={project.name} onWriting={keepName}/>}
    <ProjectNotes projectId={project.id} threads={threads} current={current} inChat={inChat} onWriting={keepNotes}/>
    {!onNavigate && <ProjectKnowledge projectId={project.id} current={current} inChat={inChat} onWriting={keepUpload}/>}
  </div>}
  {tab==="context" && !reading && <ProjectSources projectId={project.id} threadId={current?.id}
    key={JSON.stringify([current?.id,current?.providerId,current?.parentThreadId,current?.sourceThreadId,current?.originKind,
      current?.environment?.id,current?.host?.id,
      current?.environment?.path,current?.environment?.branchName])} navigationDisabled={inProgress}/>}
  </>;
}

const destinations=[
  ["skills","Skills","Layers","Browse this checkout"],
  ["knowledge","Knowledge","Folder","Private reference files"],
  ["memory","Memory","BookOpen","Memories and working agreements"],
] as const;

function Resources({ready,open,onNavigate,busy}:Pick<GuideProps,"onNavigate"> & {ready:boolean;open:Open;busy:boolean}){
  return <section className="sp-pr-block sp-resources" aria-label="Project resources">
    <h3>Project guides</h3>
    <div className="sp-pr-docs sp-resource-list sp-guide-list">
      {rootGuides.map(file=>{
        const {label,icon}=documents[file];
        return <button key={file} type="button" data-doc={file} disabled={!ready || busy} onClick={()=>open({file})}>
          <span className="sp-doc-icon" aria-hidden="true">
            {icon==="shield"?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
              strokeLinecap="round" strokeLinejoin="round"><path d="M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5Z"/><path d="m9 12 2 2 4-4"/></svg>:
              <Icon name={icon}/>}
          </span>
          <span><strong>{file}</strong><small>{label}</small></span>
          <Icon name="ChevronRight"/>
        </button>;
      })}
    </div>
    <div className="sp-pr-docs sp-resource-list sp-workspace-guide">
      <button type="button" data-doc=".bb/AGENTS.md" disabled={!ready || busy} onClick={()=>open({file:".bb/AGENTS.md"})}>
        <Icon name="Folder"/><span><strong>.bb/AGENTS.md</strong><small>BB workspace instructions · Read only</small></span>
        <Icon name="ChevronRight"/>
      </button>
    </div>
    {onNavigate && <div className="sp-pr-docs sp-resource-list sp-resource-tabs">
      {destinations.map(([tab,name,icon,hint])=>
        <button key={tab} type="button" disabled={busy} onClick={()=>onNavigate(tab)}>
          <Icon name={icon}/><span><strong>{name}</strong><small>{hint}</small></span>
          <Icon name="ChevronRight"/>
        </button>)}
    </div>}
    {busy?<p role="status">Finish your edits before opening another resource.</p>:
      <p>Check Context sources for agent instructions. Bot rules live in Bot settings.</p>}
  </section>;
}

const origins=[
  ["bb-project","BB"],["shared-project","Shared"],["provider-project","Provider"],
] as const;

function SkillList({source,open,active}:{source:Checkout;open:Open;active:boolean}){
  const sdk=useSdk();
  const skills=useRead("skills",async signal=>{
    const items=await projectSkills(sdk,source,signal);
    await recheckCheckout(sdk,source,signal);
    return items;
  },{active});
  const [query,search]=useState("");
  const term=query.trim().toLocaleLowerCase();
  const visible=!term?skills:skills?.filter(item=>
    [item.name,item.description,projectSkillPath(source,item),...item.providers]
      .some(value=>value?.toLocaleLowerCase().includes(term)));
  return <section className="sp-pr-block sp-skills" aria-label="Project skills">
    <div className="sp-pr-title">
      <h3>Project skills</h3>
      {skills && <small role="status">{term?visible?.length+" of ":""}{skills.length} available</small>}
    </div>
    {skills===undefined?<p role="status">Checking project skills…</p>:!skills?
      <p role="alert">BB couldn’t list skills for this checkout. Check the selected machine.</p>:
      !skills.length?<p>BB found no project skills in this checkout.</p>:<>
        <p>BB lists these skills for this checkout. Which ones an agent loads depends on the provider and task.</p>
        {skills.length>4 && <Input type="search" aria-label="Find project skills" placeholder="Find project skills"
          value={query} onChange={e=>search(e.target.value)}/>}
        {!visible?.length && <p>No matching project skills.</p>}
        {origins.map(([scope,name])=>{
          const rows=visible?.filter(item=>item.scope===scope);
          return rows?.length?<SkillGroup key={scope} name={name} rows={rows} source={source} open={open}/>:null;
        })}
      </>}
  </section>;
}

function SkillGroup({name,rows,source,open}:{name:string;rows:ProjectSkill[];source:Checkout;open:Open}){
  const [limit,extend]=useState(12);
  return <section className="sp-skill-group" aria-label={name}>
    <h4>{name} <span>{rows.length}</span></h4>
    <div className="sp-pr-docs sp-skill-list">
      {rows.slice(0,limit).map(item=><button type="button" key={item.id} data-doc={item.id} onClick={()=>open({skill:item})}>
        <span><strong dir="auto">{item.name}</strong>
          {item.description && <small dir="auto">{item.description}</small>}
          <small className="sp-skill-path">{projectSkillPath(source,item)}</small>
          {!!item.providers.length && <small>{item.providers.join(" · ")}</small>}
        </span>
        <Icon name="ChevronRight"/>
      </button>)}
    </div>
    {rows.length>limit && <button type="button" className="sp-pr-link" onClick={()=>extend(n=>n+12)}>More {name} skills</button>}
  </section>;
}

function Folder({source:s,open}:{source:Checkout;open:Open}) {
  const nav=useBbNavigate();
  const [folder,browse]=useState("");
  const [term,search]=useState("");
  const [limit,extend]=useState(45);
  const query=term.trim();
  const data=useRead(JSON.stringify([folder,query]),async signal=>
    folderResult.parse(await requestGuide({action:"list",source:s,folder,query},signal)),{delay:query?230:0});
  const [preview,show]=useState<string>();
  const request=useRef<AbortController>(undefined);
  const trigger=useRef<HTMLButtonElement>(null);
  const lastPath=useRef<string>(undefined);
  const top=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>()=>request.current?.abort(),[folder,term]);
  useLayoutEffect(()=>{
    if(preview)top.current?.focus();
    else trigger.current?.focus();
  },[preview]);
  function go(path:string){
    browse(path);search("");extend(45);
    top.current?.focus();
  }
  async function view(path:string){
    request.current?.abort();
    if(isRootGuide(path) || path===".bb/AGENTS.md"){open({file:path});return;}
    const {signal}=request.current=new AbortController();
    try {
      await requestGuide({action:"preview",source:s,path},signal);
      if(signal.aborted)return;
      const target=previewTarget(s,path);
      // A plugin page or compact surface may decline a separate side panel.
      try {if(nav.experimental_openFilePreview({target,location:null}))return;}
      catch { /* Unavailable side panel. Fall through to BB's embedded preview. */ }
      lastPath.current=path;
      show(path);
    }catch{
      if(!signal.aborted)toast.error("Couldn’t open this file. Refresh the checkout and try again.");
    }
  }
  if(preview)return <section className="sp-pr-block sp-guide-preview">
    <button type="button" className="sp-pr-link" onClick={()=>show(undefined)}><Icon name="ChevronLeft"/>Files</button>
    <h3 ref={top} tabIndex={-1}>{preview}</h3>
    <div><FilePreview target={previewTarget(s,preview)} renderPreview={({content})=><pre>{content}</pre>}/></div>
  </section>;
  const parts=folder?folder.split("/"):[];
  return <section className="sp-pr-block sp-pr-folder">
    <div className="sp-pr-title"><h3 ref={top} tabIndex={-1}>Files</h3>
      {!!folder && <button type="button" className="sp-pr-link" onClick={()=>go(parts.slice(0,-1).join("/"))}><Icon name="ChevronLeft"/>Up one level</button>}</div>
    <Input type="search" aria-label="Find in folder" maxLength={160} value={term} placeholder="Find a file or folder"
      onChange={e=>{search(e.target.value);extend(45);}}/>
    <div className="sp-pr-crumbs"><button type="button" onClick={()=>go("")}>Root</button>
      {parts.map((name,i)=><button type="button" key={i} onClick={()=>go(parts.slice(0,i+1).join("/"))}>/ {name}</button>)}
    </div>
    {data===undefined?<p role="status">Reading folder…</p>:!data?<p role="alert">Couldn’t read this folder.</p>:<>
      {!data.rows.length && <p>{query?"No matches here.":"No files listed in this folder."}</p>}
      <ul>{data.rows.slice(0,limit).map(item=><li key={item.path}>
        <button type="button" ref={item.path===lastPath.current?trigger:undefined}
          onClick={()=>item.kind==="directory"?go(item.path):void view(item.path)}>
          <Icon name={item.kind==="directory"?"Folder":"FileText"}/><span>{item.name}</span>
          <Icon name={item.kind==="directory"?"ChevronRight":"ArrowUpRight"}/>
        </button></li>)}</ul>
      {data.rows.length>limit && <button type="button" className="sp-pr-link" onClick={()=>extend(n=>n+45)}>More entries</button>}
      {data.truncated && <small>Partial list. Search or open a folder to narrow it down.</small>}
    </>}
  </section>;
}

function Reader({source,target,close,origin,active,current}:{
  origin:GuideTab;source:Checkout;target:{skill:ProjectSkill};close:(changed:boolean)=>void;active:boolean;current:boolean;
}){
  const sdk=useSdk();
  const result=useRead("document",signal=>readProjectDoc(sdk,source,target,signal),{active:active && current});
  const [saved,update]=useState<ProjectDoc>();
  const [edit,change]=useState<string>();
  const [busy,wait]=useState(false);
  const [failed,fail]=useState(false);
  const pending=useRef<AbortController>(undefined);
  const dispatched=useRef(false);
  useLayoutEffect(()=>()=>pending.current?.abort(),[current]);
  useLayoutEffect(()=>{
    // After dispatch the SDK cannot cancel the write. Retain its result
    // across a tab switch instead of showing the old revision as a failure.
    if(!active && !dispatched.current)pending.current?.abort();
  },[active]);
  const heading=useRef<HTMLHeadingElement>(null);
  const path=projectSkillPath(source,target.skill);
  const doc=saved??result;
  const content=edit!==undefined && doc?.text.includes("\r\n")?edit.replace(/\r?\n/g,"\r\n"):edit;
  const changed=content!==undefined && content!==doc?.text;
  useLayoutEffect(()=>{heading.current?.focus();},[]);
  async function save(){
    if(!active || !current || !changed || pending.current || !content?.trim() || failed || !doc)return;
    const {signal}=pending.current=new AbortController();
    wait(true);
    try {
      // The SDK write has no abort signal. Recheck after the asynchronous
      // skill lookup, immediately before committing the revision.
      const updated=await saveProjectDoc({
        projects:sdk.projects,environments:sdk.environments,files:sdk.files,system:sdk.system,
        skills:{
          ...sdk.skills,
          list:args=>sdk.skills.list({...args,signal}),
          update:async args=>{
            await recheckCheckout(sdk,source,signal);
            signal.throwIfAborted();
            dispatched.current=true;
            return sdk.skills.update(args);
          },
        },
      },source,target,doc,content,signal);
      signal.throwIfAborted();
      update(updated);
      change(undefined);
      if(heading.current?.getClientRects().length)heading.current.focus({preventScroll:true});
    } catch {if(dispatched.current || !signal.aborted)fail(true);}
    finally {pending.current=undefined;dispatched.current=false;wait(false);}
  }
  return <div className="sp-pr-panels sp-pr-reading">
    <section className="sp-pr-block">
      <div className="sp-pr-title">
        <button type="button" className="sp-pr-link" disabled={busy || changed} onClick={()=>close(!!saved)}><Icon name="ChevronLeft"/>{{context:"Context",skills:"Skills",files:"Files"}[origin]}</button>
        {active && current && doc?.editable && edit===undefined && <button type="button" className="sp-pr-link" onClick={()=>change(doc.text)}>Edit</button>}
      </div>
      <h3 ref={heading} tabIndex={-1}>{path}</h3>
      <small title={source.root}>{label(source)}</small>
      {!current && <p role="alert">The checkout changed. Copy any edits before closing.</p>}
      {!current && edit===undefined?null:doc===undefined?<p role="status">Opening document…</p>:doc===null && edit===undefined?
        <p role="alert">Couldn’t open this document. Check that it exists here, is UTF-8 text and fits within 128 KiB.</p>:
        edit===undefined && doc?<>{saved && <p role="status">Saved to this checkout.</p>}
          <pre>{doc.text || "Empty file"}</pre></>:
        <><textarea autoFocus aria-label="Edit document" spellCheck={false} value={edit??""} readOnly={!current} disabled={busy} onChange={e=>change(e.target.value)}/>
          <p>Saving changes this file for everyone using this checkout. Nothing is committed.</p>
          {!editableText(content??"") && <p role="alert">Use a text file up to 128 KiB.</p>}
          {failed && <p role="alert">Couldn’t confirm the save. Copy your edits and reopen the file to check for changes.</p>}
          <div className="sp-pr-actions">
            <button type="button" disabled={busy} onClick={()=>{change(undefined);fail(false);}}>{changed?"Discard edits":"Cancel"}</button>
            <button type="button" className="sp-pr-primary" disabled={!active || !current || busy || failed || !changed || !content?.trim() || !editableText(content)}
              onClick={()=>void save()}>{busy?"Saving…":"Save changes"}</button>
          </div>
        </>}
    </section>
  </div>;
}
