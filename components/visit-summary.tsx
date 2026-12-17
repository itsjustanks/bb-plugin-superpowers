import { useEffect, useRef, useState } from "react";
import {
  experimental_useSidebarThreads, useBbNavigate, useRpc, useSdk,
  type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";

import type { VisitRecap } from "@/lib/companion-data";
import type { rpcContract } from "@/lib/rpc";
import { returnBrief } from "@/lib/device-toggle";
import { attention, beforeOpen, changedWhileAway, family, markVisit, previousVisit, recentActivity } from "@/lib/visits";
import { useDeviceToggle } from "./device-settings";
import { Icon } from "./ui/icon";

type Location = { threadId: string; projectId: string };
const active = { experimental_lifecycles: ["active"] } as const;
const title = "Since your last visit";

export function VisitHeader(props: Location) {
  return useDeviceToggle(returnBrief) ? <CurrentVisit key={props.threadId} {...props} /> : null;
}

function CurrentVisit({ threadId, projectId }: Location) {
  const { threads, status } = experimental_useSidebarThreads(active);
  const current = threads.find(t => t.id === threadId && t.projectId === projectId && !t.isHidden && !t.isArchived);
  return status === "ready" && current ? <Visit root={current} rows={family(current, threads)} /> : null;
}

function Visit({ root, rows }: { root: Thread; rows: Thread[] }) {
  const [since] = useState(() => previousVisit(root));
  // Freeze eligibility on entry. An update while reading should never add
  // a row above the conversation and move the viewport.
  const [visible, setVisible] = useState(() => changedWhileAway(rows, since, Date.now()));
  const [expanded, expand] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const mark = () => { if (document.visibilityState === "visible") markVisit(root.id); };
    mark();
    const leave = () => markVisit(root.id);
    const visibility = () => {
      if (document.visibilityState === "hidden") leave();
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", visibility);
      mark();
    };
  }, [root.id]);
  if (!visible || !since) return null;
  const waiting = attention(rows).length;
  const waitingLabel = `${waiting} ${waiting === 1 ? "needs" : "need"} attention`;
  const collapse = () => { expand(false); button.current?.focus({ preventScroll: true }); };
  return <section className="sp-visit" aria-label={title}
    onKeyDown={e => {
      if (expanded && e.key === "Escape") {
        e.preventDefault(); e.stopPropagation(); collapse();
      }
    }}>
    <div className="sp-visit-header">
      <button ref={button} type="button" aria-label={title + (waiting ? ", " + waitingLabel : "")} aria-expanded={expanded} onClick={() => expand(!expanded)}>
        <Icon name="Sparkles" className="size-4" /><span>{title}</span>
        {!!waiting && <b aria-label={waitingLabel}>{waiting}</b>}
        <Icon name="ChevronDown" className="size-3.5 sp-visit-chevron" />
      </button>
      <button type="button" aria-label="Dismiss visit summary" onClick={() => setVisible(false)}>
        <Icon name="X" className="size-4" />
      </button>
    </div>
    {expanded && <RecentWork root={root} rows={rows} since={since} leave={collapse} />}
  </section>;
}

type Activity = ReturnType<typeof recentActivity>;
function date(at: number) {
  return new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// Used from the expanded header and from the explicit Chat tools menu.
// Fetch one bounded page. A slow or missing Recap plugin never blocks it.
export function RecentWork({ root, rows, since = null, leave }: {
  root: Thread; rows: Thread[]; since?: number | null; leave: () => void;
}) {
  const api = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const source = useRef({ api, rpc });
  source.current = { api, rpc };
  const navigate = useBbNavigate();
  const [page, show] = useState<Activity | "unavailable" | null>(null);
  const [recap, save] = useState<VisitRecap | null>(null);
  const [attempt, retry] = useState(0);
  const { id: threadId, projectId } = root;
  useEffect(() => {
    const { api, rpc } = source.current;
    const controller = new AbortController();
    const { signal } = controller;
    show(null);
    save(null);
    void (async () => {
      try {
        const data = await api.threads.timeline({
          threadId, segmentLimit: 12, deferContent: true, includeNestedRows: false, signal,
        });
        if (!signal.aborted) show(recentActivity(data, threadId, since));
      } catch { if (!signal.aborted) show("unavailable"); }
    })();
    void (async () => {
      try {
        const result = await rpc.call("visit_recap", { threadId, projectId });
        if (!signal.aborted && result?.threadId === threadId && result.projectId === projectId) save(result);
      } catch { /* Optional companion. A failed read must never generate a new recap. */ }
    })();
    return () => controller.abort();
  }, [threadId, projectId, since, attempt]);

  function open(row: Thread, messageSeq?: number) {
    if (row.id !== threadId) beforeOpen(row);
    leave();
    if (messageSeq) navigate.toThread(row.id, { messageSeq });
    else if (row.id !== threadId) navigate.toThread(row.id);
  }

  return <div className="sp-recent-work">
    {since && <small>Since {date(since)}</small>}
    {attention(rows).map(({ row, label }) => (
      <button className="sp-visit-decision" key={row.id} type="button" onClick={() => open(row)}
        aria-label={label + " " + (row.id === threadId ? "This chat" : row.displayTitle)}>
        <strong>{label}</strong><span>{row.id === threadId ? "This chat" : row.displayTitle}</span>
        <Icon name="ChevronRight" className="size-4" />
      </button>
    ))}
    {page === null ? <p role="status">Checking recent messages…</p> :
      page === "unavailable" ? <button type="button" onClick={() => retry(n => n + 1)}>Messages unavailable · Try again</button> :
      <>
        {page.completed > 0 && <strong>{page.completed} {page.completed === 1 ? "turn" : "turns"} completed</strong>}
        {page.latest ? <button type="button" onClick={() => open(root, page.latest?.seq)} className="sp-recent-answer">
          <small>{page.latest.evidence ? "Latest reply with links or attachments" : "Latest reply"}</small>
          <span>{page.latest.preview || "Open attachments"}</span>
        </button> : !page.completed && <p>No new replies in the recent messages.</p>}
        {page.evidence.filter(r => r.seq !== page.latest?.seq).map(row =>
          <button type="button" key={row.seq} onClick={() => open(root, row.seq)}>
            Links or attachments · Message {row.seq}<Icon name="ChevronRight" className="size-4" />
          </button>)}
        {page.bounded && <small>Showing the latest part of the conversation.</small>}
      </>}
    {recap?.summary && recap.generatedAt && <details>
      <summary>{since && recap.generatedAt < since ? "Earlier recap" : "Saved recap"} · {date(recap.generatedAt)}</summary>
      <p>{recap.summary}</p>
    </details>}
  </div>;
}
