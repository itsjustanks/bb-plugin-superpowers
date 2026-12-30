import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";

export const statusRank = [
  "Needs input", "Queue failed", "Error", "Waiting for host", "Provisioning", "Stopping",
  "Working", "Starting", "Background agent", "Background command", "Workflow running",
  "Planning", "Queued", "Not started", "Draft", "Unread", "Idle",
] as const;
export type Status = typeof statusRank[number];

export function liveStatus(thread: Thread): Status {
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
  if (indicator==="runtime" || indicator==="working-draft") return "Working";
  if (activity.backgroundAgents || indicator === "background-agent") return "Background agent";
  if (activity.backgroundCommands || indicator === "background-command") return "Background command";
  if (activity.workflows || indicator === "workflow") return "Workflow running";
  if (activity.planMode || indicator === "plan-mode") return "Planning";
  if (queuedWork === "waiting" || indicator === "queued-waiting") return "Queued";
  if (status === "pending" || runtimeStatus === "pending") return "Not started";
  if (indicator === "draft") return "Draft";
  if (thread.isUnread || indicator === "unread-success") return "Unread";
  return "Idle";
}

export const parentOf = (thread: Thread) => thread.parentThreadId ?? thread.lifecycleOwnerThreadId;
export function projectTree(projectId: string, threads: readonly Thread[]) {
  return visibleTree(threads.filter(t => t.projectId === projectId && t.originKind !== "fork" && !t.sourceThreadId));
}

function visibleTree(threads: readonly Thread[]) {
  const visible = new Map(threads.filter(t => !t.isHidden && !t.isArchived && t.archivedAt == null)
    .map(t => [t.id, t]));

  // Never attribute a dangling, hidden or cyclic chain to another thread.
  // Memoize each path so deep delegation trees still take linear time.
  const rooted = new Map<string, boolean>();
  function hasRoot(id: string) {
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

  return {visible, hasRoot};
}

const running = new Set<Status>([
  "Working", "Starting", "Provisioning", "Stopping", "Planning",
  "Background agent", "Background command", "Workflow running",
]);

export function activityKind(status: Status) {
  if (running.has(status)) return "running";
  if (status === "Needs input" || status === "Queue failed" || status === "Error") return "attention";
  if (status === "Waiting for host" || status === "Queued") return "waiting";
  return "quiet";
}

export type ActivityRow = {
  thread: Thread; status: Status; kind: ReturnType<typeof activityKind>; parent?: Thread;
};

// Use the same live list as the sidebar. A child may belong to a different
// project, so checking only projectId loses real workers. Never follow title
// matches, source-thread mentions, or links through unavailable projects.
export function projectActivity(projectId: string, threads: readonly Thread[], projects: ReadonlySet<string>) {
  const { visible, hasRoot } = visibleTree(threads.filter(t => projects.has(t.projectId)));
  const related = new Map<string, boolean>();
  function inProjectTree(thread: Thread) {
    const path: string[] = [];
    let current: Thread | undefined = thread;
    while (current && !related.has(current.id) && current.projectId !== projectId) {
      path.push(current.id);
      current = visible.get(parentOf(current) ?? "");
    }
    const match = current?.projectId === projectId || related.get(current?.id ?? "") === true;
    for (const id of path) related.set(id, match);
    return match;
  }

  const rows: ActivityRow[] = [];
  const runningRows: ActivityRow[] = [];
  let working = 0;
  let attention = 0;
  let waiting = 0;
  for (const thread of visible.values()) {
    if (!hasRoot(thread.id)) continue;
    const status = liveStatus(thread);
    const kind = activityKind(status);
    const row: ActivityRow = { thread, status, kind, parent:visible.get(parentOf(thread) ?? "") };
    if (kind === "running") runningRows.push(row);
    if (!inProjectTree(thread)) continue;
    if (kind === "running") working++;
    if (kind === "attention") attention++;
    if (kind === "waiting") waiting++;
    rows.push(row);
  }
  return { rows, working, attention, waiting, runningRows };
}

const priority = {attention:0, running:1, waiting:2, quiet:3};
export function activityOrder(a:ActivityRow, b:ActivityRow) {
  return priority[a.kind] - priority[b.kind] || b.thread.updatedAt - a.thread.updatedAt ||
    a.thread.id.localeCompare(b.thread.id);
}

// Keep the preview stable when an unrelated thread is read or renamed.
// Prefer work delegated by this chat, then a peer, then this chat itself.
export function featuredActivity(rows: readonly ActivityRow[], currentId: string) {
  const rank = (row: ActivityRow) => {
    if (row.kind === "attention") return 3;
    if (row.kind === "waiting") return 4;
    if (row.thread.id === currentId) return 2;
    return row.parent?.id === currentId ? 0 : 1;
  };
  let best: ActivityRow | undefined;
  for (const row of rows) {
    if (row.kind === "quiet") continue;
    if (!best || rank(row) < rank(best) || (rank(row) === rank(best) &&
        row.thread.experimental_statusChangedAt > best.thread.experimental_statusChangedAt)) best = row;
  }
  return best;
}

export function activityDetails({thread, status}: ActivityRow) {
  const {backgroundAgents, backgroundCommands, workflows} = thread.activity;
  const details: string[] = [];
  if (backgroundAgents) details.push(backgroundAgents === 1 ? "1 background agent" : backgroundAgents+" background agents");
  if (backgroundCommands) details.push(backgroundCommands === 1 ? "1 command" : backgroundCommands+" commands");
  if (workflows) details.push(workflows === 1 ? "1 workflow" : workflows+" workflows");
  if (thread.queuedWork === "waiting" && status !== "Queued") details.push("Message queued");
  return details;
}

export function activityDuration({thread, status}: Pick<ActivityRow,"thread"|"status">, now: number) {
  // A thread's transition time isn't the start of its background jobs.
  const start = thread.experimental_statusChangedAt;
  if (status !== "Working" || thread.status !== "active" || !start || start > now) return "";
  const mins = Math.floor((now - start) / 60_000);
  if (!mins) return "<1m";
  if (mins < 60) return mins+"m";
  return Math.floor(mins / 60)+"h"+(mins % 60 ? " "+mins % 60+"m" : "");
}
