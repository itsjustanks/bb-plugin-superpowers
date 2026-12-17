import type { PluginSidebarThread as Thread, useSdk } from "@get-bb/plugin-sdk/app";
import { directChildren } from "./child-archive";
import { reasonFor } from "./chat-activity";
import { returnBrief } from "./device-toggle";
import { readStored, writeStored } from "./storage";

// BB can mark a thread read before its header mounts. Remember that instant
// before navigating. Persist only IDs and times, never the title or reply.
const key = "superpowers/visit-times";
const limit = 100;
const openings = new Map<string, { at: number; lastReadAt: number | null }>();
const valid = (n: unknown, now: number): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= now;
function visits(now: number) {
  return readStored<[string, number][]>(key, raw => {
    if (raw.length > 22000) return;
    const list: unknown = JSON.parse(raw);
    if (Array.isArray(list) && list.length <= limit && list.every(pair => Array.isArray(pair) &&
        pair.length === 2 && typeof pair[0] === "string" && /^[\w-]{1,160}$/.test(pair[0]) && valid(pair[1], now))) return list;
  }, []);
}

export function beforeOpen(row: Thread | undefined, now = Date.now()) {
  if (!row || row.isHidden || row.isArchived || !returnBrief.get()) return;
  openings.set(row.id, { at: now, lastReadAt: row.lastReadAt });
  for (const [id, start] of openings) if (now - start.at > 15000 || openings.size > limit) openings.delete(id);
}

export function previousVisit(row: Thread, now = Date.now()) {
  const saved = visits(now).find(([id]) => id === row.id)?.[1] ?? 0;
  const start = openings.get(row.id);
  const captured = start && start.at <= now && now - start.at < 15000;
  const read = captured ? start.lastReadAt : row.lastReadAt;
  // During a deep link the only BB read marker might be the one just
  // written by this visit. Prefer a known local visit in that case.
  const prior = valid(read, now) && (captured || now - read > 2000) ? read : 0;
  const result = Math.max(saved, prior);
  return result > 0 && result >= row.createdAt ? result : null;
}

export function markVisit(id: string, now = Date.now()) {
  openings.delete(id);
  if (!returnBrief.get() || !/^[\w-]{1,160}$/.test(id)) return;
  const next = visits(now).filter(([stored]) => stored !== id);
  next.unshift([id, now]);
  writeStored(key, JSON.stringify(next.slice(0, limit)));
}

export function family(root: Thread, all: readonly Thread[]) {
  return [root, ...directChildren(root, all).filter(item => item.projectId === root.projectId)];
}

export function changedWhileAway(rows: readonly Thread[], since: number | null, entered: number) {
  if (!since) return false;
  return rows.some(item => [item.latestAttentionAt, item.experimental_statusChangedAt].some(
    at => valid(at, entered) && at > since));
}

export function attention(rows: readonly Thread[]) {
  return rows.flatMap(row => {
    const reason = reasonFor(row);
    return reason === "reply" || reason === "failed" ? [{ row, label: reason === "reply" ? "Needs your reply" : "Check error" }] : [];
  });
}

type ThreadTimelineResult = Awaited<ReturnType<ReturnType<typeof useSdk>["threads"]["timeline"]>>;
type Reply = { seq: number; preview: string; evidence: boolean };
export function recentActivity(page: ThreadTimelineResult, id: string, since: number | null) {
  if (!("rows" in page)) throw Error("A fresh timeline page is required.");
  const turns = new Set<string>();
  const replies: Reply[] = [];
  const cutoff = since ?? 0;
  for (const row of page.rows) {
    if (row.threadId !== id) continue;
    if (row.kind === "turn" && row.status === "completed" && row.completedAt && row.completedAt > cutoff) {
      turns.add(row.turnId);
    }
    if (row.kind !== "conversation" || row.role !== "assistant" || row.createdAt <= cutoff ||
        !Number.isSafeInteger(row.messageSeq) || row.messageSeq <= 0) continue;
    const a = row.attachments;
    // Jump to the real message. Do not parse HTML, render images or load
    // any URLs here, even when the answer links to evidence.
    const text = row.text.slice(0, 2048);
    const evidence = !!(a?.localImages || a?.webImages || a?.localFiles || a?.imageUrls.length ||
      a?.localFilePaths.length || a?.localImagePaths.length || /!?\[[^\]\n]{0,140}\]\([^)]+\)|\b(?:Image|Gallery|Compare)\(/.test(text));
    const preview = text.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\s]+/g, " ").trim();
    if (preview || evidence) replies.push({ seq: row.messageSeq, evidence,
      preview: preview.length > 160 ? preview.slice(0, 159) + "…" : preview });
  }
  return { completed: turns.size, latest: replies.at(-1), evidence: replies.filter(row => row.evidence).reverse().slice(0, 3),
    bounded: !!page.timelinePage.olderCursor };
}
