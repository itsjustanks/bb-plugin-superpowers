import { previewUrl, type PreviewElement } from "./media-preview";
import { drawInk } from "./marked-frames";
import { layerVisibility, notesAt, type Studio } from "./review-studio";
import type { Notes } from "./media-review";
import { paintPin, paintStudio } from "./studio-canvas";

export function pngSize(width: number, height: number, edge: number) {
  if (!Number.isFinite(width + height + edge) || Math.min(width, height, edge) <= 0) return;
  const scale = Math.min(1, Math.min(edge, 4096) / Math.max(width, height));
  return { w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)) };
}

export function pngFilename(filename: string, mode: Studio["output"]["mode"], time?: number) {
  const base = filename.split(/[\\/]/).at(-1)?.split(/[?#]/)[0]?.replace(/\.[^.]+$/, "")
    .replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 72) || "review";
  return base + (time === undefined ? "" : "-" + time + "ms") + "-" + mode + ".png";
}

export function samePreview(element: PreviewElement, url: string) {
  return element.isConnected && previewUrl(element) === url && (!element.currentSrc || element.currentSrc === url);
}

export async function renderPng(element: PreviewElement, url: string, studio: Studio, notes: Notes) {
  const video = element instanceof HTMLVideoElement;
  if (!samePreview(element, url)) throw Error("Source changed");
  if (video) {
    element.pause();
    if (element.readyState < 2 || element.seeking) throw Error("Frame loading");
  } else if (!element.complete) throw Error("Image loading");
  const time = video ? Math.round(element.currentTime * 1000) : undefined;
  const size = video ? pngSize(element.videoWidth, element.videoHeight, studio.output.edge)
    : pngSize(element.naturalWidth, element.naturalHeight, studio.output.edge);
  if (!size) throw Error("No frame");
  const { w, h } = size;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Canvas unavailable");
    ctx.drawImage(element, 0, 0, w, h);
    if (studio.output.mode === "marked") {
      const visible = layerVisibility(studio.layers);
      paintStudio(ctx, studio, time ?? 0, w, h);
      const rows = notesAt(notes.saved, notes.draft, time ?? 0);
      if (visible("ink")) for (const { note } of rows) {
        if (note.strokes?.length) drawInk(ctx, note, w, h);
      }
      if (visible("pins")) for (const { note, label } of rows) {
        if (note.mark) paintPin(ctx, note.mark, label, w, h);
      }
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => b?.type === "image/png" && b.size ? resolve(b) : reject(Error("No PNG")), "image/png"));
    if (!samePreview(element, url)) throw Error("Source changed");
    return { blob, time, w, h };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export function downloadPng(blob: Blob, filename: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  try { link.click(); }
  finally { setTimeout(() => URL.revokeObjectURL(link.href), 30000); }
}
