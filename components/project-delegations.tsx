import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useBbNavigate, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import type { AgentPage } from "@/lib/project-info";
import { infoFetch } from "./project-info-request";
import { Icon } from "./ui/icon";
import "./project-delegations.css";

type Props = { projectId:string; threads:Thread[]; parent?:Thread; close?:()=>void };
const batch = 6;
const statusRank = [
  "Needs input", "Queue failed", "Error", "Waiting for host", "Provisioning", "Stopping",
  "Working", "Starting", "Background agent", "Background command", "Workflow running",
  "Planning", "Queued", "Not started", "Draft", "Unread", "Idle",
] as const;
type Status = typeof statusRank[number];

function liveStatus(thread: Thread): Status {
  const { activity, indicator, queuedWork, runtimeStatus, status } = thread;
  if (thread.hasPendingInteraction || indicator === "waiting-for-input") return "Needs input";
  if (queuedWork === "failed" || indicator === "queued-failed") return "Queue failed";
  if (status === "error" || runtimeStatus === "error" || indicator === "unread-error") return "Error";
  switch (runtimeStatus === "idle" ? status : runtimeStatus) {
    case "waiting-for-host": return "Waiting for host";
    case "provisioning": return "Provisioning";
    case "stopping": return "Stopping";
    case "active": return "Working";
    case "starting": return "Starting";
  }
  if (activity.backgroundAgents || indicator === "background-agent") return "Background agent";
  if (activity.backgroundCommands || indicator === "background-command") return "Background command";
  if (activity.workflows || indicator === "workflow") return "Workflow running";
  if (activity.planMode || indicator === "plan-mode") return "Planning";
  if (queuedWork === "waiting" || indicator === "queued-waiting") return "Queued";
  if (status === "pending" || runtimeStatus === "pending") return "Not started";
  if (indicator === "draft" || indicator === "working-draft") return "Draft";
  if (thread.isUnread || indicator === "unread-success") return "Unread";
  return "Idle";
}

const parentOf = (thread: Thread) => thread.parentThreadId ?? thread.lifecycleOwnerThreadId;
type Group = { parent:Thread; children:{ thread:Thread; status:Status }[] };

function liveGroups(projectId:string, threads:Thread[], initial?:Thread) {
  const visible = new Map(threads.filter(thread => thread.projectId === projectId &&
    !thread.isHidden && !thread.isArchived && thread.archivedAt == null &&
    thread.originKind !== "fork" && !thread.sourceThreadId).map(thread => [thread.id, thread]));

  // A dangling, hidden or cyclic chain must never appear as work on a
  // different chat. Cache validated paths so deep chains take linear time.
  const rooted = new Map<string, boolean>();
  function hasRoot(id:string) {
    const path = new Set<string>();
    let current: string | null = id;
    while (current !== null && visible.has(current) && !rooted.has(current) && !path.has(current)) {
      path.add(current);
      current = parentOf(visible.get(current)!);
    }
    const valid = current === null || rooted.get(current) === true;
    for (const visited of path) rooted.set(visited, valid);
    return valid;
  }

  const groups = new Map<string, Group>();
  for (const thread of visible.values()) {
    const parentId = parentOf(thread);
    if (!parentId || !hasRoot(thread.id)) continue;
    const group = groups.get(parentId) ?? { parent: visible.get(parentId)!, children: [] };
    group.children.push({ thread, status: liveStatus(thread) });
    groups.set(parentId, group);
  }
  const selected = initial?.projectId === projectId && hasRoot(initial.id) ? visible.get(initial.id) : undefined;
  const ordered = [...groups.values()].sort((a,b) =>
    Number(b.parent.id === selected?.id) - Number(a.parent.id === selected?.id) ||
    a.parent.displayTitle.localeCompare(b.parent.displayTitle) || a.parent.id.localeCompare(b.parent.id));
  for (const { children } of ordered) children.sort((a,b) =>
    statusRank.indexOf(a.status) - statusRank.indexOf(b.status) ||
    b.thread.updatedAt - a.thread.updatedAt || a.thread.id.localeCompare(b.thread.id));
  return { groups: ordered, selected: initial ? selected : ordered[0]?.parent };
}

export function ProjectDelegations(props:Props) {
  return <Delegations key={JSON.stringify([props.projectId, props.parent?.id])} {...props}/>;
}

function Delegations({ projectId, threads, parent, close }:Props) {
  const nav = useBbNavigate();
  const heading = useId();
  const [shown, setShown] = useState(batch);
  const { groups, selected } = useMemo(() => liveGroups(projectId, threads, parent), [projectId, threads, parent]);
  const total = groups.reduce((count, group) => count + group.children.length, 0);
  if (!total && !selected) return null;

  let remaining = shown;
  return <section className="sp-pr-block sp-delegations" aria-labelledby={total ? heading : undefined}
    aria-label={total ? undefined : "Delegated work"}>
    {!!total && <header className="sp-delegations-heading">
      <h3 id={heading}>Delegated work</h3>
      <span>{total} {total === 1 ? "child chat" : "child chats"}</span>
    </header>}
    {groups.map(({ parent: chat, children }) => {
      const portion = children.slice(0, remaining);
      remaining -= portion.length;
      if (!portion.length) return null;
      return <section key={chat.id} className="sp-delegations-group">
        <h4 title={chat.displayTitle}>{chat.displayTitle}</h4>
        <ul>
          {portion.map(({ thread, status }) => <li key={thread.id}>
            <button type="button" className="sp-delegations-chat" onClick={() => {
              close?.();
              nav.toThread(thread.id);
            }}>
              <span title={thread.displayTitle}>{thread.displayTitle}</span>{" "}
              <small>{status}</small>
            </button>
          </li>)}
        </ul>
      </section>;
    })}
    {total > batch && <button type="button" className="sp-delegations-action"
      onClick={() => setShown(shown < total ? shown + batch : batch)}>
      {shown < total ? "Show more child chats" : "Show fewer child chats"}
    </button>}
    {selected && <ProviderReview key={selected.id} chat={selected}/>}
  </section>;
}

const providerStatus: Record<AgentPage["agents"][number]["status"], string> = {
  pending: "Pending", completed: "Completed", error: "Error", interrupted: "Interrupted",
};
type Review = { state:"loading" | "error" } | { state:"ready"; page:AgentPage };

function ProviderReview({ chat }: { chat:Thread }) {
  const [review, setReview] = useState<Review>();
  const request = useRef<AbortController | undefined>(undefined);
  const details = useId();
  function cancel() {
    request.current?.abort();
    request.current = undefined;
  }
  useLayoutEffect(() => cancel, []);

  async function toggle() {
    if (review && review.state !== "error") {
      cancel();
      setReview(undefined);
      return;
    }
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setReview({ state:"loading" });
    try {
      const page = await infoFetch({ action:"agents", projectId:chat.projectId, threadId:chat.id }, controller.signal);
      if (request.current === controller) setReview({ state:"ready", page });
    } catch {
      if (request.current === controller) setReview({ state:"error" });
    } finally {
      if (request.current === controller) request.current = undefined;
    }
  }

  const label = !review ? "Review provider agents" : review.state === "error"
    ? "Retry provider review" : "Hide provider agents";
  return <div className="sp-delegations-review">
    <button type="button" className="sp-delegations-action" aria-expanded={!!review} aria-controls={details}
      onClick={toggle}><Icon name="GitBranch"/>{label}</button>
    <div id={details} hidden={!review}>
      {review && <p>Recent provider agents in <strong>{chat.displayTitle}</strong></p>}
      {review?.state === "loading" && <p role="status">Reading recent delegation activity…</p>}
      {review?.state === "error" && <p role="alert">Couldn’t read provider delegation activity.</p>}
      {review?.state === "ready" && <>
        {review.page.agents.length ? <ul aria-label="Recent provider agents">
          {review.page.agents.map(({ label, status }, index) => <li key={index}>
            <span>{label}</span><small>{providerStatus[status]}</small>
          </li>)}
        </ul> : <p role="status">No delegation activity in the recent timeline.</p>}
        {review.page.truncated && <p>Only a recent slice of the timeline was checked.</p>}
      </>}
    </div>
  </div>;
}
