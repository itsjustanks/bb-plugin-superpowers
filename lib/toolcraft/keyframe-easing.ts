// Adapted from Pixel Point’s Toolcraft keyframe-evaluation.ts (MIT).
// Keep just the unit interval and the Bezier solver for caption motion.
function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.min(1, value));
}

function getBezierPoint(
  time: number,
  firstControlPoint: number,
  secondControlPoint: number,
): number {
  const inverseTime = 1 - time;

  return (
    3 * inverseTime * inverseTime * time * firstControlPoint +
    3 * inverseTime * time * time * secondControlPoint +
    time * time * time
  );
}

function getBezierYForX(
  progress: number,
  [x1, y1, x2, y2]: readonly [number, number, number, number],
): number {
  let min = 0;
  let max = 1;
  let time = progress;

  for (let index = 0; index < 30; index += 1) {
    time = (min + max) / 2;

    if (getBezierPoint(time, x1, x2) < progress) {
      min = time;
    } else {
      max = time;
    }
  }

  return clampUnit(getBezierPoint(time, y1, y2));
}

export function progressAt(value: number, easing: "linear" | "smooth" | "hold") {
  const progress = clampUnit(value);
  if (progress === 0 || progress === 1 || easing === "linear") return progress;
  return easing === "hold" ? 0 : getBezierYForX(progress, [.42, 0, .58, 1]);
}
