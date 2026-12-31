import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  useBbNavigate, useRpc, useSdk,
  type PluginSidebarThread as Thread,
} from "@get-bb/plugin-sdk/app";

import type { VisitRecap } from "@/lib/companion-data";
import type { rpcContract } from "@/lib/rpc";
import { returnBrief } from "@/lib/device-toggle";
import { attention, beforeOpen, changedChildren, changedWhileAway, family, markVisit, previousVisit, recentActivity } from "@/lib/visits";
import { summaryText } from "@/lib/work-so-far";
import { useDeviceToggle } from "./device-settings";
import { Icon } from "./ui/icon";
import { WorkStep } from "./work-step";

const title = "Since your last visit";

type Props = {
  root: Thread;
  threads: Thread[];
  children?: (toggle: ReactNode) => ReactNode;
};

// Reuse the project row and its pane-local inventory. Children without a
// project row keep their standalone catch-up control.
export function VisitHeader(props: Props) {
  return useDeviceToggle(returnBrief) ? <Visit {...props}/> : props.children?.(null) ?? null;
}

function Visit({ root, threads, children }: Props) {
  const rows = family(root, threads);
  const [since] = useState(() => previousVisit(root));
  // Freeze eligibility on entry. An update while reading should never add
  // a row above the conversation and move the viewport.
  const [visible, setVisible] = useState(() => changedWhileAway(rows, since, Date.now()));
  const [expanded, expand] = useState(false);
  const detailsId = useId();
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
  if (!visible || !since) return children?.(null) ?? null;
  const waiting = attention(rows).length;
  const waitingLabel = `${waiting} ${waiting === 1 ? "needs" : "need"} attention`;
  const collapse = () => { expand(false); button.current?.focus({ preventScroll: true }); };
  const escape = (event: KeyboardEvent<HTMLElement>) => {
    if (!expanded || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    collapse();
  };
  const trigger = <button ref={button} type="button" title={title}
    className={children ? "sp-visit-toggle" : undefined}
    aria-label={title + (waiting ? ", " + waitingLabel : "")}
    aria-expanded={expanded} aria-controls={expanded ? detailsId : undefined}
    onKeyDown={escape} onClick={() => expand(!expanded)}>
    <Icon name="Sparkles" className="size-4" /><span className="sp-visit-label">{children ? "Catch up" : title}</span>
    {!!waiting && <b aria-label={waitingLabel}>{waiting}</b>}
    {!children && <Icon name="ChevronDown" className="size-3.5 sp-visit-chevron" />}
  </button>;
  return <>
    {children?.(trigger)}
    {(!children || expanded) && <section className="sp-visit" aria-label={title}
      onKeyDown={escape}>
      <div className="sp-visit-header">
        {children ? <span>{title}</span> : trigger}
        <button type="button" aria-label="Dismiss visit summary" onClick={() => setVisible(false)}>
          <Icon name="X" className="size-4" />
        </button>
      </div>
      {expanded && <RecentWork id={detailsId} root={root} rows={rows} since={since} leave={collapse} />}
    </section>}
  </>;
}

type Activity = ReturnType<typeof recentActivity>;
function date(at: number) {
  return new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// Used from the expanded header and from the explicit Chat tools menu.
// Fetch one bounded page. A slow or missing Recap plugin never blocks it.
export function RecentWork({ id, root, rows, since = null, leave }: {
  id?: string; root: Thread; rows: Thread[]; since?: number | null; leave: () => void;
}) {
  const api = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const source = useRef({ api, rpc });
  source.current = { api, rpc };
  const navigate = useBbNavigate();
  const [page, show] = useState<Activity | "unavailable" | null>(null);
  const [recap, save] = useState<VisitRecap | null>(null);
  const [attempt, retry] = useState(0);
  const [sourcesOpen, showSources] = useState(false);
  const sourceId = useId();
  const { id: threadId, projectId } = root;
  useEffect(() => {
    const { api, rpc } = source.current;
    const controller = new AbortController();
    const { signal } = controller;
    show(null);
    save(null);
    showSources(false);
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

  const decisions = attention(rows);
  const children = changedChildren(rows, threadId, since, Date.now());
  const busy = ["starting","active","stopping"].includes(root.status);
  const saved = recap?.summary && recap.generatedAt ? summaryText(recap.summary, 500) : "";
  const activity = page && page !== "unavailable" ? page : null;
  // Only lead with a saved recap if it covers the visible work. An older
  // snapshot is still useful, but it must not pass for a new update.
  const current = !!(saved && recap?.generatedAt && !busy && root.status !== "error" &&
    recap.generatedAt > (since ?? 0) && recap.generatedAt >= root.latestAttentionAt &&
    recap.generatedAt >= (activity?.latestAt ?? 0) && recap.generatedAt <= Date.now());
  const update = current ? saved : activity?.updates[0]?.preview;
  const destination = (row: Thread, label: string, decision: boolean) => {
    const name = row.id === threadId ? "This chat" : row.displayTitle;
    return <button className={decision ? "sp-visit-decision" : "sp-visit-child"} key={row.id}
      type="button" onClick={() => open(row)} aria-label={label + " " + name}>
      <strong>{label}</strong><span>{name}</span>
      <Icon name="ChevronRight" className="size-4" />
    </button>;
  };
  return <div className="sp-recent-work" id={id}>
    {decisions.map(({row,label}) => destination(row, label, true))}
    {(since || current || !!activity?.completed) && <div className="sp-visit-meta">
      {current && <span>Saved recap</span>}
      {!!activity?.completed && <span>{activity.completed} {activity.completed === 1 ? "turn" : "turns"} completed</span>}
      {since && <span>Since {date(since)}</span>}
    </div>}
    {update && <p className="sp-recent-copy">{update}</p>}
    {busy && <WorkStep threadId={threadId} projectId={projectId} />}
    {children.map(({row,label}) => destination(row, label, false))}
    {page === null ? <p role="status">Checking recent messages…</p> :
      page === "unavailable" ? <button type="button" onClick={() => retry(n => n + 1)}>Messages unavailable · Try again</button> :
      <>
        {!update && !page.latest && !page.completed && !busy && !decisions.length && !children.length &&
          <p>No new replies in the recent messages.</p>}
        {!!page.sources.length && <div className="sp-visit-sources">
          <button type="button" aria-expanded={sourcesOpen} aria-controls={sourcesOpen ? sourceId : undefined}
            onClick={() => showSources(!sourcesOpen)}>
            Source messages ({page.sources.length})
            <Icon name={sourcesOpen ? "ChevronUp" : "ChevronDown"} className="size-3.5" />
          </button>
          {sourcesOpen && <div id={sourceId}>{page.sources.map(row =>
            <button type="button" key={row.seq} onClick={() => open(root, row.seq)}>
              <span><small>{row.evidence ? "Links or attachments" : "Reply"} · Message {row.seq}</small>
                {row.preview}</span>
              <Icon name="ArrowUpRight" className="size-4" />
            </button>)}</div>}
        </div>}
        {page.bounded && <small>Showing the latest part of the conversation.</small>}
      </>}
    {saved && !current && recap?.generatedAt && <details>
      <summary>Earlier recap · {date(recap.generatedAt)}</summary>
      <p>{saved}</p>
    </details>}
  </div>;
}
