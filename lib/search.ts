import type { PluginSidebarProject, PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { Chat, Folder } from "./model";
import { laneOf } from "./status";

/** Treat title separators, letter/number boundaries, case and ё/е alike. */
export function normalizeSearch(text: string): string {
  return text.normalize("NFKC").toLocaleLowerCase().replace(/ё/g, "е")
    .replace(/([\p{L}])(\p{N})/gu, "$1 $2")
    .replace(/(\p{N})([\p{L}])/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** One insertion, deletion, replacement or adjacent transposition. */
function oneTypo(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (left[i] === right[j + 1] && left[i + 1] === right[j]) { i += 2; j += 2; }
    else if (left.length > right.length) i++;
    else if (right.length > left.length) j++;
    else { i++; j++; }
  }
  return edits + left.length - i + right.length - j <= 1;
}

/** Exact title, prefix, phrase, words, then one typo in a word of 5+ letters. */
export function titleSearchScore(title: string, query: string): number {
  return normalizedScore(normalizeSearch(title), normalizeSearch(query));
}

function normalizedScore(text: string, needle: string): number {
  if (!needle || !text) return 0;
  if (text === needle) return 4;
  if (text.startsWith(needle)) return 3;
  if (text.includes(needle)) return 2;
  const words = needle.split(" ");
  if (words.every((word) => text.includes(word))) return 1;
  const titleWords = text.split(" ");
  return words.every((word) => text.includes(word) || /^\p{L}{5,}$/u.test(word) &&
    titleWords.some((candidate) => /^\p{L}{5,}$/u.test(candidate) && oneTypo(word, candidate))) ? 0.5 : 0;
}

/** A search result always represents one actual BB thread. Its title, menu,
 * shortcut, split gesture and destination must never alias the folded root. */
export type SearchResult = {
  chat: Chat;
  parent?: string;
  showMessage: boolean;
  assistantMatch?: boolean;
};

function rank(
  thread: PluginSidebarThread,
  project: PluginSidebarProject | null,
  parent: PluginSidebarThread | undefined,
  needle: string,
  words: string[],
): number {
  if (!needle) return 0;
  const title = normalizeSearch(thread.displayTitle);
  const score = normalizedScore(title, needle);
  if (score > 0) return score * 10 + (parent ? 3 : 4);
  // Project/branch-only matches should not repeat a whole folded tree.
  const branch = normalizeSearch(thread.environment?.branchName ?? "");
  const projectName = normalizeSearch(project?.name ?? "");
  if (!parent || thread.environment?.branchName !== parent.environment?.branchName) {
    if (normalizedScore(branch, needle) > 0) return 4;
  }
  if ((!parent || project?.id !== parent.projectId) && normalizedScore(projectName, needle) > 0) return 2;
  // "Current review" must not bring back every earlier "... review" just
  // because the full query is already present on its parent.
  const relatives = [projectName, branch, parent && normalizeSearch(parent.displayTitle)].join(" ");
  if (parent && !words.some(word => title.includes(word) && !relatives.includes(word))) return 0;
  const combined = title + " " + relatives;
  return words.every(word => combined.includes(word)) ? 1 : 0;
}

export function searchChats(
  roots: readonly Chat[],
  projects: readonly PluginSidebarProject[],
  query: string,
  messages: Pick<ReadonlyMap<string, unknown>, "has">,
  folder: Pick<Folder, "matches"> | null,
  assistant?: { id: string; name: string } | ReadonlyMap<string, string>,
) {
  const needle = normalizeSearch(query);
  const words = needle.split(" ");
  const projectsById = new Map(projects.map(p => [p.id, p]));
  const results: Array<SearchResult & { score: number; local: boolean }> = [];
  const seen = new Set<string>();
  for (const root of roots) {
    const family = new Map(root.children.map(child => [child.id, child]));
    const local = folder?.matches(root) ?? false;
    for (const thread of [root.thread, ...root.children]) {
      if (thread.isHidden || thread.isArchived || seen.has(thread.id)) continue;
      seen.add(thread.id);
      const parent = thread === root.thread ? undefined :
        family.get(thread.parentThreadId ?? thread.lifecycleOwnerThreadId ?? "") ?? root.thread;
      const project = projectsById.get(thread.projectId) ?? null;
      const nativeScore = rank(thread, project, parent, needle, words);
      const name = assistant && ("get" in assistant ? assistant.get(thread.id) :
        assistant.id === thread.id ? assistant.name : undefined);
      const alias = name ? normalizedScore(normalizeSearch(name), needle) : 0;
      const score = Math.max(nativeScore, alias ? alias * 10 + 4 : 0);
      if (!score && !messages.has(thread.id)) continue;
      const chat = parent ? {
        thread, project, children: [], busyChildren: 0, lane: laneOf(thread),
        unread: thread.isUnread, unreadIds: thread.isUnread ? [thread.id] : [],
        activityAt: Math.max(thread.updatedAt, thread.latestAttentionAt),
      } : root;
      results.push({ chat, local, score, parent: parent?.displayTitle, showMessage: !score,
        ...(alias && score > nativeScore ? { assistantMatch: true } : {}) });
    }
  }
  // Stable ties keep the user's pin and activity order. Rank once per
  // candidate, never on every comparison while typing or scrolling.
  results.sort((a, b) => b.score - a.score || Number(b.local) - Number(a.local));
  return {
    rows: results.map(result => result.chat),
    byId: new Map<string, SearchResult>(results.map(result => [result.chat.thread.id, result])),
  };
}
