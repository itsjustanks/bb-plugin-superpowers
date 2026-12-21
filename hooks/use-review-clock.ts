import { useEffect, type RefObject } from "react";
import { estimatedRate, loopTime, type loopWindow } from "@/lib/review-timeline";

// Check the loop boundary between the browser's sparse timeupdate events.
// No React state updates are needed for individual video frames.
export function useReviewClock(player: RefObject<HTMLVideoElement | null>, playing: boolean,
  range: ReturnType<typeof loopWindow>, measure: (rate: number) => void) {
  const start = range?.start, end = range?.end;
  useEffect(() => {
    const video = player.current;
    if (!video || !playing || !range) return;
    let id = 0;
    const update = () => {
      if (video.paused) return;
      if (!video.seeking) {
        const ms = video.currentTime * 1000;
        if (ms >= range.end) video.currentTime = loopTime(ms, range) / 1000;
      }
      id = requestAnimationFrame(update);
    };
    id = requestAnimationFrame(update);
    return () => cancelAnimationFrame(id);
  }, [player, playing, start, end]);

  useEffect(() => {
    const video = player.current;
    if (!video?.requestVideoFrameCallback || !playing) return;
    let first: VideoFrameCallbackMetadata | undefined, id: number, remaining = 32;
    const reset = () => { first = undefined; };
    const sample: VideoFrameRequestCallback = (_, frame) => {
      if (video.seeking) reset();
      else {
        first ??= frame;
        const rate = estimatedRate(first, frame);
        if (rate) { measure(rate); return; }
      }
      if (--remaining) id = video.requestVideoFrameCallback(sample);
    };
    video.addEventListener("seeking", reset);
    id = video.requestVideoFrameCallback(sample);
    return () => {
      video.removeEventListener("seeking", reset);
      video.cancelVideoFrameCallback(id);
    };
  }, [playing, player, measure]);
}
