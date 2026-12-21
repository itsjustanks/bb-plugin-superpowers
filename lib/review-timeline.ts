import { getToolcraftTimelinePlaybackTime } from "./toolcraft/timeline-loop";
import { clampToolcraftTimelineTime, formatToolcraftTimelineKeyframeSeconds } from "./toolcraft/timeline-values";

export const frameRates = [10, 12, 15, 20, 24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60, 120];
export const rateText = (fps: number) => Number(fps.toFixed(3)) + " fps";
export function mediaTime(ms: number, duration: number) {
  return Math.round(clampToolcraftTimelineTime(ms / 1000, duration / 1000) * 1000);
}

export function loopWindow(anchor: number | undefined, duration: number) {
  if (anchor === undefined || !Number.isFinite(anchor) || !(duration > 0) || !Number.isFinite(duration)) return;
  const point = mediaTime(anchor, duration);
  const start = Math.max(0, point - 1500), end = Math.min(duration, point + 1500);
  const short = (t: number) => formatToolcraftTimelineKeyframeSeconds(t / 1000);
  return { start, end, label: short(start) + "–" + short(end) + " s" };
}

export function loopTime(ms: number, range: NonNullable<ReturnType<typeof loopWindow>>) {
  // Preserve the fractional overrun of the browser clock across the wrap.
  return range.start + getToolcraftTimelinePlaybackTime({
    currentTimeSeconds: (ms - range.start) / 1000,
    durationSeconds: (range.end - range.start) / 1000,
    isLooping: true,
  }) * 1000;
}

export function stepFrame(at: number, direction: -1 | 1, fps: number, duration: number) {
  if (!(fps > 0) || !(duration > 0) || !Number.isFinite(fps + at + duration)) return 0;
  // Durations are in rounded milliseconds. At EOF the final displayed frame
  // is already the last frame. Recompute from its index to avoid NTSC drift.
  const last = Math.max(0, Math.ceil((duration - .5) * fps / 1000) - 1);
  const current = Math.min(last, Math.floor(at * fps / 1000 + 1e-7));
  const index = Math.max(0, Math.min(last, current + direction));
  return index === 0 ? 0 : Math.ceil(index * 1000 / fps - 1e-7);
}

type Sample = Pick<VideoFrameCallbackMetadata, "presentedFrames" | "mediaTime">;
export function estimatedRate(first: Sample, last: Sample) {
  const frames = last.presentedFrames - first.presentedFrames, elapsed = last.mediaTime - first.mediaTime;
  if (frames < 3 || !(elapsed > 0)) return;
  const rate = frames / elapsed;
  const nearest = frameRates.reduce((a, b) => Math.abs(b - rate) < Math.abs(a - rate) ? b : a);
  if (Math.abs(rate - nearest) < .003 * nearest) return nearest;
}
