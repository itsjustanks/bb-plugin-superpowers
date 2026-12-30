import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import type { Chat } from "./model";
import { laneOf } from "./status";

export type FocusView = "all" | "needs" | "activity";
export type Reason = "reply" | "failed" | "working" | "queued" | "unread";
export type FollowUp = "draft" | "suggestion";
export type Destination = { thread: Thread; root: Chat; parent?: Thread; reason: Reason | FollowUp };
export const REPLY_BATCH = 24;
export const activityGroups = ["working", "queued", "unread"] as const;
export const isDecision = (reason: Reason | null) => reason === "reply" || reason === "failed";

// Reading or renaming a chat also changes updatedAt. Keep an outstanding
// request in place until its attention or status marker actually changes.
export function attentionTime(thread: Thread) {
  return Math.max(thread.experimental_statusChangedAt || thread.updatedAt, thread.latestAttentionAt);
}

/** A thread is a single destination, even if it's both active and unread. */
export function reasonFor(t: Thread): Reason | null {
  if (t.hasPendingInteraction || t.indicator === "waiting-for-input") return "reply";
  const lane = laneOf(t);
  if (lane === "attention" || t.status === "error" || t.runtimeStatus === "error") return "failed";
  if (t.runtimeStatus==="waiting-for-host") return "queued";
  if ((t.indicator === "queued-waiting" || t.queuedWork === "waiting") &&
      t.status !== "active" && t.runtimeStatus !== "active") return "queued";
  if (lane === "working") return "working";
  if (lane === "done" || t.isUnread) return "unread";
  return null;
}

// A saved draft or prediction is a next step, never a permission prompt or
// evidence that work is still running. Keep reasonFor() for actual work.
export function maySuggest(thread: Thread) {
  const state = reasonFor(thread);
  return !thread.isHidden && !thread.isArchived && thread.archivedAt==null && thread.status === "idle" &&
    (state === null || state === "unread");
}

export function chatActivity(chats: readonly Chat[], muted: ReadonlySet<string>,
  drafts?: ReadonlySet<string>, suggested?: ReadonlySet<string>) {
  const rows = new Map<string, Thread>();
  for (const { thread, children } of chats) {
    rows.set(thread.id, thread);
    for (const child of children) rows.set(child.id, child);
  }
  const included=new Map<string,Thread>();
  const needs: Destination[] = [];
  const followUps = new Map<string, FollowUp>();
  const activity: Destination[] = [];
  const previews = new Map<string, Destination[]>();
  const totals = { working: 0, queued: 0, unread: 0 };
  const counts = { reply: 0, failed: 0, draft: 0, suggestion: 0 };
  for (const root of chats) {
    if (muted.has(root.thread.id)) continue;
    for (const thread of [root.thread, ...root.children]) {
      if (thread.isHidden || thread.isArchived || thread.archivedAt!=null || muted.has(thread.id) || included.has(thread.id)) continue;
      included.set(thread.id,thread);
      const state = reasonFor(thread);
      let reason: Destination["reason"] | null = state;
      if (state === null || state === "unread") {
        if (drafts?.has(thread.id) || thread.indicator === "draft") reason = "draft";
        else if (suggested?.has(thread.id) && maySuggest(thread)) reason = "suggestion";
      }
      if (!reason) continue;
      const parent = rows.get(thread.parentThreadId ?? thread.lifecycleOwnerThreadId ?? "");
      const item = { root, thread, reason, parent: parent?.id === thread.id ? undefined : parent };
      if (reason === "draft" || reason === "suggestion") {
        counts[reason]++;
        followUps.set(thread.id, reason);
        needs.push(item);
      } else if (reason === "reply" || reason === "failed") {
        counts[reason]++;
        needs.push(item);
        if (thread !== root.thread) {
          const group = previews.get(root.thread.id) ?? [];
          group.push(item);
          previews.set(root.thread.id, group);
        }
      } else {
        activity.push(item);
        totals[reason]++;
      }
    }
  }
  const rank = { reply: 0, failed: 1, draft: 2, suggestion: 3, working: 4, queued: 5, unread: 6 };
  const order = (a: Destination, b: Destination) => rank[a.reason] - rank[b.reason] ||
    (a.reason === "reply" || a.reason === "failed"
      ? attentionTime(b.thread) - attentionTime(a.thread) || a.thread.id.localeCompare(b.thread.id)
      : Math.max(b.thread.updatedAt, b.thread.latestAttentionAt) - Math.max(a.thread.updatedAt, a.thread.latestAttentionAt));
  for (const group of previews.values()) group.sort(order);
  return { threads:[...included.values()], needs: needs.sort(order), activity: activity.sort(order), totals, previews, followUps,
    counts, required: counts.reply + counts.failed };
}
export type ChatActivity = ReturnType<typeof chatActivity>;
