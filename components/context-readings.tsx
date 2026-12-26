import { useEffect, useState, type CSSProperties } from "react";
import { CONTEXT_PATH, type ChatKey, type MemoryScope, type SharedNotes, type Usage } from "@/lib/thread-context";

export async function contextRequest<T>(chat: ChatKey, operation: Record<string,unknown>, signal?: AbortSignal) {
  const response = await fetch("/api/v1/plugins/superpowers/http" + CONTEXT_PATH, {
    credentials:"same-origin", cache:"no-store", redirect:"error", method:"POST", signal,
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({...operation,threadId:chat.threadId,projectId:chat.projectId}),
  });
  if (!response.ok) throw new Error(String(response.status));
  return await response.json() as T;
}

export function when(stamp: number | string) {
  return new Date(stamp).toLocaleString(undefined, {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
}

function useReading<T>(chat: ChatKey, action: "usage" | "memory", scope?: MemoryScope, offset?: number) {
  const { threadId,projectId } = chat;
  const [version, bump] = useState(0);
  const key = JSON.stringify([threadId,projectId,action,scope,offset,version]);
  const [state, set] = useState<{key:string;data?:T;failed?:boolean}>();
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    void contextRequest<T>({threadId,projectId},{action,scope,offset},signal)
      .then(data => { if (!signal.aborted) set({key,data}); })
      .catch(() => { if (!signal.aborted) set({key,failed:true}); });
    return () => controller.abort();
  }, [key,threadId,projectId,action,scope,offset]);
  return { ...(state?.key === key ? state : {}), refresh:() => bump(n => n+1) };
}

const scopes = {here:"Saved here",project:"Project",global:"Global"};
export function MemoryNotes({ chat }: {chat:ChatKey}) {
  const [view, select] = useState<{scope:MemoryScope;offset:number}>({scope:"here",offset:0});
  const {scope,offset} = view;
  const {data,failed,refresh} = useReading<SharedNotes>(chat,"memory",scope,offset);
  return <>
    <div className="sp-notes-head"><strong>BB Memory</strong><button type="button" onClick={refresh}>Refresh</button></div>
    <p>Shared summaries available to this project. BB chooses the index and doesn’t say which notes reached this session.</p>
    <div className="sp-notes-scopes" role="group" aria-label="Memory scope">
      {(Object.keys(scopes) as MemoryScope[]).map(key => <button type="button" key={key}
        aria-pressed={scope === key} onClick={() => select({scope:key,offset:0})}>
        {scopes[key]} {data && <span>{data.counts[key]}</span>}</button>)}
    </div>
    {failed ? <p role="alert">Couldn’t read BB Memory. Check that the plugin is enabled and you’re the owner.</p> :
      !data ? <p role="status">Checking shared memories…</p> : <>
        {!data.rows.length && <p role="status" className="sp-notes-empty">{scope === "here"
          ? "No shared memories were saved from this chat. Your private chat preferences are separate."
          : "No summaries in this view."}</p>}
        <ul className="sp-notes-list">
          {data.rows.map((row,i) => <li key={i}>
            <small>{row.scope === "project" ? "Project" : "Global"}{row.here && " · Saved here"}
              {row.pinned && " · Pinned"} · {when(row.updatedAt)}</small>
            <strong>{row.name}</strong><span>{row.summary}</span>
          </li>)}
        </ul>
        {(offset > 0 || data.counts[scope] > 10) && <div className="sp-notes-head">
          <button type="button" disabled={!offset} onClick={() => select({scope,offset:offset-10})}>Previous</button>
          <span>Page {1 + offset/10}</span>
          <button type="button" disabled={data.counts[scope] <= offset+10} onClick={() => select({scope,offset:offset+10})}>Next</button>
        </div>}
      </>}
  </>;
}

const format = (n:number) => n.toLocaleString();
export function ContextUsage({ chat }: {chat:ChatKey}) {
  const {data,failed,refresh} = useReading<Usage | null>(chat,"usage");
  const pct = data ? 100*data.used/data.limit : 0;
  const samples = data?.recent ?? [];
  const change = samples.length > 1 ? samples.at(-1)! - samples[0]! : null;
  return <>
    <div className="sp-notes-head"><strong>Context window</strong><button type="button" onClick={refresh}>Refresh</button></div>
    {failed ? <p role="alert">Couldn’t read usage for this chat.</p> :
      data === undefined ? <p role="status">Checking context…</p> :
      !data ? <p role="status">No usage reported yet. Some providers don’t share token counts.</p> : <>
        <div className="sp-notes-meter" data-near={pct >= 80}>
          <div><strong>{Number(pct.toFixed(1))}%</strong> {data.estimated ? "estimated" : "reported"} usage</div>
          <div aria-hidden="true"><span style={{width:Math.min(100,pct)+"%"}} /></div>
          <span>{format(data.used)} of {format(data.limit)} tokens</span>
        </div>
        {change != null ? <div className="sp-notes-series">
          <div aria-hidden="true">{samples.map((value,i) =>
            <span key={i} style={{height:100*value/Math.max(1,...samples)+"%"}} title={format(value)} />)}</div>
          <span>{change > 0 ? "+" : ""}{format(change)} tokens across {samples.length} recent readings</span>
        </div> : <p>No comparable earlier reading for this session.</p>}
        {data.breakdown?.categories.length ? <div className="sp-notes-usage">
          <small>Breakdown · {format(data.breakdown.used)} tokens · {when(data.breakdown.capturedAt)}</small>
          {data.breakdown.used !== data.used && <p>This snapshot predates the current total.</p>}
          {data.breakdown.categories.map(({label,tokens},i) => <div key={i}
            style={{"--share":Math.min(100,100*tokens/Math.max(data.breakdown!.used,1))+"%"} as CSSProperties}>
            <span>{label}</span><strong>{format(tokens)}</strong></div>)}
        </div> : <p>No matching category breakdown was reported.</p>}
        <p>Usage measures space. To check for stale guidance, review older preferences against recent corrections.</p>
        {data.breakdown?.categories.some(c => /memory/i.test(c.label)) &&
          <p>Provider memory categories can include instruction files. They don’t identify individual BB memories.</p>}
      </>}
  </>;
}
