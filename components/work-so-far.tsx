import { type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  experimental_useConversationOutline, experimental_useThread, useBbNavigate, useComposer, useRpc,
} from "@get-bb/plugin-sdk/app";
import { useTouchLayout } from "@/hooks/use-touch-layout";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { workSoFar } from "@/lib/device-toggle";
import type { rpcContract } from "@/lib/rpc";
import { summaryText, workPoints, type WorkPoint } from "@/lib/work-so-far";
import { WorkStep } from "./work-step";
import { useDeviceToggle } from "./device-settings";
import { Icon, Sparkles } from "./ui/icon";

// A read-only card for an existing chat. BB can also mount thread banners
// inside a message editor. Don't read or render a recap there.
export function WorkSoFar() {
  const composer = useComposer();
  // On phones the visit header and Recent activity share the catch-up view.
  // Unmount the reader too so a hidden card cannot keep fetching recaps.
  const touch = useTouchLayout();
  const enabled = useDeviceToggle(workSoFar);
  const marker = useRef<HTMLSpanElement>(null);
  const [pane, setPane] = useState(false);
  const { scope, key } = composer;
  const threadId = scope.kind === "thread" ? scope.threadId : null;
  useLayoutEffect(() => {
    setPane(!!marker.current && !marker.current.closest("[data-inline-message-editor-frame]"));
  }, [enabled, key, threadId, touch]);
  if (!enabled || scope.kind !== "thread") return null;
  if (touch) return composer.isRunning ? <span hidden aria-hidden="true" data-sp-composer-glow="working" /> : null;
  return <>
    <span ref={marker} hidden aria-hidden="true" />
    {pane && <BoundSummary key={JSON.stringify([key,scope.threadId,scope.projectId,scope.environmentId])}
      owner={{...scope,key}} />}
  </>;
}

function BoundSummary({ owner }: {owner: DraftOwner}) {
  const composer = useComposer();
  const { thread } = experimental_useThread(owner.threadId);
  if (!thread || !ownsDraft(composer, owner) || thread.id !== owner.threadId ||
      thread.projectId !== owner.projectId || thread.environmentId !== owner.environmentId ||
      thread.visibility !== "visible" || thread.archivedAt !== null || thread.deletedAt !== null) return null;
  const busy = composer.isRunning || ["starting","active","stopping"].includes(thread.status);
  return <Summary owner={owner} busy={busy} failed={thread.status === "error"} attention={thread.latestAttentionAt} />;
}

function Summary({owner,busy,failed,attention}: {
  owner: DraftOwner; busy: boolean; failed: boolean; attention: number;
}) {
  const { threadId, projectId } = owner;
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // enabled:false reads BB's in-pane previews and never fetches the full outline.
  const prompts = experimental_useConversationOutline(threadId,"user",{enabled:false}).items;
  const replies = experimental_useConversationOutline(threadId,"assistant",{enabled:false}).items;
  const { goal, recent, requestSeq } = useMemo(() => workPoints(prompts,replies), [prompts,replies]);
  const latest = recent[0];
  const revision = [attention, prompts.at(-1)?.messageSeq, replies.at(-1)?.messageSeq].join("/");
  const [saved, setSaved] = useState<{revision: string; text: string} | null>(null);
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const wasRunning = useRef(busy);
  // A saved recap can arrive after the last answer. Recheck on expansion,
  // never generate a recap or let the prior turn look current during a run.
  const lookup = busy || failed ? "" : revision;
  useEffect(() => {
    if (!lookup) { wasRunning.current = busy; setSaved(null); return; }
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      if (document.hidden) {
        document.addEventListener("visibilitychange", read, {once:true});
        return;
      }
      try {
        const data = await rpc.current.call("visit_recap", {threadId,projectId});
        if (disposed) return;
        const text = data.threadId === threadId && data.projectId === projectId &&
          data.generatedAt && data.generatedAt >= attention && data.summary
          ? summaryText(data.summary,600) : "";
        setSaved(text ? {revision:lookup,text} : null);
        // A recap worker can finish later than the turn. Give it a single
        // catch-up read after settlement, never a background polling loop.
        if (wasRunning.current && !text) retry = setTimeout(() => void read(), 35_000);
        wasRunning.current = false;
      } catch { /* Optional. The working summary is already on screen. */ }
    };
    const timer = setTimeout(() => void read(), open ? 0 : 500);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", read);
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [lookup, open, threadId, projectId, attention, busy]);

  const recap = saved?.revision === lookup ? saved.text : "";
  // A prompt can be omitted from the source list for privacy. Its sequence
  // still separates a new request from the previous turn's answer.
  const current = latest && latest.seq > (requestSeq ?? 0) ? latest : undefined;
  const earlier = recap ? [] : recent.slice(current ? 1 : 0);
  const summary = recap || (current?.unavailable ? "" : current?.text);
  if (!summary && !goal && !recent.length && !busy && !failed) return null;
  // Keep the glow, but don't stack an empty "waiting" card over BB's live plan.
  const awaiting = busy && !failed && !current && !recap;
  if (awaiting && !earlier.length && !open) {
    return <span hidden aria-hidden="true" data-sp-composer-glow="working" />;
  }
  const preview = summary || (failed ? "The last run stopped with an error."
    : current?.unavailable ? "The latest reply has no text preview."
    : requestSeq ? "Waiting for a reply to the latest request." : "Waiting for the first update.");
  return <div className="sp-work-so-far" data-sp-composer-glow={busy ? "working" : undefined} data-running={busy || undefined} onKeyDown={event => {
    if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.current?.focus({preventScroll:true});
    }
  }}>
    <button className="sp-work-toggle" ref={toggle} type="button" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <span className="sp-work-heading">
        <Sparkles /><strong>Work so far</strong>
        {awaiting && earlier.length > 0
          ? <small>{earlier.length} earlier {earlier.length === 1 ? "update" : "updates"}</small>
          : (busy || failed) && <small>{failed ? "Check error" : "Working"}</small>}
        <Icon name={open ? "ChevronUp" : "ChevronDown"} className="size-3.5" />
      </span>
      {!open && !awaiting && <span className="sp-work-preview">{preview}</span>}
    </button>
    {open && <div id={id} role="region" aria-label="Work so far" className="sp-work-details">
      <Details owner={owner} goal={goal} recent={recent} saved={!!recap}>
        <p>{preview}</p>
        {earlier.length > 0 && <p className="sp-work-earlier">
          <strong>Earlier</strong> · {earlier.map(item => item.text).join(" · ")}
        </p>}
        {busy && <WorkStep threadId={threadId} projectId={projectId} />}
      </Details>
    </div>}
  </div>;
}

// Keep the original request and message jumps out of the reading view.
// Closing the card also closes the source list.
function Details({owner,goal,recent,saved,children}: {
  children: ReactNode;
  owner: DraftOwner; goal?: WorkPoint; recent: WorkPoint[]; saved: boolean;
}) {
  const composer = useComposer();
  const navigate = useBbNavigate();
  const id = useId();
  const [showSources, setShowSources] = useState(false);
  const count = recent.length + (goal ? 1 : 0);
  const open = showSources && count > 0;
  const point = (label: string, item: WorkPoint) => (
    <button key={item.seq} type="button" className="sp-work-point" onClick={() => {
      if (!ownsDraft(composer, owner)) return;
      navigate.toThread(owner.threadId,{messageSeq:item.seq});
    }}>
      <small>{label}</small><span>{item.text}</span>
      <Icon name="ArrowUpRight" className="size-3" />
    </button>
  );
  return <>
    {!open && <div className="sp-work-body">{children}</div>}
    {(count > 0 || saved) && <div className="sp-work-sources">
      {count > 0 && <button type="button" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setShowSources(!open)}>
        <Icon name={open ? "ChevronLeft" : "ChevronRight"} className="size-3.5" />
        {open ? "Back to summary" : "Source messages (" + count + ")"}
      </button>}
      {open ? <small>Source messages ({count})</small> : saved && <small>Saved recap</small>}
    </div>}
    {open && <div id={id} className="sp-work-body">
      {goal && point("Latest request",goal)}
      {recent.map((item,i) => point(i ? "Earlier" : "Latest update",item))}
    </div>}
  </>;
}
