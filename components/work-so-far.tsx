import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  experimental_useConversationOutline, experimental_useThread, useBbNavigate, useComposer, useRpc,
} from "@get-bb/plugin-sdk/app";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { workSoFar } from "@/lib/device-toggle";
import type { rpcContract } from "@/lib/rpc";
import { conciseUpdate, workPoints, type WorkPoint } from "@/lib/work-so-far";
import { useTaskPlan } from "./chat-tasks";
import { useDeviceToggle } from "./device-settings";
import { Icon } from "./ui/icon";

// A read-only strip for an existing chat. BB can also mount thread banners
// inside a message editor. Don't read or render a recap there.
export function WorkSoFar() {
  const composer = useComposer();
  const enabled = useDeviceToggle(workSoFar);
  const marker = useRef<HTMLSpanElement>(null);
  const [pane, setPane] = useState(false);
  const { scope, key } = composer;
  const threadId = scope.kind === "thread" ? scope.threadId : null;
  useLayoutEffect(() => {
    setPane(!!marker.current && !marker.current.closest("[data-inline-message-editor-frame]"));
  }, [enabled, key, threadId]);
  if (!enabled || scope.kind !== "thread") return null;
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

function PlanLine({ owner }: { owner: DraftOwner }) {
  // Mount this reader only for a visible, expanded, running turn.
  const { root, plan } = useTaskPlan<HTMLDivElement>(owner, true, 0, 15_000);
  const step = typeof plan === "object" && plan.live
    ? plan.steps.find(s => s.status === "active" || s.status === "blocked") : undefined;
  const line = step && conciseUpdate(step.text);
  return <div ref={root} className="sp-progress-step">
    {line && typeof plan === "object" && <>
      <small>{step?.status === "blocked" ? "Blocked" : "In progress"} · {plan.completed} of {plan.total} done</small>
      <span>{line}</span>
    </>}
  </div>;
}

function Summary({owner,busy,failed,attention}: {
  owner: DraftOwner; busy: boolean; failed: boolean; attention: number;
}) {
  const { threadId, projectId } = owner;
  const composer = useComposer();
  const navigate = useBbNavigate();
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // enabled:false reads BB's in-pane previews and never fetches the full outline.
  const prompts = experimental_useConversationOutline(threadId,"user",{enabled:false}).items;
  const replies = experimental_useConversationOutline(threadId,"assistant",{enabled:false}).items;
  const { goal, recent } = useMemo(() => workPoints(prompts,replies), [prompts,replies]);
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
      if (document.hidden) return;
      try {
        const data = await rpc.current.call("visit_recap", {threadId,projectId});
        if (disposed) return;
        const text = data.threadId === threadId && data.projectId === projectId &&
          data.generatedAt && data.generatedAt >= attention && data.summary
          ? conciseUpdate(data.summary,600) : "";
        setSaved(text ? {revision:lookup,text} : null);
        // A recap worker can finish later than the turn. Give it a single
        // catch-up read after settlement, never a background polling loop.
        if (wasRunning.current && !text) retry = setTimeout(() => void read(), 35_000);
        wasRunning.current = false;
      } catch { /* Optional. The working summary is already on screen. */ }
    };
    const timer = setTimeout(() => void read(), open ? 0 : 500);
    return () => { disposed = true; clearTimeout(timer); clearTimeout(retry); };
  }, [lookup, open, threadId, projectId, attention, busy]);

  const recap = saved?.revision === lookup ? saved.text : "";
  const point = (label: string, item: WorkPoint) => (
    <button key={item.seq} type="button" className="sp-work-point" onClick={() => {
      if (!ownsDraft(composer, owner)) return;
      navigate.toThread(threadId,{messageSeq:item.seq});
    }}>
      <small>{label}</small><span>{item.text}</span>
      <Icon name="ArrowUpRight" className="size-3" />
    </button>
  );
  // Don't echo a potentially private prompt in the collapsed strip, or
  // present a previous answer as progress on a newer request.
  const awaiting = goal && (!latest || latest.seq < goal.seq);
  const preview = recap || (awaiting ? "Latest request" : latest?.text);
  if (!preview && !busy && !failed) return null;
  return <div className="sp-work-so-far" data-running={busy || undefined} onKeyDown={event => {
    if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.current?.focus({preventScroll:true});
    }
  }}>
    <button className="sp-work-toggle" ref={toggle} type="button" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <Icon name="ListChecks" className="size-3.5" />
      <strong>Work so far</strong>
      {(busy || failed) && <small>{failed ? "Check error" : "Working"}</small>}
      <span>{open ? "" : preview}</span>
      <Icon name={open ? "ChevronUp" : "ChevronDown"} className="size-3.5" />
    </button>
    {open && <div id={id} role="region" aria-label="Work so far" className="sp-work-details">
      {busy && <PlanLine owner={owner} />}
      {recap && <div className="sp-work-recap"><small>Saved recap</small><span>{recap}</span></div>}
      {goal && point("Latest request",goal)}
      {recent.map((item,i) => point(i ? "Earlier" : "Latest update",item))}
      {!preview && <small>{failed ? "Check the error in this chat." : "Waiting for the first update."}</small>}
    </div>}
  </div>;
}
