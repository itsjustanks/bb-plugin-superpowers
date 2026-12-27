import type { PluginSidebarThread as Row, useSdk } from "@get-bb/plugin-sdk/app";
import { sessionOf } from "./provider-sessions";

export type RootPair = { child: Row; parent: Row };
type Threads = Pick<ReturnType<typeof useSdk>["threads"], "get" | "update">;
type Live = Awaited<ReturnType<Threads["get"]>>;

// A visual group of sessions isn't one BB thread. Never split it by moving
// one of its native members, or treat a filtered-out parent as a real root.
export function nestable(t: Row) {
  return !t.isHidden && !t.isArchived && t.archivedAt === null && !t.parentThreadId &&
    !t.lifecycleOwnerThreadId && !t.sourceThreadId && !t.originKind && !t.originPluginId && !sessionOf(t);
}

export function dropIntent(child: Row | undefined, parent: Row | undefined, dx: number, indent: boolean, enabled=true) {
  if (!child || !parent || child.id === parent.id) return null;
  const sortable = child.isPinned && parent.isPinned;
  if (sortable && (!enabled || (!indent && dx < 36))) return "order";
  return enabled && nestable(child) && nestable(parent) ? "nest" : null;
}

function matches(live: Live, row: Row, parentId: string | null) {
  return live.id === row.id && live.projectId === row.projectId && live.title === row.title &&
    live.environmentId === (row.environment?.id ?? null) && live.sectionId === row.sectionId &&
    live.parentThreadId === parentId && live.visibility === "visible" && live.deletedAt === null &&
    live.archivedAt === null && !live.lifecycleOwnerThreadId && !live.sourceThreadId && !live.originKind &&
    !live.originPluginId;
}

const moving = new Set<string>();
export async function moveRoot(threads: Threads, {child, parent}: RootPair, undo=false) {
  if (child.id === parent.id || !nestable(child) || !nestable(parent) ||
      moving.has(child.id) || moving.has(parent.id)) throw Error("Unavailable");
  moving.add(child.id);
  moving.add(parent.id);
  try {
    const [current, target] = await Promise.all([child,parent].map(row=>threads.get({threadId:row.id})));
    if (!current || !target || !matches(current,child,undo ? parent.id : null) || !matches(target,parent,null))
      throw Error("Changed");
    // BB validates depth and cycles. Detaching otherwise inherits the parent's section.
    const parentThreadId = undo ? null : parent.id;
    const result = await threads.update({threadId:child.id,parentThreadId,...(undo ? {sectionId:child.sectionId} : {})});
    if (result.id !== child.id || result.parentThreadId !== parentThreadId) throw Error("Unconfirmed");
  } finally {
    moving.delete(child.id);
    moving.delete(parent.id);
  }
}
