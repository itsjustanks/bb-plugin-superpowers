import { useLayoutEffect, useRef, useState } from "react";
import { watchProjectInset } from "@/lib/duo-chrome";
import { createPortal } from "react-dom";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { useDrawerKeyboardInset, usePersistentOverlayFocus } from "./ui/responsive-overlay";
import { ProjectPage, type ProjectSection } from "./project-home";

// Keep the project in its thread's React tree so draft actions use that
// composer. Share the drawer focus stack with Settings and other sheets.
export function ProjectScreen({projectId,threadId,name,tab,select,close,opener}:{
  projectId:string; threadId:string; name:string; tab:ProjectSection|null;
  select:(next:ProjectSection)=>void; close:()=>void; opener:HTMLElement|null;
}) {
  const scope=usePortalScopeProps();
  const panelRef=useRef<HTMLDivElement>(null);
  const [draft,retain]=useState<{threadId:string;projectId:string}|null>(null);
  const open=!!tab;
  const anchor=useRef<HTMLSpanElement>(null);
  const [inset,place]=useState(0);
  useLayoutEffect(()=>{
    if(open && anchor.current)return watchProjectInset(anchor.current,place);
    place(0);
  },[open]);
  useDrawerKeyboardInset(panelRef,open);
  usePersistentOverlayFocus({
    open:open && !inset,panelRef,requestClose:close,
    onAfterCloseAutoFocus(){
      if(opener?.isConnected)opener.focus({preventScroll:true});
    },
  });
  const docked=open && inset>0;
  useLayoutEffect(()=>{
    if(docked)panelRef.current?.focus({preventScroll:true});
  },[docked]);
  // Only an unfinished edit needs to remain mounted while the user chats.
  if(!open && !draft)return null;
  // Docked views leave BB navigation interactive. Only the full viewport
  // version is modal. Neither mode changes the sidebar preference.
  return <><span hidden ref={anchor}/>{createPortal(
    <div {...scope} ref={panelRef} className="sp-project-screen" tabIndex={-1}
      style={{left:inset}} role={inset?"region":"dialog"} aria-modal={open && !inset || undefined}
      onKeyDown={e=>{
        if(!inset || e.key!=="Escape" || e.defaultPrevented || e.target instanceof HTMLSelectElement)return;
        e.stopPropagation();e.preventDefault();close();opener?.focus({preventScroll:true});
      }} aria-label={name+" project"} hidden={!open} inert={!open}>
      <ProjectPage projectId={projectId} tab={tab??"overview"}
        side={{threadId,select,close,retain,paused:!open,fullscreen:true}}/>
      <button className="sp-project-exit" type="button" onClick={close}>Return to chat</button>
    </div>,
    document.body,
  )}</>;
}
