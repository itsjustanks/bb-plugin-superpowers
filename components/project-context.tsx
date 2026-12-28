import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  useBbNavigate, useSdk, type PluginSidebarProject as Project, type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  checkout, createProjectGuide, editableText, projectFiles, projectSkillPath, projectSkills, readProjectDoc, saveProjectDoc,
  type Checkout, type DocumentTarget, type ProjectDoc,
} from "@/lib/project-context";
import { ProjectNotes } from "./project-notes";
import { ProjectRename } from "./project-rename";
import { ProjectKnowledge } from "./project-knowledge";
import { Input } from "./ui/input";
import { Icon } from "./ui/icon";

// Render only the response for the current selection, even for a host which
// finishes a directory scan after the user has changed checkouts.
function useRead<T>(key:string,load:(signal:AbortSignal)=>Promise<T>,delay=0) {
  const request=useMemo(()=>({key}),[key]);
  const [data,show]=useState<{request:typeof request;result:T|null}>();
  useEffect(()=>{
    const controller=new AbortController();
    const signal=controller.signal;
    const timeout=setTimeout(()=>{
      void load(signal).then(result=>{if(!signal.aborted)show({request,result});})
        .catch(()=>{if(!signal.aborted)show({request,result:null});});
    },delay);
    return ()=>{clearTimeout(timeout);controller.abort();};
  },[request]);
  return request===data?.request?data.result:undefined;
}

type Open=(target:DocumentTarget)=>void;
const basename=(path:string)=>path.split(/[/\\]/).filter(Boolean).at(-1);
const label=(s:Checkout)=>[basename(s.root),s.branch].filter(Boolean).join(" · ");

type GuideTab = "context" | "skills" | "files";
type GuideProps = {
  project: Project; threads: Thread[]; current?: Thread; onReading?: (open: boolean) => void;
  tab: GuideTab | null; selected?: string; select: (id: string) => void; inChat: boolean;
};

export function ProjectContext({project,threads,current,onReading,tab,selected,select,inChat}:GuideProps) {
  const sources=new Map<string,Thread>();
  for(const t of current?[current,...threads]:threads){
    const env=t.environment;
    if(t.projectId===project.id && env?.id && !sources.has(env.id))sources.set(env.id,t);
  }
  const [writing, keepNotes] = useState(false);
  const [renaming,keepName]=useState(false);
  const [adding,keepUpload]=useState(false);
  const [attempt,refresh]=useState(0);
  const sdk=useSdk();
  const choice=selected??current?.environment?.id??"";
  const row=sources.get(choice);
  const key=JSON.stringify([project.id,choice,row?.environment?.path,row?.environment?.branchName,attempt]);
  const [doc,open]=useState<{source:Checkout;target:DocumentTarget;tab:GuideTab}>();
  const scroll=useRef<HTMLDivElement>(null);
  const opener=useRef<HTMLElement|null>(null);
  const source=useRead(key,async signal=>{
    if(!choice && project.isPersonal || (choice && !row))throw Error();
    const s=await checkout(sdk,project.id,choice||null,signal);
    if(row?.environment?.path && row.environment.path!==s.root)throw Error();
    return s;
  });
  const reading = !!doc && doc.tab===tab;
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
  {doc && <div hidden={!reading}><Reader source={doc.source} target={doc.target} close={back} origin={doc.tab}/></div>}
  {(writing || renaming || adding || tab==="context") && <div className="sp-pr-profile" hidden={tab!=="context" || reading}>
    {!project.isPersonal && <ProjectRename projectId={project.id} name={project.name} onWriting={keepName}/>}
    <ProjectNotes projectId={project.id} threads={threads} current={current} inChat={inChat} onWriting={keepNotes}/>
    <ProjectKnowledge projectId={project.id} current={current} inChat={inChat} onWriting={keepUpload}/>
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
    {source===undefined?<p role="status">Checking the workspace…</p>:source===null?
      <p role="alert">{project.isPersonal && !choice?"Personal has no shared project folder. Open a chat with a checkout to see its files.":
        "This checkout is unavailable. Check the machine or choose another workspace."}</p>:
    <div key={key} className="sp-pr-panels sp-pr-single">
      {tab==="context" && <section className="sp-pr-block">
        <h3>Project guides</h3>
        <div className="sp-pr-docs sp-guide-pair">
          {(["AGENTS.md","README.md"] as const).map(file=>
            <button key={file} type="button" data-doc={file} onClick={()=>inspect({file})}>
              <Icon name={file==="AGENTS.md"?"Sparkles":"FileText"}/>
              <span><strong>{file}</strong><small>{file==="AGENTS.md"?"Instructions for agents":"How this project works"}</small></span>
              <Icon name="ChevronRight"/>
            </button>)}
        </div>
      </section>}
      {tab==="skills" && <section className="sp-pr-block">
        <h3>Project skills</h3>
        <SkillList source={source} open={inspect}/>
      </section>}
      {tab==="files" && <Folder source={source} open={inspect}/>}
    </div>}
  </div></>;
}

function SkillList({source,open}:{source:Checkout;open:Open}){
  const sdk=useSdk();
  const skills=useRead("skills",signal=>projectSkills(sdk,source,signal));
  const [query,search]=useState("");
  const [limit,extend]=useState(24);
  if(skills===undefined)return <p role="status">Checking project skills…</p>;
  if(!skills)return <p role="alert">BB couldn’t list skills for this checkout. Check the selected machine.</p>;
  if(!skills.length)return <p>No project skills found. BB looks for project guides in folders such as .bb/skills.</p>;
  const visible=skills.filter(i=>(i.name+" "+(i.description??"")).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <>
    {skills.length>4 && <Input type="search" aria-label="Find project skills" placeholder="Find project skills"
      value={query} onChange={e=>search(e.target.value)}/>}
    {!visible.length && <p>No matching project skills.</p>}
    {(["bb-project","shared-project","provider-project"] as const).map((scope,index)=>{
      const rows=visible.slice(0,limit).filter(i=>i.scope===scope);
      return rows.length?<div key={scope} className="sp-pr-docs">
        <small>{["BB","Shared","Provider"][index]}</small>
        {rows.map(item=><button type="button" key={item.id} data-doc={item.id} onClick={()=>open({skill:item})}>
          <span><strong>{item.name}</strong><small>{item.description || projectSkillPath(source,item)}</small>
            {!!item.providers.length && <small>{item.providers.join(" · ")}</small>}</span>
          <Icon name="ChevronRight"/>
        </button>)}
      </div>:null;
    })}
    {visible.length>limit && <button type="button" className="sp-pr-link" onClick={()=>extend(n=>n+24)}>More skills</button>}
  </>;
}

function Folder({source:s,open}:{source:Checkout;open:Open}) {
  const sdk=useSdk(),nav=useBbNavigate();
  const [folder,browse]=useState("");
  const [term,search]=useState("");
  const [limit,extend]=useState(45);
  const query=term.trim();
  const data=useRead(JSON.stringify([folder,query]),signal=>projectFiles(sdk,s,folder,query,signal),query?230:0);
  const top=useRef<HTMLHeadingElement>(null);
  function go(path:string){
    browse(path);search("");extend(45);
    top.current?.focus();
  }
  function view(path:string){
    if(path==="README.md" || path==="AGENTS.md"){open({file:path});return;}
    try {
      const target=s.environmentId?{kind:"workspace" as const,environmentId:s.environmentId,path}:
        {kind:"host" as const,hostId:s.hostId,path:s.root.replace(/[/\\]+$/,"")+"/"+path};
      if(nav.experimental_openFilePreview({target,location:null}))return;
    } catch { /* The host can decline a preview. */ }
    toast.error("BB couldn’t open this file.");
  }
  const parts=folder?folder.split("/"):[];
  return <section className="sp-pr-block sp-pr-folder">
    <div className="sp-pr-title"><h3 ref={top} tabIndex={-1}>Files</h3>
      {!!folder && <button type="button" className="sp-pr-link" onClick={()=>go(parts.slice(0,-1).join("/"))}><Icon name="ArrowLeft"/>Up one level</button>}</div>
    <Input type="search" aria-label="Find in folder" maxLength={160} value={term} placeholder="Find a file or folder"
      onChange={e=>{search(e.target.value);extend(45);}}/>
    <div className="sp-pr-crumbs"><button type="button" onClick={()=>go("")}>Root</button>
      {parts.map((name,i)=><button type="button" key={i} onClick={()=>go(parts.slice(0,i+1).join("/"))}>/ {name}</button>)}
    </div>
    {data===undefined?<p role="status">Reading folder…</p>:!data?<p role="alert">Couldn’t read this folder.</p>:<>
      {!data.rows.length && <p>{query?"No matches here.":"No files listed in this folder."}</p>}
      <ul>{data.rows.slice(0,limit).map(item=><li key={item.path}>
        <button type="button" onClick={()=>item.kind==="directory"?go(item.path):view(item.path)}>
          <Icon name={item.kind==="directory"?"Folder":"FileText"}/><span>{item.name}</span>
          <Icon name={item.kind==="directory"?"ChevronRight":"ArrowUpRight"}/>
        </button></li>)}</ul>
      {data.rows.length>limit && <button type="button" className="sp-pr-link" onClick={()=>extend(n=>n+45)}>More entries</button>}
      {data.truncated && <small>Partial list. Search or open a folder to narrow it down.</small>}
    </>}
  </section>;
}

function Reader({source,target,close,origin}:{origin:GuideTab;source:Checkout;target:DocumentTarget;close:(changed:boolean)=>void}){
  const sdk=useSdk();
  const result=useRead("document",signal=>readProjectDoc(sdk,source,target,signal));
  const [saved,update]=useState<ProjectDoc>();
  const [edit,change]=useState<string>();
  const [busy,wait]=useState(false);
  const [failed,fail]=useState(false);
  const lock=useRef(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const path="file" in target?target.file:projectSkillPath(source,target.skill);
  const doc=saved??result;
  const content=edit!==undefined && doc?.text.includes("\r\n")?edit.replace(/\r?\n/g,"\r\n"):edit;
  const changed=content!==undefined && content!==doc?.text;
  useLayoutEffect(()=>{heading.current?.focus();},[]);
  async function save(){
    if(!changed || lock.current || !content?.trim() || failed || (!doc && !("file" in target)))return;
    lock.current=true;
    wait(true);
    try {
      if(doc)update(await saveProjectDoc(sdk,source,target,doc,content));
      else if("file" in target)update(await createProjectGuide(sdk,source,target.file,content));
      change(undefined);
      heading.current?.focus();
    } catch {fail(true);}
    finally {lock.current=false;wait(false);}
  }
  return <div className="sp-pr-panels sp-pr-reading">
    <section className="sp-pr-block">
      <div className="sp-pr-title">
        <button type="button" className="sp-pr-link" disabled={busy || changed} onClick={()=>close(!!saved)}><Icon name="ArrowLeft"/>{{context:"Context",skills:"Skills",files:"Files"}[origin]}</button>
        {doc?.editable && edit===undefined && <button type="button" className="sp-pr-link" onClick={()=>change(doc.text)}>Edit</button>}
      </div>
      <h3 ref={heading} tabIndex={-1}>{path}</h3>
      <small title={source.root}>{label(source)}</small>
      {doc===undefined?<p role="status">Opening document…</p>:doc===null && edit===undefined?
        <><p role="alert">Couldn’t open this document. Check that it exists here, is UTF-8 text and fits within 128 KiB.</p>
          {"file" in target && <button className="sp-pr-link" type="button" onClick={()=>change("")}>
            <Icon name="Plus"/>Create {target.file} if missing
          </button>}
        </>:
        edit===undefined && doc?<>{saved && <p role="status">Saved to this checkout.</p>}
          <pre>{doc.text || "Empty file"}</pre></>:
        <><textarea autoFocus aria-label="Edit document" spellCheck={false} value={edit??""} disabled={busy} onChange={e=>change(e.target.value)}/>
          <p>{doc?"Saving changes this file for everyone using this checkout.":"Create only if no file exists in this checkout."} Nothing is committed.</p>
          {!editableText(content??"") && <p role="alert">Use a text file up to 128 KiB.</p>}
          {failed && <p role="alert">Couldn’t confirm the save. Copy your edits and reopen the file to check for changes.</p>}
          <div className="sp-pr-actions">
            <button type="button" disabled={busy} onClick={()=>{change(undefined);fail(false);}}>{changed?"Discard edits":"Cancel"}</button>
            <button type="button" className="sp-pr-primary" disabled={busy || failed || !changed || !content?.trim() || !editableText(content)}
              onClick={()=>void save()}>{busy?"Saving…":doc?"Save changes":"Create file"}</button>
          </div>
        </>}
    </section>
  </div>;
}
