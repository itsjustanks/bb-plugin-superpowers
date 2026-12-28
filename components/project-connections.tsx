import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate, useRpc, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { sourceTitles,routeKey } from "@/lib/assistant-rules";
import type { AppList } from "@/lib/assistant-contract";
import type { ProjectConnections as Inventory, ProjectConnection, Override } from "@/lib/project-home";
import type { rpcContract } from "@/lib/rpc";
import { ProjectChatOptions } from "./project-chat-options";
import { projectFetch } from "./project-requests";
import { Icon } from "./ui/icon";

const state=(on:boolean)=>on?"On":"Off";
const label=(value:Override)=>value===null?"Use default":value==="on"?"On":"Off";
type Review = {row:ProjectConnection; next:Override; opener:HTMLSelectElement};

export function ProjectConnections({projectId,name,personal,threads}:{
  projectId:string;name:string;personal:boolean;threads:Thread[];
}) {
  const nav=useBbNavigate();
  const [data,show]=useState<Inventory|null>();
  const [disabled,disabledGateway]=useState(false);
  const [attempt,refresh]=useState(0);
  const [review,choose]=useState<Review>();
  const [saving,busy]=useState(false);
  const [notice,report]=useState("");
  const mounted=useRef(false);
  const lock=useRef(false);
  const confirm=useRef<HTMLDivElement>(null);
  const refreshButton=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(personal)return;
    const ctl=new AbortController();
    show(undefined);
    disabledGateway(false);
    void projectFetch({action:"connections",projectId}, ctl.signal)
      .then(rows=>{if (!ctl.signal.aborted)show(rows);})
      .catch(error=>{if (!ctl.signal.aborted){disabledGateway(error instanceof Error && error.message==="424");show(null);}});
    return ()=>ctl.abort();
  },[projectId,attempt,personal]);
  useLayoutEffect(()=>{if(review)confirm.current?.focus();},[review]);
  function close(restore=true) {
    choose(undefined);
    requestAnimationFrame(()=>{
      if(mounted.current)(restore && review?.opener.isConnected ? review.opener : refreshButton.current)?.focus({preventScroll:true});
    });
  }
  async function apply(change:Review) {
    if(lock.current || change!==review || !data?.rows.includes(change.row))return;
    lock.current=true;
    busy(true);
    const {row,next}=change;
    try {
      const result=await projectFetch({action:"set",projectId,connection:row.id,override:next,expected:row.revision});
      const updated=result.rows.find(r=>r.id===row.id);
      if (!updated || updated.override!==next) throw Error();
      if(!mounted.current) {toast.success("Project connection updated");return;}
      show(result);
      report(row.name+" is "+state(updated.on).toLowerCase()+" for "+name+".");
      close();
    } catch(error) {
      const message=error instanceof Error && error.message==="409"
        ? "This setting changed. Refresh before choosing again."
        : "Couldn’t confirm the change. Check BB’s current setting before trying again.";
      if(!mounted.current){toast.error(message);return;}
      show(null);
      report(message);
      close(false);
    } finally {
      lock.current=false;
      if(mounted.current)busy(false);
    }
  }
  return <div className="sp-pr-panels">
    <section className="sp-pr-block" aria-label="MCP connections">
      <div className="sp-pr-title"><h3>MCP connections</h3>
        <button type="button" className="sp-pr-link"
          onClick={()=>disabled ? nav.experimental_toSettings({section:"experiments"}) :
            nav.experimental_toPluginManagement("bb--mcp-gateway")}>{disabled ? "Open experiments" : "Manage in BB"} <Icon name="ArrowUpRight"/></button>
      </div>
      {personal ? <p>Personal chats use BB’s connection defaults and any chat overrides. Choose a chat to check its access.</p> :
        <>
          <div className="sp-pr-title"><p>{data ? data.rows.filter(r=>r.on).length+" of "+data.rows.length+" on for this project. " : ""}
            Chat overrides take priority.</p>
            <button ref={refreshButton} type="button" aria-label="Refresh connections" disabled={!!review || data===undefined}
              onClick={()=>{report("");refresh(n=>n+1);}}><Icon name="ArrowReloadHorizontal"/></button></div>
          {data===undefined && <p role="status">Checking BB Gateway…</p>}
          {disabled && <p role="status">Enable MCP Gateway in BB’s Settings → Experiments to manage project access.</p>}
          {data===null && !disabled && <p role="alert">{notice || "Project connections unavailable. Check MCP connections in BB."}</p>}
          {data && !data.rows.length && <p>No connections available for this project.</p>}
          {data && !!notice && <p role="status">{notice}</p>}
          <ul className="sp-pr-apps">{data?.rows.map(row=><li key={row.id}>
            <div className="sp-pr-connection">
              <div><strong>{row.name}</strong><small>{row.slug} · Default {state(row.enabled).toLowerCase()}</small></div>
              <span data-on={row.on}>{state(row.on)}</span>
              <select aria-label={row.name+" project access"} value={review?.row===row ? review.next??"" : row.override??""}
                disabled={!!review} onChange={e=>{
                  const next=e.target.value;
                  if (!review && (next==="" || next==="off" || next==="on")) {
                    report("");
                    choose({row,next:next || null,opener:e.currentTarget});
                  }
                }}>
                <option value="">Use default</option><option value="on">On</option><option value="off">Off</option>
              </select>
            </div>
            {review?.row===row && <div ref={confirm} tabIndex={-1} className="sp-pr-review" role="group" aria-label="Review access change"
              onKeyDown={e=>{if(e.key==="Escape"&&!lock.current){e.preventDefault();close();}}}>
              <strong>{row.name} · {label(row.override)} → {label(review.next)}</strong>
              <p>Chats in <b>{name}</b> without their own override will have this connection
                {" "}{state(review.next===null ? row.enabled : review.next==="on").toLowerCase()}.
                Other projects keep their settings.</p>
              <div className="sp-pr-actions">
                <button type="button" disabled={saving} onClick={()=>close()}>Cancel</button>
                <button type="button" disabled={saving} className="sp-pr-primary"
                  onClick={()=>void apply(review)}>{saving?"Applying…":"Apply to project"}</button>
              </div>
            </div>}
          </li>)}</ul>
        </>}
    </section>
    {threads.length>0 && <ChatAccess key={attempt+":"+notice} threads={threads}/>}
  </div>;
}

function ChatAccess({threads}:{threads:Thread[]}) {
  const [id,choose]=useState("");
  const selected=threads.find(t=>t.id===id);
  return <section className="sp-pr-block">
    <h3>Check a chat</h3>
    <p>See effective Gateway access and the connections BB finds in the provider’s settings.</p>
    <select aria-label="Chat connections" value={selected?.id??""} onChange={e=>choose(e.target.value)}>
      <ProjectChatOptions threads={threads}/>
    </select>
    {selected && <Effective key={[selected.id,selected.providerId,selected.environment?.id].join("/")} thread={selected}/>}
  </section>;
}

function Effective({thread}:{thread:Thread}) {
  const {id:threadId,projectId}=thread;
  const api=useRpc<typeof rpcContract>();
  const rpc=useRef(api);
  rpc.current=api;
  const [data,show]=useState<AppList|null>();
  useEffect(()=>{
    let live=true;
    void rpc.current.call("thread_apps",{threadId,projectId})
      .then(res=>{if(live)show(res?.threadId===threadId && res.projectId===projectId ? res : null);})
      .catch(()=>{if(live)show(null);});
    return ()=>{live=false;};
  },[threadId,projectId]);
  if(!data)return <p role="status">{data===null?"Chat access unavailable.":"Checking connections…"}</p>;
  return <>
    {!data.gateway && <p>Gateway access unavailable.</p>}
    {data.provider!=="ok" && <p>Provider settings may be incomplete.</p>}
    {data.truncated && <p>Only part of the connection list is available.</p>}
    {data.gateway && !data.apps.length && <p>No Gateway connections in this chat.</p>}
    <ul className="sp-pr-apps">{data.apps.map(app=><li key={routeKey(app)}>
      <div className="sp-pr-connection"><div><strong>{app.name}</strong><small>{sourceTitles[app.source]}</small></div>
        <span data-on={app.on}>{app.on===null?"Configured":state(app.on)}</span></div>
    </li>)}</ul>
  </>;
}
