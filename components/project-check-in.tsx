import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useComposer,type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { appendCheckIn,CHECK_IN_LIMIT,checkInPrompt } from "@/lib/project-check-in";
import { toast } from "sonner";
import { getMediaQuerySnapshot } from "./ui/hooks/use-media-query";
import { COMPACT_VIEWPORT_QUERY } from "./ui/hooks/use-compact-viewport";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { providerLabel } from "@/lib/provider-sessions";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";

// A closed drawer has no editor to focus. Ask the live composer for the
// exact same draft. This listener never reads draft text, files or messages.
type FocusTarget=(owner:DraftOwner)=>(()=>void)|undefined;
const editors=new Set<FocusTarget>();
export function ProjectDraftFocus() {
  const composer=useComposer();
  const marker=useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>{
    const match:FocusTarget=owner=>{
      if (!ownsDraft(composer,owner) || composer.isSubmitting) return;
      const shell=marker.current?.closest<HTMLElement>("[data-app-composer]");
      if (shell && (shell.dataset.appComposerRole!=="primary" || shell.closest("[data-inline-message-editor-frame],[inert],[hidden]"))) return;
      return ()=>{
        // BB 0.52 can drop focus requests on collapsed mobile editors. On an
        // explicit Review tap, focus only this banner’s single native editor.
        const editors=shell?.querySelectorAll<HTMLElement>(
          ':scope > [data-follow-up-composer-anchor] [data-bb-plugin="bb--composer"] form[data-promptbox][data-promptbox-compact] [data-promptbox-editor-content] [contenteditable="true"]',
        );
        const field=editors?.length===1 && editors[0];
        if (field && field.closest("[data-app-composer]")===shell && field.getClientRects().length &&
            !field.closest("[data-promptbox-voice-active],[inert],[hidden]")) {
          field.focus({preventScroll:true});
        }
        composer.focus();
      };
    };
    editors.add(match);
    return ()=>{editors.delete(match);};
  },[composer]);
  return <span hidden aria-hidden="true" ref={marker}/>;
}

export function reviewCheckIn(owner:DraftOwner) {
  try {
    const matches=Array.from(editors,match=>match(owner)).filter(Boolean);
    if (matches.length===1) { matches[0]!(); return true; }
  } catch { /* The pane closed before focus returned. */ }
  return false;
}

type Props={current:Thread;threads:Thread[];close:()=>void};

export function ProjectCheckIn(props:Props) {
  const [open,show]=useState(false);
  const button=useRef<HTMLButtonElement>(null);
  if (props.threads.length<2) return null;
  return <div className="sp-check-in">
    <button type="button" aria-label="Draft a project check-in" aria-expanded={open} ref={button} onClick={()=>show(!open)}>
      <Icon name="MessageSquare"/><span>Draft <span className="sp-check-long">a project </span>check-in</span><Icon name={open?"ChevronDown":"ChevronRight"}/>
    </button>
    {open && <ChooseChats {...props} cancel={()=>{show(false);button.current?.focus();}}/>}
  </div>;
}

// Mount the composer subscription only while the user is choosing references.
function ChooseChats({current,threads,close,cancel}:Props & {cancel:()=>void}) {
  const composer=useComposer();
  const initial=useRef(composer.scope.kind==="thread"?{...composer.scope,key:composer.key}:null).current;
  const [picked,pick]=useState<string[]>([]);
  const [query,filter]=useState("");
  const [cap,more]=useState(36);
  const [error,fail]=useState(false);
  const inserted=useRef(false);
  const chooser=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{ chooser.current?.scrollIntoView?.({block:"nearest"}); },[]);
  const list=useMemo(()=>{
    const byId=new Map(threads.map(t=>[t.id,t]));
    const names=new Map<string,number>();
    const choices=threads.filter(t=>t.id!==current.id).map(t=>{
      const parent=t.parentThreadId??t.lifecycleOwnerThreadId;
      const detail=[providerLabel(t.providerId),t.environment?.name,parent && (byId.get(parent)?.displayTitle??"Subthread")]
        .filter(Boolean).join(" · ");
      const key=JSON.stringify([t.displayTitle,detail]);
      names.set(key,(names.get(key)??0)+1);
      return {t,detail,key};
    });
    return choices.map(({t,detail,key})=>({t,detail:(names.get(key)??0)>1 ? detail+" · "+t.id : detail}));
  },[current.id,threads]);
  if (!initial || initial.threadId!==current.id || initial.projectId!==current.projectId)
    return <p role="alert">Open this chat’s own composer to draft a check-in.</p>;
  const stale=picked.some(id=>!list.some(({t})=>t.id===id));
  const term=query.trim().toLocaleLowerCase();
  const matches=list.filter(({t,detail})=>!term || (t.displayTitle+" "+detail).toLocaleLowerCase().includes(term));
  const page=matches.slice(0,cap);
  // Keep all selected chats visible even when the filter changes. A user
  // should never add a hidden mention to the draft by accident.
  const selected=list.filter(({t})=>picked.includes(t.id) && !page.some(item=>item.t.id===t.id));
  function append() {
    if (!initial || inserted.current) return;
    try {
      if (!appendCheckIn(composer,initial,threads,picked)) {fail(true);return;}
      inserted.current=true;
    } catch {fail(true);return;}
    const compact=getMediaQuerySnapshot(COMPACT_VIEWPORT_QUERY);
    close();
    // Let a touch user open the keyboard deliberately after the drawer closes.
    // Review focuses the existing text. It never repeats the insert.
    if (compact) toast.success("Check-in added to draft",{action:{label:"Review",onClick:event=>{
      // Finish the toast’s own focus restoration before asking BB for the editor.
      event.currentTarget.blur();
      if (!reviewCheckIn(initial)) toast.message("Open the original chat to review your draft.");
    }}});
    else reviewCheckIn(initial);
  }
  return <section ref={chooser} aria-label="Check-in draft" onKeyDown={e=>{
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();cancel();}
  }}>
    <p>Choose up to {CHECK_IN_LIMIT} chats to mention in <strong>{current.displayTitle}</strong>.</p>
    {list.length>6 && <Input type="search" value={query} onChange={e=>{filter(e.target.value);more(36);}}
      aria-label="Filter chats to mention" placeholder="Find a chat"/>}
    <div className="sp-check-picks">
      {[...selected,...page].map(({t,detail})=><label key={t.id}>
        <input type="checkbox" checked={picked.includes(t.id)} disabled={!picked.includes(t.id) && picked.length>=CHECK_IN_LIMIT}
          onChange={e=>{pick(e.target.checked?[...picked,t.id]:picked.filter(id=>id!==t.id));fail(false);}}/>
        <span>{t.displayTitle}{" "}<small>{detail}</small></span>
      </label>)}
      {!matches.length && <p>{selected.length?"No other matching chats.":"No matching chats."}</p>}
      {matches.length>cap && <button className="sp-pr-link" type="button" onClick={()=>more(n=>n+36)}>
        Show more chats · {matches.length-cap} left</button>}
    </div>
    <p className="sp-check-prompt">{checkInPrompt}</p>
    {stale && <p role="alert">A selected chat is unavailable. <button className="sp-pr-link" onClick={()=>pick([])}>Clear selection</button></p>}
    {error && <p role="alert">Check the open chat and draft before trying again.</p>}
    <footer><button type="button" onClick={cancel}>Cancel</button>
      <button className="sp-pr-primary" type="button" disabled={stale||!picked.length||composer.isSubmitting} onClick={append}>
        Add to draft{picked.length>0?" · "+picked.length:""}</button></footer>
  </section>;
}
