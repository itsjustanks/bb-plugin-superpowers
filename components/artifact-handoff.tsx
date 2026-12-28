import { useEffect, useRef, useState } from "react";
import { useBbNavigate, useRpc, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { makeHandoff, type Brief } from "@/lib/artifact-handoff";
import type { CatalogueChat } from "@/lib/artefacts";
import type { rpcContract } from "@/lib/rpc";
import { Icon } from "./ui/icon";

export function Handoff({chat}:{chat:CatalogueChat}) {
  // Drop the old copy action synchronously on a new turn or a rename.
  return <Snapshot chat={chat} key={JSON.stringify([chat.id,chat.projectId,chat.isArchived,chat.latestAttentionAt,chat.status,chat.displayTitle])}/>;
}

function Snapshot({chat}:{chat:CatalogueChat}) {
  const navigate=useBbNavigate();
  const brief=useHandoff(chat);
  const [manual,show]=useState(false);
  if (!brief) return brief===null
    ? <p role="alert">Couldn’t read this chat. Refresh to try again.</p>
    : <p role="status">Preparing a short handoff…</p>;

  const copy=async()=>{
    try { await navigator.clipboard.writeText(brief.text); toast.success("Handoff copied."); }
    catch { show(true); }
  };
  return <div className="sp-art-brief">
    <div>
      <h3>Handoff</h3>
      <p>From {brief.bounded ? "the latest messages" : "this chat"}. Check the text before sharing.</p>
    </div>
    <div className="sp-art-notes">
      {brief.points.map((row,i)=><div key={i}>
        <div><small>{row.label}</small>{row.seq && <button type="button" className="sp-art-link"
          aria-label={"Open message "+row.seq} title="Open message"
          onClick={()=>navigate.toThread(chat.id,{messageSeq:row.seq})}>
          #{row.seq}<Icon name="ArrowUpRight"/></button>}</div>
        <p>{row.text}</p>
      </div>)}
      {!brief.points.length && <p>No text summary available. You can still copy a reference to this chat.</p>}
    </div>
    <button type="button" className="sp-art-button" onClick={copy}><Icon name="Copy"/>Copy handoff</button>
    {manual && <textarea readOnly aria-label="Copy this handoff manually" rows={8} value={brief.text}
      onFocus={event=>event.target.select()}/>}
    <p>Copies text and chat references only. Your files, conversation and draft stay where they are.</p>
  </div>;
}

// Both the storage review and Continue chat use the same bounded source.
// The parent keys the reader to a single chat and keeps the snapshot local.
export function useHandoff(chat:CatalogueChat) {
  const sdk=useSdk();
  const rpc=useRpc<typeof rpcContract>();
  const source=useRef({sdk,rpc,chat});
  const [brief,set]=useState<Brief|null>();
  useEffect(()=>{
    const ctl=new AbortController();
    const {signal}=ctl;
    const {sdk,rpc,chat:owner}=source.current;
    const {id:threadId,projectId}=owner;
    let timer:ReturnType<typeof setTimeout> | undefined;
    // Ask for at most one supplement. Archived chats need only retained
    // history. Late answers must not replace a snapshot while it's in use.
    const supplement=async()=>{
      if (owner.isArchived) return null;
      try {
        return owner.status==="active"
          ? await rpc.call("chat_plan",{threadId,projectId})
          : await rpc.call("visit_recap",{threadId,projectId});
      }
      catch { return null; }
    };
    void (async()=>{
      try {
        const [timeline,extra]=await Promise.all([
          sdk.threads.timeline({threadId,segmentLimit:8,includeNestedRows:false,deferContent:true,signal}),
          Promise.race([supplement(),new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),800);})]),
        ]);
        if (!signal.aborted) set(makeHandoff(owner,timeline,
          extra && "summary" in extra ? extra : null, extra && "steps" in extra ? extra : null));
      } catch { if (!signal.aborted) set(null); }
      finally { clearTimeout(timer); }
    })();
    return ()=>{ ctl.abort(); clearTimeout(timer); };
  },[]);
  return brief;
}
