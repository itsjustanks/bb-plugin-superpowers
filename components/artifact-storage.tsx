import { useEffect, useRef, useState } from "react";
import { useBbNavigate, useComposer, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { CatalogueChat } from "@/lib/artefacts";
import { classifyWorkingFile, formatSize, storagePath, storageReview, usage, type Usage, type Measure } from "@/lib/artifact-review";
import { appendToDraft } from "@/lib/composer-action";
import { changeOutput, observeOutputs, outputNotice, readOutputs } from "@/lib/output-pins";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";
import { HistoryUsage } from "./history-usage";
import { Handoff } from "./artifact-handoff";

type Props = {
  chats: CatalogueChat[];
  projects: Map<string,string>;
  threadId?: string;
  projectId?: string;
  archived: boolean;
};

function Policy({policy}: {policy: Usage["policy"]}) {
  const days = (n:number|null) => n ? n+" day"+(n===1?"":"s") : "Off";
  return <details className="sp-art-policy">
    <summary>What happens on archive?</summary>
    {policy ? <>
      <p>{policy.deleteStorageOnArchive
        ? "BB is set to delete thread storage on archive. Save important files somewhere durable first."
        : "BB is set to keep thread storage on archive. Archiving alone won’t reclaim those files."}</p>
      <dl>
        <div><dt>Auto-archive after inactivity</dt><dd>{days(policy.archiveAfterDays)}</dd></div>
        <div><dt>Move archived chats to cold storage</dt><dd>{days(policy.coldStoreAfterDays)}</dd></div>
        <div><dt>Delete archived chats</dt><dd>{days(policy.deleteAfterDays)}</dd></div>
      </dl>
    </> : <p>Current retention settings are unavailable.</p>}
    <p>Context compaction shortens the conversation sent to a model. Files follow BB’s Storage &amp; Retention settings.
      A pin points to the original and won’t protect it from deletion.</p>
  </details>;
}

function ReviewRequest({chat}:{chat:CatalogueChat}) {
  const c = useComposer();
  if (c.scope.kind!=="thread" || c.scope.threadId!==chat.id || c.scope.projectId!==chat.projectId ||
    c.scope.environmentId!==(chat.environment?.id??null) || chat.isArchived) return null;
  const owner = {...c.scope,key:c.key};
  const added = c.text.includes(storageReview);
  return <button type="button" className="sp-art-button" disabled={added || c.isSubmitting} onClick={()=>{
    try {
      if (c.text.includes(storageReview)) return;
      if (!appendToDraft(c,owner,storageReview)) throw Error();
      toast.success("Review request added to the draft.");
    } catch { toast.error("Reopen Artifacts in the right chat."); }
  }}>{added?"Added to draft":"Draft a storage review"}</button>;
}

const limit = 120;
type FileRow = {path:string; kind:"output"|"work"};
type Result = {query:string; rows:FileRow[]; cut:boolean; failed?:boolean};

function Files({chat}:{chat:CatalogueChat}) {
  const api=useSdk();
  const sdk=useRef(api);
  sdk.current=api;
  const navigate=useBbNavigate();
  const [term,search]=useState("");
  const [result,show]=useState<Result>();
  const [showWork,expand]=useState(false);
  const [pins,update]=useState<Set<string>>();
  const [busy,setBusy]=useState<string>();
  const pending=useRef(false);
  const query=term.trim();
  const threadId=chat.id;
  useEffect(()=>{
    const ctl=new AbortController();
    const {signal}=ctl;
    let version=0;
    async function load() {
      const mine=++version;
      try {
        const data=await sdk.current.threads.getPluginMetadata({threadId,signal});
        if (signal.aborted || version!==mine) return;
        update(new Set(readOutputs(data).flatMap(({target})=>target.kind==="thread-storage"?[target.path]:[])));
      } catch { if (!signal.aborted && version===mine) update(undefined); }
    }
    void load();
    const off=observeOutputs(id=>{ if (id===threadId) void load(); });
    return ()=>{ ctl.abort(); off(); };
  },[threadId]);

  useEffect(()=>{
    const ctl=new AbortController();
    const {signal}=ctl;
    const timer=setTimeout(async()=>{
      try {
        const page=await sdk.current.threads.storagePaths({threadId,...(query ? {query} : {}),limit,includeFiles:true,includeDirectories:false,signal});
        if (signal.aborted) return;
        const paths=new Set<string>();
        const rows:FileRow[]=[];
        for (const entry of page.paths.slice(0,limit)) {
          const {path}=entry;
          if (entry.kind!=="file" || paths.has(path) || entry.name!==path.split("/").at(-1)) continue;
          const kind=classifyWorkingFile(path);
          if (kind) { rows.push({path,kind}); paths.add(path); }
        }
        show({query,rows,cut:!!page.truncated || page.paths.length>limit});
      } catch { if (!signal.aborted) show({query,rows:[],cut:false,failed:true}); }
    },220);
    return ()=>{ clearTimeout(timer); ctl.abort(); };
  },[threadId,query]);

  function open(path:string) {
    try {
      const target={kind:"thread-storage" as const,threadId,path};
      if (navigate.experimental_openFilePreview({target,location:null})) return;
    } catch { /* Access stays with BB. */ }
    toast.error("BB couldn’t open this file.");
  }
  async function pin(path:string) {
    if (pending.current || !pins || pins.has(path) || chat.isArchived) return;
    pending.current=true;
    setBusy(path);
    try {
      const status=await changeOutput(sdk.current.threads,threadId,{kind:"pin",target:{kind:"thread-storage",path}});
      if (status==="pinned" || status==="already") toast.success("Pinned to Artifacts.");
      else toast.error(outputNotice[status]);
    } finally { pending.current=false; setBusy(undefined); }
  }
  const current=result?.query===query ? result : undefined;
  const files=current?.rows.filter(r=>r.kind==="output")??[];
  const work=current?.rows.filter(r=>r.kind==="work")??[];
  function list(rows:FileRow[]) {
    return <ul className="sp-art-files">{rows.map(({path})=><li key={path}>
      <button type="button" className="sp-art-filename" title={path} onClick={()=>open(path)}>
        <strong>{path.split("/").at(-1)}</strong>
        {path.includes("/") && <small>{path.slice(0,path.lastIndexOf("/"))}</small>}
      </button>
      {pins?.has(path) ? <small> Pinned</small> : !chat.isArchived &&
        <button type="button" className="sp-art-button" disabled={!pins || !!busy}
          aria-label={"Pin "+path} onClick={()=>void pin(path)}>{busy===path?"Saving…":"Pin"}</button>}
    </li>)}</ul>;
  }
  return <div className="sp-art-files-wrap">
    <p>Grouped by filename. Open a file to check it. Pinning adds a link without copying the file.</p>
    <div className="sp-art-search"><label><Icon name="Search"/>
      <Input type="search" aria-label="Find a file" placeholder="Find a file in this chat"
        maxLength={120} value={term} onChange={e=>{ search(e.target.value); expand(false); }}/>
    </label></div>
    {!current ? <p role="status">Reading filenames…</p> : current.failed
      ? <p role="alert">BB couldn’t list this chat’s files. Check the machine connection.</p>
      : <>
        {!!files.length && <><h3>Possible outputs · {files.length}</h3>{list(files)}</>}
        {!!work.length && <><button type="button" className="sp-art-button" aria-expanded={showWork}
          onClick={()=>expand(!showWork)}>{showWork?"Hide":"Show"} other files · {work.length}</button>
          {showWork && list(work)}</>}
        {!current.rows.length && <p>No matching files in this sample.</p>}
        <p>{current.cut ? "Partial list. Narrow the search for more. " : ""}
          Named pages, hidden files and some sensitive names are excluded. No files are removed.</p>
      </>}
  </div>;
}

function StorageDetail({chat,local,size}:{chat:CatalogueChat; local:boolean; size?:Measure}) {
  const [detail,show]=useState<"files"|"handoff">();
  const review=detail==="files";
  const brief=detail==="handoff";
  return <div className="sp-art-details">
    <HistoryUsage chat={chat} size={size}/>
    <div className="sp-art-actions">
      {chat.environment && <button type="button" className="sp-art-button" aria-expanded={review}
        onClick={()=>show(review?undefined:"files")}>{review?"Close file review":"Review files"}</button>}
      {!local && <button type="button" className="sp-art-button" aria-expanded={brief}
        onClick={()=>show(brief?undefined:"handoff")}>{brief?"Close handoff":"Prepare handoff"}</button>}
      {local && <ReviewRequest chat={chat}/>}
    </div>
    {review && chat.environment && <Files chat={chat}/>}
    {brief && <Handoff chat={chat}/>}
  </div>;
}

export function ArtifactStorage({chats,projects,threadId,projectId,archived}:Props) {
  const [data,setData]=useState<Usage|null>();
  const [picked,choose]=useState<string>();
  const [count,more]=useState(20);
  const navigate=useBbNavigate();
  useEffect(()=>{
    const ctl=new AbortController();
    const {signal}=ctl;
    const params=new URLSearchParams({archived:archived?"1":"0"});
    if (threadId) params.set("threadId",threadId);
    if (projectId) params.set("projectId",projectId);
    void (async()=>{
      try {
        const result=await fetch("/api/v1/plugins/superpowers/http"+storagePath+"?"+params,{
          credentials:"same-origin",signal,cache:"no-store",
        });
        if (!result.ok) throw Error();
        const parsed=usage.parse(await result.json());
        if (!signal.aborted) setData(parsed);
      } catch { if (!signal.aborted) setData(null); }
    })();
    return ()=>ctl.abort();
  },[threadId,projectId,archived]);
  const rows=chats.map(chat=>{
    const matches=data?.sizes.filter(row=>row.threadId===chat.id && row.projectId===chat.projectId &&
      (!chat.host || chat.host.id===row.hostId));
    return {chat,size:matches?.length===1?matches[0]:undefined};
  }).sort((a,b)=>(b.size?.bytes??-1)-(a.size?.bytes??-1));
  const max=rows[0]?.size?.bytes || 1;
  const measured=rows.filter(r=>r.size).length;
  const worktrees=new Set(chats.flatMap(c=>c.environment?.isWorktree && c.environment.id ? [c.environment.id] : []));
  const fileBytes=rows.reduce((sum,row)=>sum+(row.size?.bytes??0),0);
  return <div className="sp-art-sizes">
    <div className="sp-art-size-help">
      {!projectId && <h3>{threadId ? "Thread storage" : "Storage by chat"}</h3>}
      {data===undefined ? <p role="status">Checking the last BB report…</p> : data===null ?
        <p role="status">No storage report available. Check BB’s Storage &amp; Retention plugin as the owner.</p> :
        <p>BB reports working files for up to 20 of the largest chats per machine. History and checkouts are separate.</p>}
    </div>
    {!threadId && data && !!rows.length && <dl className="sp-storage-summary">
      <div><dt>Working files</dt><dd>{measured?formatSize(fileBytes)+" measured":"Unknown"}</dd></div>
      <div><dt>Chats measured</dt><dd>{measured} / {rows.length}</dd></div>
      <div><dt>Linked worktrees</dt><dd>{worktrees.size}</dd></div>
    </dl>}
    <Policy policy={data?.policy??null}/>
    {!rows.length && <p>No chats match the filters.</p>}
    <ul className="sp-art-sizes-list">{rows.slice(0,count).map(({chat,size})=>{
      const opened=!!threadId || picked===chat.id;
      return <li key={chat.id}>
        <div className="sp-art-measure">
          <button type="button" disabled={!!threadId} aria-expanded={opened}
            onClick={()=>choose(opened?undefined:chat.id)}>
            <span><strong>{chat.displayTitle}</strong>
              <small>{projects.get(chat.projectId)}{size && " · "+new Date(size.scannedAt).toLocaleDateString()}</small></span>
            <span>{size ? formatSize(size.bytes) : data===undefined?"…":"Unmeasured"}</span>
            {!threadId && <Icon name={opened?"ChevronDown":"ChevronRight"}/>}
          </button>
          {!threadId && <button type="button" className="sp-art-link" title="Open chat"
            aria-label={"Open chat · "+chat.displayTitle} onClick={()=>navigate.toThread(chat.id)}>
            <Icon name="ArrowUpRight"/></button>}
        </div>
        {!threadId && size && <div className="sp-art-bar" aria-hidden="true">
          <span style={{width:100*size.bytes/max+"%"}}/></div>}
        {opened && <StorageDetail key={JSON.stringify([chat.id,chat.environment?.id,chat.projectId,archived])} chat={chat} local={!!threadId} size={size}/>}
      </li>;
    })}</ul>
    {rows.length>count && <button className="sp-art-button" type="button" onClick={()=>more(n=>n+20)}>Show more chats</button>}
  </div>;
}
