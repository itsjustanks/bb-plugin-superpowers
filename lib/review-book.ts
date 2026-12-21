import { z } from "zod";
import type { DraftOwner } from "./composer-action";
import { emptyNotes, matchesOwner, maxNotes, sourceKey, type MediaKind, type Notes, type ReviewTarget } from "./media-review";
import { maxPoints, maxStrokes } from "./review-ink";
import { localPreviewUrl } from "./media-preview";
import { studioSchema } from "./review-studio";

// The browser keeps review data only. A preview URL is a temporary
// capability. Only BB's live viewer can supply one, never a saved record.
export type Asset = { group: string; id: string; label: string; kind: MediaKind };
const prefix = "superpowers:review:1:";
function asset(owner: DraftOwner, kind: MediaKind, address: unknown[], label: string): Asset {
  const group = prefix + JSON.stringify([owner.threadId, owner.projectId, owner.environmentId, kind]) + ":";
  return { group, id: group + JSON.stringify(address), label, kind };
}

export function fileAsset(owner: DraftOwner | undefined, target: ReviewTarget) {
  if (!owner || !matchesOwner(target, owner)) return;
  return asset(owner, target.kind, ["file", sourceKey(target.source) ?? "native", target.path], target.path);
}

export function imageAsset(owner: DraftOwner, seq: number, index: number) {
  return asset(owner, "image", ["image", seq, index], "Message #" + seq + " · Image " + (index + 1));
}

const coordinate = z.number().min(0).max(1);
const point = z.object({ x: coordinate, y: coordinate });
const note = z.object({
  id: z.number().int().nonnegative(),
  at: z.number().int().nonnegative().nullable(),
  text: z.string().max(2000),
  mark: point.extend({ width: coordinate, height: coordinate }).refine(m =>
    m.x + m.width <= 1.00001 && m.y + m.height <= 1.00001).optional(),
  strokes: z.array(z.array(point).min(1).max(maxPoints)).max(maxStrokes).optional(),
});
const notes = z.object({
  saved: z.array(note).max(maxNotes), draft: note, next: z.number().int().positive(),
  fixed: z.array(z.number().int().positive()).max(maxNotes).optional(),
  studio: studioSchema.optional(),
}).refine(n => {
  const ids = new Set(n.saved.map(v => v.id));
  return ids.size === n.saved.length && n.saved.every(v => v.id > 0 && v.id < n.next) &&
    (!n.fixed || n.fixed.length === new Set(n.fixed).size && n.fixed.every(id => ids.has(id))) &&
    (!n.draft.id || ids.has(n.draft.id));
});

const token = z.string().min(1).max(80);
const alignment = z.object({
  original: token,
  offset: z.number().int(),
  fixed: z.array(z.number().int().positive()).max(maxNotes),
  adjustments: z.array(z.object({ id: z.number().int().positive(), at: z.number().int().nonnegative() })).max(maxNotes),
});
export type Alignment = z.infer<typeof alignment>;
export const initialAlignment = (original: string): Alignment => ({ original, offset: 0, fixed: [], adjustments: [] });

const record = z.object({
  label: z.string().min(1).max(4096), notes, updatedAt: z.number().int().nonnegative(),
  version: token, revision: token, pairs: z.array(alignment).max(12),
});
export type ReviewRecord = Omit<z.infer<typeof record>, "notes"> & { notes: Notes };
export type Original = { asset: Asset; record: ReviewRecord; url?: string };

function nonce() {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}
const maxChars = 700_000;
const previews = new Map<string, string>();
const temporary = new Map<string, { data: ReviewRecord; base: string | null }>();

function retain<T>(collection: Map<string, T>, key: string, value: T) {
  collection.delete(key);
  collection.set(key, value);
  if (collection.size > 12) collection.delete(collection.keys().next().value!);
}
export function registerPreview(item: Asset, url: string) {
  const preview = localPreviewUrl(url);
  if (preview) retain(previews, item.id, preview);
}

export function decodeReview(raw: string | null, kind: MediaKind): ReviewRecord | undefined {
  if (!raw || raw.length > maxChars) return;
  try {
    const value = record.parse(JSON.parse(raw));
    if (value.notes.saved.some(n => (n.at === null) !== (kind === "image"))) return;
    if (kind === "image" && (value.notes.draft.at !== null || value.notes.studio?.keys.length)) return;
    return value;
  } catch { return; }
}

function read(item: Asset) {
  const transient = temporary.get(item.id);
  if (transient) return transient.data;
  try { return decodeReview(localStorage.getItem(item.id), item.kind); }
  catch { return; }
}

export function originalsFor(item: Asset): Original[] {
  const keys = new Set(temporary.keys());
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (name?.startsWith(item.group)) keys.add(name);
    }
  } catch { /* In-memory reviews can still be compared. */ }
  const list: Original[] = [];
  for (const id of keys) {
    if (!id.startsWith(item.group) || id === item.id) continue;
    const value = read({ ...item, id });
    if (value?.notes.saved.length) list.push({
      asset: { ...item, id, label: value.label }, record: value, url: previews.get(id),
    });
  }
  return list.sort((a,b) => b.record.updatedAt - a.record.updatedAt);
}

export function unchanged(original: Original) {
  return read(original.asset)?.revision === original.record.revision;
}

// The original's committed comments and the revision's decisions can each
// change in a second tab. The latter includes timing and fixed/reopen edits.
export function currentVersion(item: Asset, before: ReviewRecord) {
  return read(item)?.version === (before.updatedAt ? before.version : undefined);
}

export type StorageState = "saved" | "temporary" | "conflict";
export function loadReview(item: Asset) {
  const current = read(item);
  const data: ReviewRecord = current ?? { notes: emptyNotes(), pairs: [], label: item.label,
    version: nonce(), revision: nonce(), updatedAt: 0 };
  return { data, status: (temporary.has(item.id) ? "temporary" : "saved") as StorageState };
}

// Check the original version before each write. An older open pane never
// knowingly overwrites newer notes. Browser storage has no atomic compare/set.
export function persistReview(item: Asset, before: ReviewRecord, next: ReviewRecord | null): StorageState {
  const transient = temporary.get(item.id);
  if (transient && transient.data.version !== before.version) return "conflict";
  const base = transient ? transient.base : before.updatedAt ? before.version : null;
  try {
    const raw = localStorage.getItem(item.id);
    if ((raw === null ? null : decodeReview(raw, item.kind)?.version) !== base) return "conflict";
    if (next) {
      const encoded = JSON.stringify(next);
      if (encoded.length > maxChars) throw Error("Review too large");
      localStorage.setItem(item.id, encoded);
    } else localStorage.removeItem(item.id);
    temporary.delete(item.id);
    return "saved";
  } catch {
    if (next) retain(temporary, item.id, { data: next, base });
    return "temporary";
  }
}

export function revise(before: ReviewRecord, change: Notes | Alignment): ReviewRecord {
  const edit = "saved" in change;
  return {
    label: before.label, updatedAt: Date.now(), version: nonce(),
    revision: edit && before.notes.saved !== change.saved ? nonce() : before.revision,
    notes: edit ? change : before.notes,
    pairs: edit ? before.pairs : [change, ...before.pairs.filter(v => v.original !== change.original)].slice(0, 12),
  };
}

export function mappedTime(note: Notes["saved"][number], pair: Alignment) {
  return note.at === null ? null : pair.adjustments.find(a => a.id === note.id)?.at ?? (note.at + pair.offset);
}

export function editsForCut(original: Notes, pair: Alignment, duration: number | undefined) {
  const open = original.saved.filter(n => !pair.fixed.includes(n.id));
  const mapped = open.map(n => ({ ...n, at: mappedTime(n, pair) }));
  const outside = mapped.filter(n => n.at !== null &&
    (duration === undefined || n.at < 0 || n.at > duration)).map(n => n.id);
  return { open, outside, ready: outside.length ? [] : mapped };
}
