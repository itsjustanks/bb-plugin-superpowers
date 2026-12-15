import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { earlier, sessionIds } from "./provider-sessions";
import type { Chat } from "./model";

// A workspace can own unrelated workers. Never guess the main conversation
// from a rename, an unread flag, or the most recent background job.
export function mainCandidates(row: Chat) {
  const root = row.thread;
  if (root.isHidden || root.isArchived) return [];
  return row.children.filter((t) =>
    !earlier(t) && !t.isHidden && !t.isArchived && t.parentThreadId === root.id &&
    t.projectId === root.projectId && t.id !== root.id
  );
}

export function resolveMain(row: Chat, id: unknown): PluginSidebarThread | undefined {
  return typeof id === "string" ? mainCandidates(row).find(t => sessionIds(t).includes(id)) : undefined;
}

/** Changing the view order never writes bb's global pin keys. */
export function alphabetizePins(rows: Chat[], locale: string): Chat[] {
  const byName = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const pinned = rows.filter(row => row.thread.isPinned);
  pinned.sort((a, b) => byName.compare(a.thread.displayTitle, b.thread.displayTitle));
  return [...pinned, ...rows.filter(row => !row.thread.isPinned)];
}

/** Keep a main chat's descendants with it, even when children span several levels. */
export function withMainChats(rows: Chat[], picks: ReadonlyMap<string, string>): Chat[] {
  if (!picks.size) return rows;
  return rows.map(row => {
    const mainChat = resolveMain(row, picks.get(row.thread.id));
    if (!mainChat) return row;
    return { ...row, mainChat };
  });
}

/** Keep reads bounded even for large personal and work accounts. */
export async function loadMainChats(
  roots: readonly string[],
  read: (threadIds: string[]) => Promise<{threads: {threadId: string; metadata: Record<string, unknown>}[]}>,
  signal: AbortSignal,
  protectedIds?: Set<string>,
) {
  const result = new Map<string, string>();
  for (let n = 0; n < roots.length; n += 200) {
    if (signal.aborted) return result;
    const batch = roots.slice(n, n + 200);
    const { threads } = await read(batch);
    const requested = new Set(batch);
    for (const { threadId, metadata } of threads) {
      if (!requested.has(threadId)) continue;
      if (metadata.protectedConversation === true) protectedIds?.add(threadId);
      if (typeof metadata.mainChatId === "string") {
        result.set(threadId, metadata.mainChatId);
      }
    }
  }
  return result;
}
