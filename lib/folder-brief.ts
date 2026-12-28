import { hasFilters, type FolderLayout, type FolderRule } from "./folders";

export const FOLDER_BRIEF_PATH = "/folder-brief";
export const BRIEF_LIMIT = 3;
export type FolderBrief = {
  revision: string | null;
  text: string;
  enabled: boolean;
  projects: string[];
  members: string[];
  canShare: boolean;
};

// A changing status, title, time window, section or provider should never
// silently opt unrelated chats into instructions. A plain project can.
export function wholeProjects(rule: FolderRule) {
  if (!rule.projects.length || rule.excludeRead || rule.excludeProjects.length ||
      hasFilters({ ...rule, projects: [] })) return [];
  return [...new Set(rule.projects)];
}

// Only send the owner's newly filed chats. Realtime updates and historical
// restores are reads, even when they change the visible list of members.
export function additions(previous: FolderLayout | null, next: FolderLayout | null) {
  const added: { folderId: string; threadIds: string[] }[] = [];
  for (const entry of next?.entries ?? []) {
    if (entry.kind !== "custom" || !entry.rule || entry.hidden) continue;
    const old = previous?.entries.find(e => e.id === entry.id)?.rule;
    if (!old) continue;
    const before = new Set(old.chats);
    const threadIds = entry.rule.chats.filter(id => !before.has(id));
    if (threadIds.length) added.push({ folderId: entry.id, threadIds });
  }
  return added;
}
