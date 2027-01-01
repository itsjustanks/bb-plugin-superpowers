import { useEffect, useRef, useState } from "react";
import { formatSize, type Measure } from "@/lib/artifact-review";
import { historyChunk, historyPath, type HistoryRequest } from "@/lib/history-usage";
import type { CatalogueChat } from "@/lib/artefacts";
import { Icon } from "./ui/icon";

type Progress = {
  cursor:number; through:number|null; bytes:number; events:number; commandBytes:number;
};
const empty:Progress = {cursor:0,through:null,bytes:0,events:0,commandBytes:0};

export function HistoryUsage({chat,size}:{chat:CatalogueChat; size?:Measure}) {
  const [progress,update] = useState(empty);
  const [phase,setPhase] = useState<"start"|"reading"|"paused"|"error"|"done">("start");
  const job = useRef<AbortController | null>(null);
  const busy = phase==="reading";
  const done = phase==="done";
  const env = chat.environment;
  const workspace = !env ? "No linked checkout" : env.isWorktree ? "Git worktree" :
    env.isWorktree===false ? "Project folder" : "Workspace";
  useEffect(()=>{
    function hidden() {
      if (document.hidden && job.current) pause();
    }
    document.addEventListener("visibilitychange",hidden);
    return ()=>{
      document.removeEventListener("visibilitychange",hidden);
      job.current?.abort();
      job.current=null;
    };
  },[]);
  function pause(){
    job.current?.abort();
    job.current=null;
    setPhase("paused");
  }
  async function measure(){
    if (job.current) return;
    const ctl = new AbortController();
    job.current=ctl;
    const signal=ctl.signal;
    let p=done ? empty : progress;
    update(p);
    setPhase("reading");
    try {
      // Bound the first pass. A large history requires an explicit continuation.
      const chunks=p.cursor===0 ? 20 : 400;
      for (let n=0;n<chunks;n++) {
        if (n) await new Promise(resolve=>setTimeout(resolve,350));
        if (signal.aborted) return;
        const input:HistoryRequest={threadId:chat.id,projectId:chat.projectId,archived:chat.isArchived,
          after:p.cursor,through:p.through};
        const response=await fetch("/api/v1/plugins/superpowers/http"+historyPath,{
          method:"POST",credentials:"same-origin",cache:"no-store",signal,
          headers:{"Content-Type":"application/json"},body:JSON.stringify(input),
        });
        if (!response.ok) throw Error();
        const chunk=historyChunk.parse(await response.json());
        if (signal.aborted) return;
        if (chunk.threadId!==chat.id || chunk.projectId!==chat.projectId || chunk.archived!==chat.isArchived ||
          chunk.after!==p.cursor || (p.through!==null && chunk.through!==p.through)) throw Error();
        p={cursor:chunk.cursor,through:chunk.through,bytes:p.bytes+chunk.bytes,
          events:p.events+chunk.events,commandBytes:p.commandBytes+chunk.commandBytes};
        update(p);
        if (p.cursor===p.through) { setPhase("done"); return; }
      }
      setPhase("paused");
    } catch { if (!signal.aborted) setPhase("error"); }
    finally { if (job.current===ctl) job.current=null; }
  }
  return <section className="sp-storage-breakdown" aria-label="Storage breakdown">
    <div>
      <Icon name="FolderOpen"/>
      <div><strong>Working files</strong>
        <small>{size ? "BB report · "+new Date(size.scannedAt).toLocaleString() : "No size in BB’s latest report"}</small>
      </div>
      {size && <b>{formatSize(size.bytes)}</b>}
    </div>
    <div>
      <Icon name="MessageSquare"/>
      <div><strong>Chat history</strong>
        <small>{phase==="error" ? "Measurement interrupted. Check chat access and try again." :
          done && !progress.events ? "No events available" :
          progress.events ? progress.events.toLocaleString()+" events"+(done?"":" · partial")+
          (progress.commandBytes ? " · "+formatSize(progress.commandBytes)+" in commands" : "") :
          busy ? "Measuring…" : "Measure on demand"}</small>
      </div>
      {!!progress.events && <b>{formatSize(progress.bytes)}</b>}
      <div className="sp-storage-read">
        <button type="button" className="sp-art-button" onClick={busy?pause:()=>void measure()}>
          {busy?"Pause":done?"Measure again":progress.events?"Continue measuring":"Measure history"}
        </button>
        <small>Event data only. Excludes indexes, separate outputs and files.</small>
      </div>
    </div>
    <div>
      <Icon name="GitBranch"/>
      <div><strong>{workspace}</strong>
        <small>{[env?.branchName,chat.host?.name].filter(Boolean).join(" · ") || "Separate from chat files"}</small>
      </div>
      {env && <span>Separate</span>}
    </div>
  </section>;
}
