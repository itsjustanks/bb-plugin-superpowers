import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { isDecision, reasonFor, type Reason } from "./chat-activity";

export type WorkEntry = { thread: Thread; reason: Reason | null };
export type BotWork = {
  bot: Thread;
  needs: WorkEntry[];
  running: WorkEntry[];
  queued: WorkEntry[];
  recent: WorkEntry[];
};

// Build once from BB's actual parent links, before folding, folder filters and
// provider grouping. A visual shortcut or an earlier session isn't a worker.
export function indexBotWork(threads: readonly Thread[]) {
  const byId = new Map<string, Thread>();
  const children = new Map<string, Thread[]>();
  for (const thread of threads) {
    if (thread.isHidden || thread.isArchived || byId.has(thread.id)) continue;
    byId.set(thread.id, thread);
    const parent = thread.parentThreadId ?? thread.lifecycleOwnerThreadId;
    if (!parent) continue;
    const group = children.get(parent) ?? [];
    group.push(thread);
    children.set(parent, group);
  }
  return function workFor(id: string, muted?: ReadonlySet<string>): BotWork | null {
    const bot = byId.get(id);
    if (!bot || bot.parentThreadId || bot.lifecycleOwnerThreadId) return null;
    const work: BotWork = { bot, needs: [], running: [], queued: [], recent: [] };
    // Each visible thread has exactly one parent. Follow only descendants of
    // this root and never cross projects or skip past a hidden ancestor.
    const queue = [bot];
    for (let i = 0; i < queue.length; i++) {
      const thread = queue[i]!;
      if (muted?.has(thread.id) || thread.projectId !== bot.projectId) continue;
      const reason = reasonFor(thread);
      const entry = { thread, reason };
      if (isDecision(reason)) work.needs.push(entry);
      else if (reason === "working") work.running.push(entry);
      else if (reason === "queued") work.queued.push(entry);
      else if (thread !== bot || reason === "unread") work.recent.push(entry);
      for (const child of children.get(thread.id) ?? []) queue.push(child);
    }
    work.needs.sort((a, b) => Number(b.reason === "reply") - Number(a.reason === "reply") || latest(a,b));
    work.running.sort(latest);
    work.queued.sort(latest);
    work.recent.sort(latest);
    return work;
  };
}

function latest(a: WorkEntry, b: WorkEntry) {
  return Math.max(b.thread.updatedAt, b.thread.latestAttentionAt) -
    Math.max(a.thread.updatedAt, a.thread.latestAttentionAt);
}

export function openCount(work: BotWork) {
  return work.needs.length + work.running.length + work.queued.length;
}

export function activitySummary(work: BotWork) {
  const parts: string[] = [];
  if (work.needs.length) parts.push(work.needs.length + " to review");
  if (work.running.length) parts.push(work.running.length + " running");
  if (work.queued.length) parts.push(work.queued.length + " queued");
  return parts.join(" · ");
}
