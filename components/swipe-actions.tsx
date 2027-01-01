import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  experimental_useThreadActions, useSidebarThreadDraft, useSdk,
  type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";
import { useSidebarLeads } from "@/hooks/use-project-leads";
import { shortcutIds } from "@/lib/assistant";
import { canArchiveRoot } from "@/lib/child-archive";
import { sessionOf } from "@/lib/provider-sessions";
import { toActionTarget } from "./thread-actions";
import { useChat } from "./chat-context";
import { Icon } from "./ui/icon";
import "./swipe-actions.css";

const keys=["bb--core/read","bb--core/pin","bb--core/archive"];
type Props={
  thread:Thread;
  close:()=>void;
  leaf?:boolean;
  childReview?:(button:HTMLButtonElement)=>void;
};

export function SwipeActions({thread, close, leaf, childReview}:Props) {
  const tray=useRef<HTMLDivElement>(null);
  const [stamp,setStamp]=useState<number>();
  const review=stamp!==undefined;
  const [blocked,block]=useState(false);
  const [busy,setBusy]=useState(false);
  const running=useRef(false);
  const sdk=useSdk();
  const {settings}=useChat();
  const {hasUnsubmittedDraft}=useSidebarThreadDraft(thread.id);
  const directory=useSidebarLeads();
  const target=useMemo(()=>toActionTarget(thread),[thread]);
  const entries=experimental_useThreadActions(target,{keys});
  const bot=shortcutIds(settings.assistantThreadId).includes(thread.id);
  const eligible=!thread.isPinned && !thread.isHidden && !thread.isArchived && !bot &&
    !hasUnsubmittedDraft && !thread.hasPendingInteraction && !thread.lifecycleOwnerThreadId &&
    !["draft","working-draft","waiting-for-input","unread-error"].includes(thread.indicator) &&
    !thread.originKind && !sessionOf(thread) && thread.status==="idle" && thread.runtimeStatus==="idle" &&
    thread.queuedWork==="none" && !thread.experimental_workEnvironmentIds?.length &&
    !Object.values(thread.activity).some(Boolean);
  const root=eligible && leaf && !thread.parentThreadId && !thread.originPluginId && !thread.sourceThreadId &&
    (!thread.environment || thread.environment.isWorktree===false) &&
    (!directory || (directory.leads && directory.leads.get(thread.projectId)?.thread.id!==thread.id));
  const action=(key:string)=>entries.find(e=>e.pluginId==="bb--core" && e.key===key && !e.action.choices)?.action;
  const archive=root && !blocked && (!review || stamp===thread.updatedAt) ? action(keys[2]!) : undefined;
  const valid=useRef(false);
  useLayoutEffect(()=>{
    valid.current=review && !!archive && !archive.disabled;
    return ()=>{valid.current=false;};
  },[review,archive]);
  const child=eligible && thread.parentThreadId ? childReview : undefined;
  const buttons=keys.slice(0,2).flatMap(key=>{
    const item=action(key);
    return item ? [{key,item}] : [];
  });
  const count=review ? 1 : buttons.length+Number(!!(archive || child));

  useEffect(()=>{
    const el=tray.current;
    const row=el?.parentElement;
    if (!el || !row || !count) { close(); return; }
    row.style.setProperty("--sp-actions",String(count));
    if (review) {
      el.querySelector("button")?.focus({preventScroll:true});
      el.scrollIntoView?.({block:"nearest",inline:"nearest"});
    }
    function outside(e:Event) {
      if (!row?.contains(e.target as Node)) close();
    }
    function dismiss(e:MouseEvent) {
      if (!e.defaultPrevented && (e.target as Element).closest("[data-chat-anchor]")) {
        e.preventDefault();e.stopPropagation();close();
      }
    }
    function scroll(e:Event) {
      if (e.target===document || (e.target instanceof Element && e.target.contains(row??null))) close();
    }
    function key(e:KeyboardEvent) {
      if(e.key==="Escape") { close();row?.querySelector<HTMLElement>("[data-chat-anchor]")?.focus({preventScroll:true}); }
    }
    const controller=new AbortController();
    const options={capture:true,signal:controller.signal};
    document.addEventListener("pointerdown",outside,options);
    document.addEventListener("focusin",outside,options);

    if (!review) document.addEventListener("scroll",scroll,options);
    document.addEventListener("keydown",key,options);
    row.addEventListener("click",dismiss,options);
    // Capturing blur here would also close the tray when the tap moves
    // focus from BB's drawer to the button, before its click can run.
    window.addEventListener("blur",close,{signal:controller.signal});
    return ()=>{controller.abort();row.style.removeProperty("--sp-actions");};
  },[close,count,review]);
  async function run(item:NonNullable<typeof archive>,checkArchive=false) {
    if (running.current || item.disabled) return;
    running.current=true;
    setBusy(true);
    if (checkArchive && (!await canArchiveRoot(sdk,thread) || !valid.current || !tray.current?.isConnected)) {
      block(true);
      setBusy(false);
      return;
    }
    try { await item.run(); }
    catch { toast.error("Couldn’t confirm the action. Check the chat in BB."); }
    finally { close(); }
  }
  if (review) return <div ref={tray} className="sp-swipe-confirm" role="group" aria-label="Archive review">
    <strong>Archive this chat?</strong>
    <bdi>{thread.displayTitle}</bdi>
    <small>{archive ? "BB’s retention settings may remove working files. Save important files first." :
      blocked ? "Couldn’t verify this chat can be archived on its own. Check it in BB." :
        "This chat changed. Check it in BB before archiving."}</small>
    <button type="button" disabled={busy} onClick={close}>Cancel</button>
    <button type="button" disabled={busy || !archive || archive.disabled}
      onClick={()=>archive && void run(archive,true)}>{busy?"Checking…":"Archive"}</button>
  </div>;
  return <div ref={tray} className="sp-swipe-actions" role="group" aria-label={"Actions for "+thread.displayTitle}>
      {buttons.map(({key,item})=><button key={key} type="button" disabled={busy || item.disabled}
        aria-label={item.label} title={item.label} onClick={()=>void run(item)}>
        <Icon name={item.icon}/>
      </button>)}
      {(archive || child) && <button type="button" className="sp-swipe-archive" aria-haspopup={child?"dialog":undefined} title="Review for archive"
        aria-label={"Review archive · "+thread.displayTitle} disabled={busy || archive?.disabled}
        onClick={e=>{if(child){child(e.currentTarget);close();}else setStamp(thread.updatedAt);}}>
        <Icon name="Archive"/>
      </button>}
    </div>;
}
