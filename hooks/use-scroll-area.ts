import { useLayoutEffect, useState } from "react";

// BB owns this viewport. This can be a drawer, a desktop sidebar or a pane.
// Never walk the shell DOM or scroll the document to move between threads.
export function useScrollArea(scroller: HTMLElement, trackHeight: boolean, compact: boolean, inset: number) {
  const [viewportHeight, setViewportHeight] = useState(0);
  const [farFromTop, setFarFromTop] = useState(false);
  useLayoutEffect(() => {
    if (!scroller) return;
    const update = () => {
      setFarFromTop(scroller.scrollTop > scroller.clientHeight * 0.8);
    };
    const measure = () => {
      if (trackHeight) setViewportHeight(scroller.clientHeight);
      update();
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(scroller);
    scroller.addEventListener("scroll", update, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [scroller, trackHeight]);

  useLayoutEffect(() => {
    if (!scroller) return;
    const style = scroller.style;
    const oldPadding = style.scrollPaddingTop;
    const padding = (inset + 3) + "px";
    const oldChain = style.overscrollBehaviorY;
    style.scrollPaddingTop = padding;
    if (compact && oldChain !== "none") style.overscrollBehaviorY = "contain";
    return () => {
      if (style.scrollPaddingTop === padding) style.scrollPaddingTop = oldPadding;
      if (compact && style.overscrollBehaviorY === "contain") style.overscrollBehaviorY = oldChain;
    };
  }, [scroller, compact, inset]);

  const scrollToTop = () => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    scroller?.scrollTo?.({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };
  return { viewportHeight, farFromTop, scrollToTop };
}
