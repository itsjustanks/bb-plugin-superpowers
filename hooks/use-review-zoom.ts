import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { fitFrame, type Point } from "@/lib/media-review";
import { fingers, fitView, followFingers, zoomFrame, type FrameSize } from "@/lib/review-zoom";

export function useReviewZoom(ratio: number, cancelStroke: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<FrameSize>();
  const [view, setView] = useState(fitView);
  const [pan, setPan] = useState(false);
  const points = useRef(new Map<number, Point>());
  const gesture = useRef<{ start: NonNullable<ReturnType<typeof fingers>>; view: typeof fitView } | null>(null);
  const zoomed = view.scale > 1;
  const moving = pan && zoomed;

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const sync = () => {
      const { width, height } = node.getBoundingClientRect();
      const frame = fitFrame(width, height, ratio);
      setSize(frame && { ...frame, viewportWidth: width, viewportHeight: height });
    };
    sync();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(sync);
    observer?.observe(node);
    window.addEventListener("resize", sync);
    return () => { observer?.disconnect(); window.removeEventListener("resize", sync); };
  }, [ratio]);

  function point(e: PointerEvent<HTMLDivElement>) {
    const { left, top } = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - left, y: e.clientY - top };
  }

  // A second finger changes this gesture from marking to navigation. Do not
  // commit the first contact as a dot, or resume drawing with the last finger.
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!size || e.button !== 0) return;
    points.current.set(e.pointerId, point(e));
    if (!moving && points.current.size === 1 && !gesture.current) {
      // A disabled drawing surface (for instance after seeking away) won't
      // capture this contact itself. Still track a release outside the frame.
      if (!(e.target instanceof Element && e.target.closest("button:enabled"))) {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    cancelStroke();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = fingers([...points.current.values()]);
    if (start && points.current.size <= 2) gesture.current = { start, view };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!points.current.has(e.pointerId)) return;
    points.current.set(e.pointerId, point(e));
    if (!size || !gesture.current) return;
    e.stopPropagation();
    const end = fingers([...points.current.values()]);
    if (end && points.current.size <= 2) {
      setView(followFingers(size, gesture.current.view, gesture.current.start, end));
    }
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    if (!points.current.delete(e.pointerId) || !gesture.current) return;
    e.stopPropagation();
    const start = fingers([...points.current.values()]);
    gesture.current = start ? { start, view } : null;
    if (!start && !zoomed) setPan(false);
  }
  function arrows(e: KeyboardEvent) {
    if (!zoomed || !size || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const start = { x: 0, y: 0, distance: 1 };
    const x = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
    const y = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    setView(followFingers(size, view, start, { x: x * size.viewportWidth / 4, y: y * size.viewportHeight / 4, distance: 1 }));
  }

  return {
    frame: size && zoomFrame(size, view),
    canvas: {
      ref, onPointerDownCapture: start, onPointerMoveCapture: move, onPointerUpCapture: end,
      onPointerCancelCapture: end, onLostPointerCaptureCapture: end,
    },
    arrows,
    controls: {
      zoomed, moving, setPan,
      zoom: () => { cancelStroke(); setPan(!zoomed); setView(zoomed ? fitView : { ...fitView, scale: 2 }); },
    },
  };
}
