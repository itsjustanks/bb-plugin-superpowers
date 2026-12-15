// Rows render a page at a time: the next page as the end of the list comes
// near, and back to the first page once the list returns to the top, so a
// long scroll does not keep hundreds of rows mounted. Observers use bb's
// scroll area as their root, so the look-ahead margin applies inside it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

// Keep an offset and loaded page count for a reopened drawer. No transcripts,
// filter text or device-wide storage. Search always starts at the top.
const remembered = new Map<string, { top: number; limit: number }>();

export function usePaging(total: number, pageSize: number, resetKey: string, scroller: HTMLElement, drawerKey: string | null, ready: boolean) {
  const [limit, setLimit] = useState(() => drawerKey ? remembered.get(drawerKey)?.limit ?? pageSize : pageSize);
  const endRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const renderedLimit = useRef(limit);
  const previousKey = useRef(resetKey);
  useLayoutEffect(() => { renderedLimit.current = limit; }, [limit]);
  useLayoutEffect(() => {
    if (!scroller || !ready) return;
    const saved = drawerKey ? remembered.get(drawerKey) : undefined;
    setLimit(saved?.limit ?? pageSize);
    if (saved || previousKey.current !== resetKey) scroller.scrollTop = saved?.top ?? 0;
    previousKey.current = resetKey;
    if (!drawerKey) return;
    // Changing from a short folder can require a render to reattach the
    // previous pages. Defer that one correction until before the next paint.
    const frame = saved && saved.limit > renderedLimit.current
      ? window.requestAnimationFrame?.(() => { scroller.scrollTop = saved.top; }) : undefined;
    let top = saved?.top ?? scroller.scrollTop;
    const save = () => { top = scroller.scrollTop; };
    scroller.addEventListener("scroll", save, { passive: true });
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame?.(frame);
      scroller.removeEventListener("scroll", save);
      remembered.delete(drawerKey);
      remembered.set(drawerKey, { top, limit: renderedLimit.current });
      if (remembered.size > 12) remembered.delete(remembered.keys().next().value!);
    };
  }, [resetKey, pageSize, scroller, drawerKey, ready]);

  const visible = Math.min(limit, total);
  useEffect(() => {
    const sentinel = endRef.current;
    if (sentinel === null || visible >= total) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((value) => value + pageSize);
      },
      { root: scroller, rootMargin: "400px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visible, total, pageSize, scroller]);

  const paged = limit > pageSize;
  useEffect(() => {
    const sentinel = topRef.current;
    if (sentinel === null || !paged) return;
    // Only a return to the top resets: on a screen taller than one page the
    // top stays visible while the next page loads, and resetting then would loop.
    let leftTop = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) leftTop = true;
        else if (leftTop) setLimit(pageSize);
      },
      { root: scroller },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [paged, pageSize, scroller]);

  return { limit, hasMore: visible < total, endRef, topRef };
}
