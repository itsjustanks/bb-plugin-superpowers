import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";

/** A relationship, never a reassignment of a provider's thread or messages. */
export type Switch = { from: string; to: string; separate: boolean; replaced?: true };
export type Pair = Pick<Switch, "from" | "to">;
export type Replacement = {
  key: string;
  title: string;
  earlierTitle: string;
  currentTitle: string | null;
  pinned: boolean;
  currentPinned: boolean;
};
export type ReplaceRequest = Pair & (
  { mode: "confirmed"; key: string } | { mode: "automatic"; providerId: string; arrivalTitle: string | null }
);
export type Switches = { revision: number; links: Switch[] };
export const SWITCH_CHANNEL = "provider-sessions";
export const EMPTY_SWITCHES: Switches = { revision: 0, links: [] };
export const MAX_SWITCHES = 400;
export const threadIdPattern = /^thr_[a-zA-Z0-9_-]{1,128}$/;

export function providerLabel(id: string) {
  switch (id) {
    case "claude-code": return "Claude Code";
    case "codex": return "Codex";
    case "opencode": return "OpenCode";
    default: return id;
  }
}

type Source = {
  id: string; projectId: string; parentThreadId: string | null;
  providerId: string; createdAt: number; lifecycleOwnerThreadId: string | null;
  originKind: string | null; sourceThreadId: string | null; originPluginId: string | null;
};
export function sameLevel(before: Source, after: Source) {
  return !!before.projectId && before.projectId === after.projectId &&
    before.parentThreadId === after.parentThreadId && before.id !== after.id &&
    before.createdAt < after.createdAt && before.providerId !== after.providerId &&
    [before, after].every(t => t.providerId && !t.lifecycleOwnerThreadId && !t.sourceThreadId &&
      !t.originKind && !t.originPluginId && t.parentThreadId !== t.id);
}

function visiblePair(before: Thread, after: Thread) {
  return sameLevel(before, after) && !before.isArchived && !after.isArchived &&
    !before.isHidden && !after.isHidden && !!before.environment?.id &&
    before.environment.id === after.environment?.id;
}

const view = Symbol("provider-session");
type SessionView = {
  native: Thread;
  currentId: string;
  pinId: string;
  ids: readonly string[];
};
type Projected = Thread & { [view]?: SessionView };
export const sessionOf = (thread: Projected) => thread[view];
export const nativeThread = (thread: Projected) => thread[view]?.native ?? thread;
export const sessionIds = (thread: Projected) => thread[view]?.ids ?? [thread.id];
export const pinOwner = (thread: Projected) => thread[view]?.pinId ?? thread.id;
export const earlier = (thread: Projected) => (thread[view]?.currentId ?? thread.id) !== thread.id;

export function validateLinks(threads: readonly Thread[], links: readonly Switch[]) {
  if (!links.length) return [];
  const byId = new Map(threads.map(t => [t.id, t]));
  return links.filter(link => {
    const from = byId.get(link.from), to = byId.get(link.to);
    return !!from && !!to && visiblePair(from, to);
  });
}

/** Keep all native identities. Prior sessions are direct links under the newest,
 * while their own children stay with their actual parents. A second handoff
 * from a past session is a branch, never merge it into an unrelated chain. */
export function projectSessions(threads: readonly Thread[], links: readonly Switch[]): readonly Thread[] {
  if (!links.length) return threads;
  const byId = new Map(threads.map(t => [t.id, t]));
  const prev = new Map<string, string>();
  const outgoing = new Set<string>();
  for (const {from,to,separate} of validateLinks(threads, links)) {
    if (separate || outgoing.has(from) || prev.has(to)) continue;
    prev.set(to, from);
    outgoing.add(from);
  }
  if (!prev.size) return threads;
  const changes = new Map<string, Projected>();
  for (const to of prev.keys()) {
    if (outgoing.has(to)) continue;
    const latest = byId.get(to)!;
    const line: Thread[] = [latest];
    for (let id = prev.get(to); id; id = prev.get(id)) line.push(byId.get(id)!);
    const ids = line.map(t => t.id);
    const slot = line.find(t => t.isPinned) ?? latest;
    for (const native of line) {
      const placement = native.id === latest.id ?
        { isPinned: slot.isPinned, pinSortKey: slot.pinSortKey, pinnedAt: slot.pinnedAt,
          sectionId: latest.sectionId ?? slot.sectionId } :
        { parentThreadId: latest.id };
      changes.set(native.id, { ...native, ...placement, [view]: { native, ids, currentId: to, pinId: slot.id } });
    }
  }
  return threads.map(t => changes.get(t.id) ?? t);
}
