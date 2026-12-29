import { useRef, useState } from "react";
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
  useDrawerKeyboardInset(panelRef,open);
  usePersistentOverlayFocus({
    open,panelRef,requestClose:close,
    onAfterCloseAutoFocus(){
      if(opener?.isConnected)opener.focus({preventScroll:true});
    },
  });
  // Only an unfinished edit needs to remain mounted while the user chats.
  if(!open && !draft)return null;
  return createPortal(
    <div {...scope} ref={panelRef} className="sp-project-screen" tabIndex={-1}
      role="dialog" aria-modal={open || undefined} aria-label={name+" project"} hidden={!open} inert={!open}>
      <ProjectPage projectId={projectId} tab={tab??"overview"}
        side={{threadId,select,close,retain,paused:!open,fullscreen:true}}/>
      <button className="sp-project-exit" type="button" onClick={close}>Return to chat</button>
    </div>,
    document.body,
  );
}
