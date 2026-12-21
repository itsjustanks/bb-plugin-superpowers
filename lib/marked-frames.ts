import { timecode, type Note } from "./media-review";
import { hasInk, inkColor, strokePath } from "./review-ink";
import type { PreviewElement } from "./media-preview";

// Keep one attachment per review, even with several annotated timestamps.
// There is no per-gesture screenshot cache and no second media fetch.
export const maxFrames = 6;
export function markedTimes(notes: Note[]) {
  return [...new Set(notes.filter(hasInk).map(n => n.at))];
}

export function sheetSize(width: number, height: number, frames: number) {
  if (!Number.isFinite(width + height) || width <= 0 || height <= 0 ||
      frames < 1 || frames > maxFrames) throw new Error("Invalid frame dimensions");
  const columns = Math.min(frames, width < height ? 3 : frames <= 2 ? 1 : 2);
  const rows = Math.ceil(frames / columns);
  const scale = Math.min(1, 1440 / Math.max(width, height), 2400 / (columns * width), 2400 / (rows * height));
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const caption = frames > 1 ? 34 : 0;
  return { columns, w, h, caption, width: columns * w, height: rows * (h + caption) };
}

function seek(player: HTMLVideoElement, at: number, signal: AbortSignal) {
  const matches = () => !player.seeking && player.readyState >= 2 && Math.abs(player.currentTime * 1000 - at) <= 1;
  if (matches()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      player.removeEventListener("seeked", done);
      player.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
    }
    function fail() { cleanup(); reject(new Error("Could not read marked frame")); }
    function done() { if (!matches()) return fail(); cleanup(); resolve(); }
    const timer = setTimeout(fail, 5000);
    player.addEventListener("seeked", done);
    player.addEventListener("error", fail);
    signal.addEventListener("abort", fail);
    try { player.currentTime = at / 1000; } catch { fail(); }
  });
}

export function drawInk(context: CanvasRenderingContext2D, note: Note, w: number, h: number) {
  const weight = Math.max(2, Math.min(w, h) / 135);
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of note.strokes ?? []) {
    const path = new Path2D(strokePath(stroke, w, h));
    context.lineWidth = weight * 1.55;
    context.strokeStyle = "#ffffffdb";
    context.stroke(path);
    context.lineWidth = weight;
    context.strokeStyle = inkColor;
    context.stroke(path);
  }
}

export async function renderMarkedFrames(element: PreviewElement, notes: Note[], signal: AbortSignal) {
  const times = markedTimes(notes);
  const player = element instanceof HTMLVideoElement ? element : undefined;
  const size = element instanceof HTMLVideoElement
    ? sheetSize(element.videoWidth, element.videoHeight, times.length)
    : sheetSize(element.naturalWidth, element.naturalHeight, times.length);
  const { columns, w, h, caption } = size;
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No drawing surface");
  const start = player?.currentTime;
  player?.pause();
  try {
    ctx.fillStyle = "#151619";
    ctx.fillRect(0, 0, size.width, size.height);
    for (const [index, time] of times.entries()) {
      signal.throwIfAborted();
      if (player && time !== null) await seek(player, time, signal);
      signal.throwIfAborted();
      const col = index % columns, row = Math.floor(index / columns);
      ctx.save();
      ctx.translate(col * w, row * (h + caption));
      if (caption && time !== null) {
        ctx.fillStyle = "white";
        ctx.font = "17px monospace";
        ctx.fillText(timecode(time), 10, h + 23, Math.max(1, w - 20));
      }
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      ctx.drawImage(element, 0, 0, w, h);
      for (const note of notes) if (note.at === time) drawInk(ctx, note, w, h);
      ctx.restore();
    }
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob?.type === "image/jpeg" && blob.size && blob.size <= 4 * 1024 * 1024) resolve(blob);
        else reject(new Error("Image unavailable"));
      }, "image/jpeg", .88);
    });
  } finally {
    canvas.width = canvas.height = 0;
    if (player && start !== undefined && player.isConnected && player.currentTime !== start) player.currentTime = start;
  }
}
