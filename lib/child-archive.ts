import type { PluginSidebarThread, useSdk } from "@get-bb/plugin-sdk/app";
import { z } from "zod";
import { checkWorktree, sameProof, type WorktreeProof } from "./child-checkout";

type Sdk = ReturnType<typeof useSdk>;
type Live = Awaited<ReturnType<Sdk["threads"]["list"]>>[number];
export type Child = Pick<PluginSidebarThread,
  "id" | "projectId" | "displayTitle" | "updatedAt" | "parentThreadId" | "isArchived" |
  "isHidden" | "isPinned" | "lifecycleOwnerThreadId" | "hasPendingInteraction" |
  "status" | "runtimeStatus" | "indicator" | "activity" | "queuedWork" | "originKind" |
  "experimental_workEnvironmentIds" | "environment">;
export type Review = { id: string; stamp: number; reason?: string; worktree?: WorktreeProof };
export type Parent = { id: string; projectId: string };
const changed = "Changed since review";
const unavailable = "Couldn’t verify safety";
const different = "Separate checkout · review individually";
const cascade = "Has dependent threads";
const queue = "Queued work";
const running = "Still working";
const unstarted = "No completed turn";
const input = "Needs your input";

const retention = z.object({ policy: z.object({
  deleteAfterDays: z.number().int().nonnegative().nullable(),
  deleteStorageOnArchive: z.boolean(),
}) });

export async function archiveNotice(sdk: Sdk) {
  try {
    const { policy } = retention.parse(await sdk.plugins.callRpc({
      pluginId: "bb--storage-retention", method: "state", input: null, outputSchema: retention,
    }));
    const days = policy.deleteAfterDays;
    return [
      policy.deleteStorageOnArchive && "BB can delete stored thread files after archive.",
      days !== null && `History can be deleted after ${days} archived ${days === 1 ? "day" : "days"}.`,
    ].filter(Boolean).join(" ") || "BB’s archive retention settings apply.";
  } catch {
    return "BB retention applies. Archived files and history may be deleted.";
  }
}

export function directChildren<T extends Child>(parent: Parent, threads: readonly T[]) {
  return threads.filter(t => t.parentThreadId === parent.id && t.id !== parent.id && !t.isHidden && !t.isArchived);
}

// The live sidebar protects local drafts too. Only treat an idle child as a
// candidate. The owner explicitly attests to the outcome and integration.
export function sidebarReason(parent: Parent, t: Child): string | undefined {
  if (t.parentThreadId !== parent.id || t.id === parent.id || t.isArchived || t.isHidden) return changed;
  if (t.projectId !== parent.projectId) return "Different project";
  if (t.isPinned) return "Pinned";
  if (t.lifecycleOwnerThreadId || t.originKind) return "Linked thread";
  if (t.hasPendingInteraction || t.indicator === "waiting-for-input") return input;
  if (t.indicator === "draft" || t.indicator === "working-draft") return "Unsent draft";
  if (t.status === "error" || t.indicator === "unread-error") return "Needs follow-up";
  if (t.queuedWork !== "none") return queue;
  if (t.status === "pending") return unstarted;
  if (t.status !== "idle" || t.runtimeStatus !== "idle" ||
      Object.values(t.activity).some(count => count !== 0)) return running;
  if (t.experimental_workEnvironmentIds.length) return "Attached checkouts · review in BB";
}

function liveReason(parent: Parent | null, t: Live | undefined, child: Child, expectedEnvironment: string | null) {
  if (!t || t.id !== child.id || t.id === parent?.id || t.parentThreadId !== (parent?.id ?? null) ||
      t.projectId !== (parent?.projectId ?? child.projectId) || t.updatedAt !== child.updatedAt || t.visibility !== "visible" ||
      t.archivedAt !== null || t.deletedAt !== null) return changed;
  if (t.pinnedAt !== null) return "Pinned";
  if (t.originKind || t.originPluginId || t.lifecycleOwnerThreadId || t.sourceThreadId) return "Linked thread";
  if (t.hasPendingInteraction !== false) return input;
  if (t.queuedWork !== "none") return queue;
  if (t.status !== "idle" || t.runtime.displayStatus !== "idle" || t.runtime.failure ||
      t.activity.activeWorkflowCount !== 0 || t.activity.activeBackgroundAgentCount !== 0 ||
      t.activity.activeBackgroundCommandCount !== 0 || t.activity.activePlanModeCount !== 0) return running;
  // The last thread leaving a BB-managed checkout can retire its files.
  if (t.workEnvironmentIds.length || t.environmentId !== expectedEnvironment) return different;
}

// A filtered or unfolded sidebar can hide dependents. Confirm the exact
// impact with BB before invoking its native single-chat archive action.
export async function canArchiveRoot(sdk: Sdk, chat: Child) {
  if (chat.parentThreadId || (chat.environment && chat.environment.isWorktree !== false)) return false;
  try {
    const threadIds = [chat.id];
    const [scope, rows] = await Promise.all([
      sdk.threads.experimental_listCascade({threadIds, action:"archive"}),
      sdk.threads.list({threadIds, limit:1, archived:false}),
    ]);
    const target = scope.threads[0];
    return scope.threads.length === 1 && target?.threadId === chat.id &&
      target.cascadeThreadIds.every(id => id === chat.id) &&
      !liveReason(null, rows[0], chat, chat.environment?.id ?? null);
  } catch { return false; }
}

// Fresh per-action reads only. No message bodies, timers, subscriptions or
// state-changing calls while the dialog opens.
export async function reviewChild(sdk: Sdk, parent: Parent, child: Child, single = false): Promise<Review> {
  const id = child.id;
  const result = (reason?: string): Review => ({ id, stamp: child.updatedAt, reason });
  const initial = sidebarReason(parent, child);
  // A copied chat may have no native BB turn yet. Resolve its durable role
  // before labelling it as unstarted, but never offer to archive it.
  if (initial && initial !== unstarted) return result(initial);
  const arg = { threadId: id };
  try {
    const [meta, own] = await Promise.all([
      sdk.threads.getPluginMetadata({ threadId: parent.id }),
      sdk.threads.getPluginMetadata(arg),
    ]);
    if (meta.mainChatId === id) return result("Main chat");
    if (own.protectedConversation === true) return result("Workspace conversation");
    if (initial) return result(initial);
    const [root, leaf] = await Promise.all([
      sdk.threads.get({ threadId: parent.id }),
      sdk.threads.get(arg),
    ]);
    if (root.id !== parent.id || root.visibility !== "visible" || root.projectId !== parent.projectId ||
        root.deletedAt !== null || root.archivedAt !== null || leaf.id !== id || leaf.failedTurn ||
        leaf.queuedMessageCount !== 0 || leaf.parentThreadId !== root.id || leaf.updatedAt !== child.updatedAt)
      return result(changed);
    if (leaf.workEnvironmentIds.length) return result("Attached checkouts · review in BB");
    const separate = leaf.environmentId !== root.environmentId;
    if (separate && (!single || !leaf.environmentId)) return result(different);
    if (child.environment && child.environment.id !== leaf.environmentId) return result(changed);
    const [tasks, terminals, schedules, head] = await Promise.all([
      sdk.threads.experimental_backgroundTasks.list(arg),
      sdk.terminals.list({ scope: { kind: "thread", threadId: id } }),
      // A disabled companion may still have saved schedules. An unavailable
      // inventory must never be interpreted as an empty one.
      Promise.resolve().then(() => sdk.plugins.callRpc({
        pluginId: "automations", method: "automations_list",
        input: { targetThreadId: id }, outputSchema: z.array(z.unknown()),
      })).catch(() => null),
      sdk.threads.experimental_headState(arg),
    ]);
    if (tasks.backgroundTasks.length) return result(running);
    if (terminals.sessions.length) return result("Terminal still attached");
    if (!Array.isArray(schedules)) return result("Can’t check Automations");
    if (schedules.length) return result("Scheduled work");
    if (head.pendingTodos?.items.some(task => task.status !== "completed")) return result("Unfinished tasks");
    const [scope, rows, latestMain, latestChild, latestParent, linked] = await Promise.all([
      sdk.threads.experimental_listCascade({ threadIds: [id], action: "archive" }),
      sdk.threads.list({ threadIds: [id], limit: 1, archived: false }),
      sdk.threads.getPluginMetadata({ threadId: parent.id }),
      sdk.threads.getPluginMetadata(arg),
      sdk.threads.get({ threadId: parent.id }),
      sdk.plugins.callRpc({
        pluginId: "superpowers", method: "switch_protected",
        input: { threadId: id }, outputSchema: z.boolean(),
      }),
    ]);
    if (linked !== false) return result(linked === true ? "Provider session" : unavailable);
    if (latestMain.mainChatId === id) return result("Main chat");
    if (latestChild.protectedConversation === true) return result("Workspace conversation");
    if (latestParent.id !== parent.id || latestParent.projectId !== parent.projectId ||
        latestParent.visibility !== "visible" || latestParent.archivedAt !== null ||
        latestParent.deletedAt !== null || latestParent.environmentId !== root.environmentId)
      return result(changed);
    const match = scope.threads.find(t => t.threadId === id);
    if (!match || match.cascadeThreadIds.some(other => other !== id)) return result(cascade);
    const reason = liveReason(parent, rows[0], child, leaf.environmentId);
    if (reason || !separate || !leaf.environmentId) return result(reason);
    // Read the fresh working tree last, after the slower safety checks.
    const checkout = await checkWorktree(sdk, child, leaf.environmentId, root.environmentId);
    if ("reason" in checkout) return result(checkout.reason);
    return { ...result(), worktree: checkout.proof };
  } catch {
    return result(unavailable);
  }
}

// A confirmation grants authority for this exact set, in this parent, once.
// BB has no atomic "archive if unchanged" call. Never retry an uncertain write.
export async function archiveReviewed(
  sdk: Sdk, parent: Parent, chosen: Review[], current: () => readonly Child[] | null,
) {
  const done: string[] = [];
  const kept = new Map<string, string>();
  const seen = new Set<string>();
  for (const item of chosen) {
    const id = item.id;
    if (seen.has(id)) continue;
    seen.add(id);
    const read = () => current()?.find(t => t.id === id);
    const t = read();
    if (item.reason || !t || t.updatedAt !== item.stamp) { kept.set(id, item.reason || changed); continue; }
    const checked = await reviewChild(sdk, parent, t, !!item.worktree && chosen.length === 1);
    const latest = read();
    if (checked.reason || !latest || latest.updatedAt !== item.stamp || sidebarReason(parent, latest) ||
        !sameProof(item.worktree, checked.worktree) ||
        (item.worktree && (latest.environment?.id !== item.worktree.id ||
          latest.environment.branchName !== item.worktree.branch))) {
      kept.set(id, checked.reason || changed);
      continue;
    }
    try {
      const response = await sdk.threads.archive({ threadId: id });
      if (!response.ok || response.archivedThreadIds.length !== 1 || response.archivedThreadIds[0] !== id)
        throw new Error("Unexpected archive scope");
      done.push(id);
    } catch {
      kept.set(id, "Verify in BB before retrying");
      return { done, kept, uncertain: true, unconfirmedId: id };
    }
  }
  return { done, kept, uncertain: false };
}
