import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useRealtime, useRealtimeConnectionState } from "@get-bb/plugin-sdk/app";
import {
  CALLBACK_CHANNEL, CALLBACK_PATH, type CallbackAnchor, type CallbackCommand, type CallbackNote, type CallbackSummary,
  type PhoneStatus, type TestAlert,
} from "@/lib/callback-contract";

type ResponseFor<T extends CallbackCommand> =
  T["action"] extends "list" ? {items: CallbackSummary[]} :
  T["action"] extends "phone-status" ? PhoneStatus :
  T["action"] extends "test-alert" ? TestAlert :
  T["action"] extends "current" ? CallbackAnchor :
  T["action"] extends "arm" ? {id: string} :
  T["action"] extends "read" ? CallbackNote : void;

export async function callbackRequest<T extends CallbackCommand>(command: T, signal?: AbortSignal): Promise<ResponseFor<T>> {
  const job = new AbortController();
  const cancel = () => job.abort();
  const timer = setTimeout(cancel, 12_000);
  signal?.addEventListener("abort", cancel);
  try {
    if (signal?.aborted) cancel();
    const response = await fetch("/api/v1/plugins/superpowers/http" + CALLBACK_PATH, {
      method: "POST", body: JSON.stringify(command), signal: job.signal, headers: { "Content-Type": "application/json" },
      cache: "no-store", credentials: "same-origin", redirect: "error",
    });
    if (!response.ok) throw new Error("Callback unavailable");
    const result = response.status === 204 ? undefined : await response.json();
    if (job.signal.aborted) throw new Error("Callback closed");
    return result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

// One app overlay per window owns the connection. Buttons in the sidebar
// and overflow menus subscribe to the same metadata, never message text.
let items: readonly CallbackSummary[] = [];
const subscribers = new Set<() => void>();
const subscribe = (listener: () => void) => {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
};
function publish(next: readonly CallbackSummary[]) {
  if (!items.length && !next.length) return;
  items = next;
  for (const listener of subscribers) listener();
}
const snapshot = () => items;
export const useBotCallbacks = () => useSyncExternalStore(subscribe, snapshot, snapshot);
let refresh: (() => void) | undefined;
export function refreshCallbacks() { refresh?.(); }

export function useCallbackMonitor() {
  const connection = useRealtimeConnectionState();
  useRealtime(CALLBACK_CHANNEL, useCallback(refreshCallbacks, []));
  useEffect(() => {
    let active = true, stale = false, retries = 0, job: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      if (!active || document.hidden) return;
      if (job) { stale = true; return; }
      clearTimeout(timer);
      const ctrl = job = new AbortController();
      try {
        const { items: current } = await callbackRequest({ action: "list" }, ctrl.signal);
        if (ctrl.signal.aborted || stale || document.hidden) return;
        retries = 0;
        publish(current);
        const delays = current.map(item => item.remainingMs ||
          (item.state === "waiting" ? 60_000 : Infinity));
        const next = Math.min(...delays);
        if (Number.isFinite(next)) timer = setTimeout(read, next + 50);
      } catch {
        if (!ctrl.signal.aborted) {
          publish([]);
          if (retries < 3) timer = setTimeout(read, 15_000 * 2 ** retries++);
        }
      } finally {
        if (job === ctrl) {
          job = undefined;
          if (stale) { stale = false; void read(); }
        }
      }
    };
    const hide = () => {
      clearTimeout(timer);
      job?.abort();
      job = undefined;
      stale = false;
      publish([]);
    };
    const visibility = () => { if (document.hidden) hide(); else void read(); };
    refresh = read;
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", visibility);
    void read();
    return () => {
      active = false;
      if (refresh === read) refresh = undefined;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", visibility);
      hide();
    };
  }, [connection]);
  return useBotCallbacks();
}
