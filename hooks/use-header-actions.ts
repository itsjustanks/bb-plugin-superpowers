import { useLayoutEffect, useRef, useState } from "react";
import { useTouchLayout } from "./use-touch-layout";

// BB 0.52 pairs the thread header with its row slot. A custom title would
// disable native double-click rename everywhere. Only borrow space beside
// the actions in this pane, leaving the registered row as our fallback.
function localActions(header: Element | null) {
  if (!header?.matches("header")) return null;
  const candidates = header.querySelectorAll<HTMLElement>("[data-thread-header-workflow-actions]");
  const actions = candidates[0];
  if (candidates.length !== 1 || !actions?.nextElementSibling?.matches("[data-thread-header-pane-actions]")) return null;
  const center = actions.parentElement?.previousElementSibling;
  if (!center || actions.parentElement?.parentElement?.parentElement !== header) return null;
  return { actions, center };
}

export function useHeaderActions(visible: boolean, twoButtons: boolean) {
  const touch = useTouchLayout();
  const enabled = visible;
  const [wide, setWide] = useState(false);
  const marker = useRef<HTMLSpanElement>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const rows = marker.current?.closest("[data-thread-header-rows]");
    const parent = rows?.parentElement;
    if (!enabled || !parent || typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined") {
      setTarget(null);
      return;
    }

    let box: ReturnType<typeof localActions> = null;
    let measured = 0;
    const measure = () => {
      if (!box) return setTarget(null);
      const { actions, center } = box;
      const style = getComputedStyle(actions);
      if (!actions.isConnected || actions.closest("[hidden]") || style.display === "none" ||
          style.visibility === "hidden" || actions.style.pointerEvents === "none") return setTarget(null);

      // Reserve space before inserting. Remember actual width if the count
      // grew or text scale changed, so a tight pane can't oscillate.
      const chip = actions.querySelector(":scope > [data-sp-header-actions]");
      const free = center.getBoundingClientRect().width;
      const rem = parseFloat(getComputedStyle(actions.ownerDocument.documentElement).fontSize) || 16;
      if (chip) measured = (chip.firstElementChild ?? chip).getBoundingClientRect().width + rem * .25;
      const reserved = Math.max(measured, twoButtons ? 100 : 64, (twoButtons ? 6 : 4.25) * rem);
      // Add the current chip width back before choosing the next size.
      // Otherwise the label itself can make the available width oscillate.
      const available = free + (chip ? measured : 0);
      const roomy = available >= Math.max(410, 25 * rem);
      const fits = chip ? free >= (touch ? 84 : 148) : free >= (touch ? 96 : 164) + reserved;
      setWide(roomy);
      setTarget(fits && (touch || roomy) ? actions : null);
    };

    const resize = new ResizeObserver(measure);
    // Watch only the small header structure. Streaming messages and other
    // panes never trigger measurement or move this thread's controls.
    const observer = new MutationObserver(() => connect());
    const connect = () => {
      observer.disconnect();
      resize.disconnect();
      observer.observe(parent, { childList: true });
      const header = rows.previousElementSibling;
      box = localActions(header);
      if (header?.matches("header")) {
        observer.observe(header, { childList: true, subtree: true,
          attributeFilter: ["hidden", "data-thread-header-workflow-actions", "data-thread-header-pane-actions"] });
      }
      if (box) {
        resize.observe(box.center);
        resize.observe(box.actions);
        observer.observe(box.actions, { childList: true, attributeFilter: ["hidden", "class", "style"] });
      }
      measure();
    };
    connect();
    return () => {
      observer.disconnect();
      resize.disconnect();
    };
  }, [enabled, twoButtons, touch]);

  return { marker, enabled, wide: wide && enabled, target: enabled ? target : null };
}
