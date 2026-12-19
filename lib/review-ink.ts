import type { Mark, Note, Point } from "./media-review";

// Coordinates live in the source frame, including when a phone rotates or
// the comments tray resizes the preview. Never retain browser pointer events.
export type Stroke = readonly Point[];
export const maxStrokes = 24;
export const maxPoints = 384;
export const inkColor = "#ff343b";

export function extendStroke(stroke: Point[], point: Point, bounds: Pick<DOMRect, "width" | "height">) {
  const last = stroke.at(-1);
  if (last && Math.hypot((point.x - last.x) * bounds.width, (point.y - last.y) * bounds.height) < 1) return;
  if (stroke.length >= maxPoints) {
    // Thin long lines instead of cutting off the pen mid-gesture.
    for (let i = 1; i < maxPoints / 2; i++) stroke[i] = stroke[i * 2]!;
    stroke.length = maxPoints / 2;
  }
  stroke.push(point);
}

// Use the same rounded path for the SVG preview and the optional JPEG.
export function strokePath(stroke: Stroke, width = 1000, height = 1000) {
  const first = stroke[0];
  if (!first) return "";
  const xy = (x: number, y: number) => Math.round(x * width * 10) / 10 + " " + Math.round(y * height * 10) / 10;
  let d = "M" + xy(first.x, first.y);
  for (let i = 1; i < stroke.length - 1; i++) {
    const p = stroke[i]!, next = stroke[i + 1]!;
    d += "Q" + xy(p.x, p.y) + " " + xy((p.x + next.x) / 2, (p.y + next.y) / 2);
  }
  const last = stroke.at(-1)!;
  // A single tap is a round dot, even in engines that skip zero-length paths.
  return d + (stroke.length === 1 ? "l0.01 0" : "L" + xy(last.x, last.y));
}

export function inkBounds(strokes?: readonly Stroke[]): Mark | undefined {
  let left = 1, top = 1, right = -1, bottom = -1;
  for (const stroke of strokes ?? []) {
    for (const { x, y } of stroke) {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) return;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function hasInk(note: Note) {
  return !!note.strokes?.length;
}
