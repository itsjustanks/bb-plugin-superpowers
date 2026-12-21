import { useLayoutEffect, useRef, type RefObject } from "react";
import { paintStudio } from "@/lib/studio-canvas";
import type { Studio } from "@/lib/review-studio";

export type CaptionBox = RefObject<ReturnType<typeof paintStudio>>;

export function StudioOverlay({ width, height, studio, at, box, editing, playback }: {
  width: number; height: number; studio: Studio; at: number; box: CaptionBox; editing: boolean;
  playback?: HTMLVideoElement | null;
}) {
  const el = useRef<HTMLCanvasElement>(null);
  const scale = Math.min(window.devicePixelRatio || 1, 2048 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const time = !playback && studio.keys.length > 1 ? at : 0;
  useLayoutEffect(() => {
    const ctx = el.current?.getContext("2d");
    if (!ctx) return;
    const draw = (ms: number) => {
      ctx.clearRect(0, 0, w, h);
      box.current = paintStudio(ctx, studio, ms, w, h);
    };
    draw(playback ? Math.round(playback.currentTime * 1000) : time);
    const bounds = box.current;
    if (bounds && editing) {
      const pad = 3 * scale;
      ctx.strokeStyle = "#93f6d9";
      ctx.lineWidth = Math.max(1, scale);
      ctx.strokeRect((bounds.x - bounds.width / 2) * w - pad, (bounds.y - bounds.height / 2) * h - pad,
        bounds.width * w + 2 * pad, bounds.height * h + 2 * pad);
    }
    // Animate just the canvas. Keep the rest of the dialog on native
    // timeupdate and skip paints while waiting for a frame or buffering.
    let id = 0, last = -Infinity, previous = time;
    if (playback) {
      const animate = (clock: number) => {
        if (playback.paused) return;
        const ms = Math.round(playback.currentTime * 1000);
        if (ms !== previous && !playback.seeking && clock - last >= 1000 / 30 - 1) {
          last = clock;
          previous = ms;
          draw(ms);
        }
        id = requestAnimationFrame(animate);
      };
      id = requestAnimationFrame(animate);
    }
    return () => {
      if (playback) cancelAnimationFrame(id);
      box.current = undefined;
    };
  }, [time, studio, box, w, h, editing, scale, playback]);
  return <canvas className="sp-studio-overlay" ref={el} width={w} height={h} aria-hidden />;
}
