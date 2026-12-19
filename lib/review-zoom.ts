import type { Point } from "./media-review";

export type FrameSize = { width: number; height: number; viewportWidth: number; viewportHeight: number };
export const fitView = { scale: 1, x: .5, y: .5 };

// The view centre is a point in the original media. Clamp each edge, and
// keep a letterboxed dimension centred even when the other one can pan.
export function zoomFrame(size: FrameSize, view: typeof fitView) {
  const { viewportWidth, viewportHeight } = size;
  const width = size.width * view.scale, height = size.height * view.scale;
  const offset = (space: number, length: number, centre: number) => length <= space
    ? (space - length) / 2 : Math.max(space - length, Math.min(0, space / 2 - length * centre));
  return { width, height, left: offset(viewportWidth, width, view.x), top: offset(viewportHeight, height, view.y) };
}

export function fingers([a, b]: Point[]) {
  if (!a) return;
  if (!b) return { ...a, distance: 1 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
}

type Grip = NonNullable<ReturnType<typeof fingers>>;
export function followFingers(size: FrameSize, view: typeof fitView, start: Grip, end: Grip) {
  const frame = zoomFrame(size, view);
  const scale = Math.max(1, Math.min(4, view.scale * end.distance / start.distance));
  if (scale === 1) return fitView;
  const centre = (point: number, length: number, space: number, position: number) => {
    if (length <= space) return .5;
    const min = space / 2 / length;
    return Math.max(min, Math.min(1 - min, point + (space / 2 - position) / length));
  };
  return {
    scale,
    x: centre((start.x - frame.left) / frame.width, size.width * scale, size.viewportWidth, end.x),
    y: centre((start.y - frame.top) / frame.height, size.height * scale, size.viewportHeight, end.y),
  };
}
