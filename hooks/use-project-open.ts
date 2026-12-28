import { useEffect, useSyncExternalStore } from "react";
import { useBbContext } from "@get-bb/plugin-sdk/app";

// An explicit click on a project can cross BB's navigation boundary. Only the
// new route's own header may consume this short-lived intent. Regular thread
// links, split panes, restores and provider changes never request a panel.
type Intent = { threadId: string; projectId: string; until: number };
let pending: Intent | null = null;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
const snapshot = () => pending;
const initial = () => null;
function update(next: Intent | null) {
  if (next === pending) return;
  pending = next;
  listeners.forEach(fn => fn());
}
export const cancelProjectOpen = () => update(null);
export function requestProjectOpen(threadId: string, projectId: string) {
  update({ threadId, projectId, until: Date.now() + 10000 });
}

export function useProjectOpen(threadId: string, projectId: string, eligible: boolean, open: () => void) {
  const route = useBbContext();
  const intent = useSyncExternalStore(subscribe, snapshot, initial);
  useEffect(() => {
    if (!intent || !eligible || intent.threadId !== threadId || intent.projectId !== projectId ||
        route.threadId !== threadId || (route.projectId && route.projectId !== projectId)) return;
    // Defer until BB's panel host is attached, including a same-chat reselect.
    const frame = requestAnimationFrame(() => {
      if (intent !== pending) return;
      cancelProjectOpen();
      if (intent.until > Date.now()) open();
    });
    return () => cancelAnimationFrame(frame);
  }, [intent, eligible, threadId, projectId, route.threadId, route.projectId, open]);
}
