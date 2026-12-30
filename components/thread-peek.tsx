import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useRpc, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "@/lib/rpc";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { providerLabel } from "@/lib/provider-sessions";
import { liveStatus } from "@/lib/thread-activity";
import { conciseUpdate } from "@/lib/work-so-far";
import { useT } from "./chat-context";
import "./thread-peek.css";

type Target = { anchor: HTMLElement; id:string; touch:boolean };
type Details = { step?:string; blocked?:boolean; recap?:string; saved?:number; unavailable:boolean };

export function previewKey(t:Thread) {
  return JSON.stringify([t.projectId,t.id,t.providerId,t.experimental_statusChangedAt,t.latestAttentionAt,liveStatus(t)]);
}

// Read only the selected row, once. Text lives for the life of this preview.
export function ThreadDetails({thread}: {thread:Thread}) {
  const rpc=useRpc<typeof rpcContract>();
  const latest=useRef(rpc);
  latest.current=rpc;
  const [data,set]=useState<Details>();
  const {id:threadId,projectId}=thread;
  const live=liveStatus(thread)==="Working";
  const t=useT();
  useEffect(()=>{
    let closed=false;
    const target={threadId,projectId};
    const load=async()=>{
      const [recap,plan]=await Promise.all([
        latest.current.call("visit_recap",target).catch(()=>null),
        live ? latest.current.call("chat_plan",target).catch(()=>null) : null,
      ]);
      if(closed)return;
      const saved=recap?.threadId===threadId && recap.projectId===projectId ? recap : null;
      const step=plan?.live && plan.threadId===threadId && plan.projectId===projectId
        ? plan.steps.find(s=>s.status==="blocked" || s.status==="active") : undefined;
      set({step:step && conciseUpdate(step.text,240),blocked:step?.status==="blocked",
        recap:saved?.summary ? conciseUpdate(saved.summary,320) : undefined,
        saved:saved?.generatedAt ?? undefined,unavailable:!saved});
    };
    void load().catch(()=>{if(!closed)set({unavailable:true});});
    return ()=>{closed=true;};
  },[threadId,projectId,live]);
  return <div className="sp-peek-info" aria-live="polite">
    <small>{providerLabel(thread.providerId)} · {liveStatus(thread)}</small>
    {!data ? <p>{t("peek.loading")}</p> : <>
      {data.step && <p><b>{t(data.blocked?"status.blocked":"peek.now")}</b> {data.step}</p>}
      {data.recap ? <>
        <small>{t("peek.saved")}{data.saved ? " · "+new Date(data.saved).toLocaleString() : ""}</small>
        <p dir="auto">{data.recap}</p>
      </> : <p>{t(data.unavailable?"peek.unavailable":"peek.empty")}</p>}
    </>}
  </div>;
}

const selector="[data-sp-peek]";
const holdArea=".sp-location,.sp-channel-meta,.sp-child-time,.sp-chat-time";
const anchorOf=(el:EventTarget|null)=>el instanceof Element ? el.closest<HTMLElement>(selector) : null;

// Delegate to the live list. Touch holds belong only to subtitles and timestamps. Leave
// avatar drags, child reparenting, right click and double-click rename alone.
export function SidebarPeek({list,threads}:{
  list:RefObject<HTMLElement|null>;threads:readonly Thread[];
}) {
  const scope=usePortalScopeProps();
  const [target,set]=useState<Target>();
  const card=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const root=list.current;
    if(!root)return;
    const controller=new AbortController();
    const signal=controller.signal;
    let timer:number|undefined, hold:{x:number;y:number;id:number}|undefined;
    let watched:HTMLElement|undefined, skip:HTMLElement|undefined;
    let until=0;
    function cancel(){window.clearTimeout(timer);hold=undefined;}
    function hide(){cancel();watched=undefined;set(undefined);}
    function schedule(anchor:HTMLElement,touch=false){
      cancel();
      if(watched!==anchor)set(undefined);
      watched=anchor;
      const id=anchor.dataset.spPeek;
      if(!id)return;
      timer=window.setTimeout(()=>{
        if(document.hidden || !anchor.isConnected || id!==anchor.dataset.spPeek)return;
        if(touch){skip=anchor;until=Date.now()+1600;}
        set({anchor,id,touch});
      },touch?440:480);
    }
    root.addEventListener("pointerover",e=>{
      const a=anchorOf(e.target);
      if(a && e.pointerType!=="touch" && !e.buttons && a!==anchorOf(e.relatedTarget))schedule(a);
    },{signal});
    root.addEventListener("pointerout",e=>{
      if(e.pointerType==="touch")return;
      const a=anchorOf(e.target);
      if(a && a!==anchorOf(e.relatedTarget)){cancel();timer=window.setTimeout(hide,140);}
    },{signal});
    root.addEventListener("focusin",e=>{
      const a=anchorOf(e.target);
      if(!hold && a===e.target && a?.matches(":focus-visible"))schedule(a);
    },{signal});
    root.addEventListener("focusout",hide,{signal});
    root.addEventListener("pointerdown",e=>{
      hide();skip=undefined;
      const a=anchorOf(e.target);
      if(e.pointerType!=="touch" || !e.isPrimary || !a || !(e.target instanceof Element) ||
        !e.target.closest(holdArea))return;
      schedule(a,true);
      hold={x:e.clientX,y:e.clientY,id:e.pointerId};
      e.stopPropagation();
    },{capture:true,signal});
    root.addEventListener("contextmenu",e=>{
      if((hold || (skip && Date.now()<until)) && e.target instanceof Element &&
        e.target.closest(holdArea)){
        e.preventDefault();e.stopPropagation();
      }
    },{capture:true,signal});
    root.addEventListener("click",e=>{
      if(skip && e.detail!==0 && skip===anchorOf(e.target) && Date.now()<until){
        skip=undefined;e.stopPropagation();e.preventDefault();
      }else hide();
    },{capture:true,signal});
    window.addEventListener("pointermove",e=>{
      if(hold && e.pointerId===hold.id && Math.hypot(hold.x-e.clientX,hold.y-e.clientY)>9)hide();
    },{signal});
    window.addEventListener("pointerup",()=>{if(hold)cancel();},{capture:true,signal});
    window.addEventListener("pointercancel",hide,{signal});
    window.addEventListener("pointerdown",e=>{
      if(!watched)return;
      // Multi-touch cancellation can target the window itself.
      if(!(e.target instanceof Node) || (!root.contains(e.target) && !card.current?.contains(e.target)))hide();
    },{capture:true,signal});
    window.addEventListener("keydown",e=>{if(e.key==="Escape")hide();},{signal});
    window.addEventListener("scroll",e=>{
      if(watched && (e.target===document || (e.target instanceof Element && e.target.contains(watched))))hide();
    },{capture:true,signal});
    window.addEventListener("resize",hide,{signal});
    document.addEventListener("visibilitychange",hide,{signal});
    document.addEventListener("pointerover",e=>{
      if(e.target instanceof Node && card.current?.contains(e.target))cancel();
    },{signal});
    return ()=>{controller.abort();cancel();};
  },[list]);
  const row=target && threads.find(t=>t.id===target.id && !t.isHidden && !t.isArchived && t.archivedAt===null);
  const rect=target?.anchor.getBoundingClientRect();
  if(!row || !target?.anchor.isConnected || target.anchor.dataset.spPeek!==row.id || !rect)return null;
  const width=Math.min(332,window.innerWidth-24);
  const side=!target.touch && rect.right+width+20<=window.innerWidth;
  const above=!side && rect.top>window.innerHeight-rect.bottom;
  const top=Math.max(12,Math.min(rect.top,window.innerHeight-360));
  const room=side ? window.innerHeight-top-12 : (above?rect.top:window.innerHeight-rect.bottom)-18;
  if(room<76)return null;
  return createPortal(<div {...scope} ref={card} className="sp-thread-peek" role="tooltip" onPointerLeave={()=>set(undefined)}
    style={{display:"block",width,maxHeight:room,left:side?rect.right+6:Math.max(12,Math.min(rect.left,window.innerWidth-width-12)),
      top:side?top:above?undefined:rect.bottom+6,
      bottom:above?window.innerHeight-rect.top+6:undefined}}>
    <strong dir="auto">{row.displayTitle}</strong>
    <ThreadDetails key={previewKey(row)} thread={row}/>
  </div>,document.body);
}
