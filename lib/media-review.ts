import type {
  ComposerAttachment, ExperimentalPanelTabs, PluginComposerApi, PluginFileOpenerSource,
} from "@get-bb/plugin-sdk/app";
import { ownsDraft, type DraftOwner } from "./composer-action";
import { retainedPreviewMatches, type RetainedPreview } from "./media-preview";
import { hasInk, inkBounds, type Stroke } from "./review-ink";
import type { Studio } from "./review-studio";

const video = ["mp4", "webm", "mov", "m4v", "ogv"];
const image = ["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp"];
export const reviewExtensions = [...video, ...image];
export type MediaKind = "image" | "video";
export type ReviewTarget = {
  tab: string;
  path: string;
  kind: MediaKind;
  opener: "native" | "file-manager" | "superpowers";
  source?: PluginFileOpenerSource;
};
export type Point = { x: number; y: number };
export type Mark = Point & { width: number; height: number };
export type Note = { id: number; text: string; at: number | null; mark?: Mark; strokes?: readonly Stroke[] };
export type Notes = { saved: Note[]; draft: Note; next: number; studio?: Studio; fixed?: number[] };
export const maxNotes = 40;
export const emptyNotes = (): Notes => ({ saved: [], draft: { id: 0, text: "", at: null }, next: 1 });

export function mediaKind(path: string): MediaKind | undefined {
  if (!path || path.length > 4096 || /[\u0000-\u001f\u007f]/.test(path) ||
      /^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return;
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "";
  if (video.includes(ext)) return "video";
  if (image.includes(ext)) return "image";
}

function validSource(source: unknown): source is PluginFileOpenerSource {
  if (!source || typeof source !== "object") return false;
  const s = source as Record<string, unknown>;
  return (s.kind === "host" || s.kind === "thread-storage" || s.kind === "workspace") &&
    [s.threadId, s.environmentId, s.projectId].every(id => id === null || typeof id === "string") &&
    (s.experimental_hostId === undefined || typeof s.experimental_hostId === "string");
}

export function selectedMedia(state: ExperimentalPanelTabs, held?: RetainedPreview): ReviewTarget | undefined {
  if (!state.open && (!held || !retainedPreviewMatches(held))) return;
  const tab = state.tabs.find(t => t.key === state.selectedKey);
  if (!tab) return;
  const detail = tab.detail;
  if (detail.kind === "file") {
    const kind = mediaKind(detail.path);
    if (kind) return { tab: tab.key, path: detail.path, kind, opener: "native" };
    return;
  }
  if (detail.kind !== "plugin" || detail.tab.context.kind !== "thread") return;
  const { pluginId, params } = detail;
  if (!(pluginId === "file-manager" && detail.tab.id === "file-opener:preview") &&
      !(pluginId === "superpowers" && detail.tab.id === "file-opener:media-review")) return;
  if (!params || typeof params !== "object" || Array.isArray(params)) return;
  const { path, source } = params;
  if (typeof path !== "string" || !validSource(source)) return;
  const kind = mediaKind(path);
  if (kind) return { tab: tab.key, path, source, kind, opener: pluginId as ReviewTarget["opener"] };
}

export function sourceKey(source?: PluginFileOpenerSource) {
  return source && [source.kind, source.threadId, source.projectId, source.environmentId, source.experimental_hostId];
}

export function mediaKey(target: ReviewTarget, owner?: DraftOwner) {
  return JSON.stringify([owner?.threadId, owner?.key, owner?.projectId, owner?.environmentId,
    target.tab, target.opener, target.path, sourceKey(target.source)]);
}

export function matchesOwner(target: ReviewTarget, owner: DraftOwner) {
  const s = target.source;
  return !s || ((s.threadId === null || s.threadId === owner.threadId) &&
    (s.projectId === null || s.projectId === owner.projectId) &&
    (s.environmentId === null || s.environmentId === owner.environmentId) &&
    (s.kind !== "thread-storage" || s.threadId === owner.threadId));
}

export function timecode(ms: number) {
  const t = Math.max(0, Number.isFinite(ms) ? Math.round(ms) : 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(t / 3600000);
  return (h ? pad(h) + ":" : "") + pad(Math.floor(t / 60000) % 60) + ":" +
    pad(Math.floor(t / 1000) % 60) + "." + String(t % 1000).padStart(3, "0");
}

// Resolve a typed position exactly once, without seeking through intermediate
// values as someone types. Accept seconds, mm:ss and hh:mm:ss.
export function parseTimecode(input: string, duration: number): number | undefined {
  const value = input.trim();
  if (!Number.isFinite(duration) || duration < 0 ||
      !/^\d{1,8}(?::[0-5]\d){0,2}(?:[.,]\d{1,3})?$/.test(value)) return;
  const [clock, ms = ""] = value.split(/[.,]/);
  const seconds = clock!.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  const time = seconds * 1000 + Number(ms.padEnd(3, "0"));
  return time <= duration ? time : undefined;
}

export function fitFrame(width: number, height: number, ratio: number) {
  if (width <= 0 || height <= 0 || !Number.isFinite(ratio) || ratio <= 0) return;
  const w = Math.min(width, height * ratio);
  return { width: w, height: w / ratio };
}

export function relativePoint(x: number, y: number, rect: Pick<DOMRect, "left" | "top" | "width" | "height">) {
  const unit = (n: number) => Math.max(0, Math.min(1, n));
  return { x: unit((x - rect.left) / rect.width), y: unit((y - rect.top) / rect.height) };
}

export function markBetween(start: Point, end: Point, rect: Pick<DOMRect, "width" | "height">): Mark {
  const width = Math.abs(end.x - start.x), height = Math.abs(end.y - start.y);
  if (width * rect.width < 6 || height * rect.height < 6) return { ...start, width: 0, height: 0 };
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width, height };
}

export function describeMark(mark: Mark) {
  const pct = (n: number) => Math.round(n * 1000) / 10 + "%";
  const start = pct(mark.x) + ", " + pct(mark.y);
  return mark.width || mark.height ? "Box (" + start + ") to (" + pct(mark.x + mark.width) + ", " +
    pct(mark.y + mark.height) + ")" : "Point (" + start + ")";
}

export function saveNote(notes: Notes): Notes {
  const { saved, draft, next } = notes;
  const text = draft.text.trim();
  if ((!text && !hasInk(draft)) || (!draft.id && saved.length >= maxNotes)) return notes;
  const value = { ...draft, id: draft.id || next, text };
  return {
    ...notes,
    ...(notes.fixed?.includes(value.id) ? { fixed: notes.fixed.filter(id => id !== value.id) } : {}),
    saved: draft.id ? saved.map(note => note.id === draft.id ? value : note) : [...saved, value],
    draft: emptyNotes().draft,
    next: draft.id ? next : next + 1,
  };
}

// Fixed is a decision on this cut. Keep all source notes available to
// Compare, which tracks a separate set of decisions for each revision.
export function openComments(notes: Notes) {
  return notes.fixed?.length ? notes.saved.filter(n => !notes.fixed!.includes(n.id)) : notes.saved;
}

export function formatNotes(notes: Note[]) {
  const origin = notes.some(note => note.mark || hasInk(note))
    ? " Positions are (x, y) from the top left of the original frame." : "";
  return "Requested edits." + origin + "\n" + notes.map((note, i) => {
    const at = note.at === null ? "" : "[" + timecode(note.at) + "] ";
    const bounds = inkBounds(note.strokes);
    const parts = [note.mark && describeMark(note.mark), bounds && "Red pen · " + describeMark(bounds),
      note.text.trim().replace(/\n/g, "\n   ")];
    return (i + 1) + ". " + at + parts.filter(Boolean).join(" — ");
  }).join("\n");
}

export function plainReview(target: Pick<ReviewTarget, "path">, notes: Note[]) {
  return "Media review — " + JSON.stringify(target.path) + "\n" + formatNotes(notes);
}

// An unbound viewer has no reliable chat identity. Keep its recent notes in
// memory only. Chat-bound media uses the device-local review book.
const drafts = new Map<string, Notes>();
export function currentNotes(key: string) {
  return drafts.get(key) ?? emptyNotes();
}
export function remember(key: string, notes: Notes) {
  drafts.delete(key);
  if (!notes.saved.length && !notes.studio && !notes.draft.text && !notes.draft.mark && !hasInk(notes.draft)) return;
  drafts.set(key, notes);
  if (drafts.size > 12) drafts.delete(drafts.keys().next().value!);
}

type FileReference = { source: "workspace" | "thread-storage"; path: string };

// The SDK cannot add an upload with insert(). Append the reference, feedback
// and image in one replacement. All old ranges are unchanged UTF-16 offsets.
export function appendMarkedReview(composer: PluginComposerApi, owner: DraftOwner, feedback: string,
  attachment: ComposerAttachment, file?: FileReference) {
  if (!ownsDraft(composer, owner) || composer.isSubmitting || attachment.type !== "localImage" ||
      attachment.hostId || (attachment.sourceProjectId && attachment.sourceProjectId !== owner.projectId)) return false;
  composer.replace(current => {
    const gap = !current.text || current.text.endsWith("\n\n") ? "" : current.text.endsWith("\n") ? "\n" : "\n\n";
    let text = current.text + gap;
    const mentions = [...current.mentions];
    if (file) {
      text += "Media review — ";
      const from = text.length;
      text += (file.source === "thread-storage" ? "@thread-storage:" : "@") + file.path;
      mentions.push({ ...file, kind: "path", entryKind: "file", label: file.path, from, to: text.length });
      text += "\n";
    }
    return { text: text + feedback, mentions, attachments: [...current.attachments, attachment] };
  });
  return true;
}

export function addReview(composer: PluginComposerApi, owner: DraftOwner,
  target: ReviewTarget, tabs: ExperimentalPanelTabs, notes: Note[], attachment?: ComposerAttachment, held?: RetainedPreview) {
  const current = selectedMedia(tabs, held);
  if (!current || !notes.length || mediaKey(current) !== mediaKey(target) ||
      !matchesOwner(target, owner) || !ownsDraft(composer, owner) || composer.isSubmitting) return false;
  const gap = !composer.text || composer.text.endsWith("\n\n") ? "" : composer.text.endsWith("\n") ? "\n" : "\n\n";
  const { path, source } = target;
  // Use BB's real path mention only when its relative file context is known.
  // Never send a media URL (it can carry the preview's authorization).
  if (source && source.kind !== "host" && !source.experimental_hostId &&
      (source.kind === "thread-storage" || (source.environmentId && source.environmentId === owner.environmentId)) &&
      !path.startsWith("/") && !path.includes("\\") && !path.split("/").some(p => !p || p === ".." || p === ".")) {
    if (attachment) return appendMarkedReview(composer, owner, formatNotes(notes), attachment, { source: source.kind, path });
    composer.insert([gap + "Media review — ", {
      kind: "path", source: source.kind, path, label: path, entryKind: "file", from: 0, to: 0,
    }, "\n" + formatNotes(notes)], { at: "end" });
  } else {
    if (attachment) return appendMarkedReview(composer, owner, plainReview(target, notes), attachment);
    composer.insert(gap + plainReview(target, notes), { at: "end" });
  }
  return true;
}
