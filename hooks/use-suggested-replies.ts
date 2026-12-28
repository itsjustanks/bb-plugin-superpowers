import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRealtimeConnectionState, useRpc } from "@get-bb/plugin-sdk/app";
import { maySuggest, REPLY_BATCH } from "@/lib/chat-activity";
import type { Chat } from "@/lib/model";
import type { rpcContract } from "@/lib/rpc";

const NONE: ReadonlySet<string> = new Set();
const BACKOFF = [1500, 3500, 8000, 17000, 30000];

// Predictions has a per-chat read, but no remote subscription or bulk API.
// Check recent chats on opening and a wider window on entering Needs you.
// Recheck just the active composer and in-flight suggestions as they settle.
export function useSuggestedReplies(
  chats: readonly Chat[], active: string | null, muted: ReadonlySet<string>,
  drafts: ReadonlySet<string>, enabled: boolean, needs: boolean,
) {
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const connection = useRealtimeConnectionState();
  const [focus, setFocus] = useState(0);
  const [ready, setReady] = useState<ReadonlyMap<string, number>>(new Map());
  const recent = useMemo(() => {
    if (!enabled) return [];
    const rows = chats.flatMap(({ thread, children }) => muted.has(thread.id) ? [] : [thread, ...children]);
    return rows.filter(t => !muted.has(t.id) && !drafts.has(t.id) && t.indicator !== "draft" && maySuggest(t))
      .sort((a,b) => Number(b.id === active) - Number(a.id === active) || b.updatedAt - a.updatedAt)
      .slice(0, REPLY_BATCH * 4);
  }, [enabled, chats, muted, drafts, active]);
  // Exclude streaming text, read markers and the draft body from the request key.
  const key = JSON.stringify(recent.map(t => [t.id, t.latestAttentionAt]));
  // Reopening a tab should not repeat dozens of just-completed prediction
  // lookups. Recheck the active composer and in-flight items immediately.
  const cached = useRef(new Map<string, {stamp: number; checked: number}>());
  // Escape may land as soon as the prediction is painted. Bind to that commit.
  useLayoutEffect(() => {
    if (!enabled) return;
    const refresh = () => { if (!document.hidden) setFocus(n => n + 1); };
    const dismissed = (event: KeyboardEvent) => {
      if (event.key === "Escape" && active && ready.has(active)) refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("keyup", dismissed);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("keyup", dismissed);
    };
  }, [enabled, active, ready]);

  useEffect(() => {
    cached.current.clear();
  }, [connection, focus, enabled]);
  useEffect(() => {
    const targets = new Map<string, number>(JSON.parse(key));
    for (const id of cached.current.keys()) if (!targets.has(id)) cached.current.delete(id);
    // Keep counts stable after leaving Needs you, but never let an old reply
    // survive a send, dismissal, change of turn or closed chat.
    setReady(previous => {
      for (const [id, stamp] of previous) if (targets.get(id) !== stamp)
        return new Map([...previous].filter(([id, time]) => targets.get(id) === time));
      return previous;
    });
    let stopped = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const check = async (ids: string[], round: number) => {
      if (document.hidden || stopped) return;
      const watch: string[] = [];
      for (let i = 0; i < ids.length; i += REPLY_BATCH) {
        if (document.hidden || stopped) return;
        const batch = ids.slice(i, i + REPLY_BATCH);
        const data = await read(batch);
        if (stopped) return;
        if (!data?.available) {
          cached.current.clear();
          setReady(new Map());
          return;
        }
        const found = new Set(data.ready);
        const pending = new Set(data.generating);
        for (const id of batch) {
          if (pending.has(id) || (id === active && !found.has(id) && round === 0)) watch.push(id);
          else cached.current.set(id, {stamp:targets.get(id)!, checked:Date.now()});
        }
        setReady(previous => {
          const next = new Map(previous);
          for (const id of batch) {
            if (found.has(id)) next.set(id, targets.get(id)!);
            else next.delete(id);
          }
          return next;
        });
      }
      const delay = BACKOFF[round];
      if (watch.length && delay !== undefined) timeout = setTimeout(() => void check(watch, round + 1), delay);
    };
    async function read(ids: string[]) {
      try { return await rpc.current.call("reply_status", { ids }); }
      catch { return null; }
    }
    const stale = Date.now() - 30_000;
    const ids = [...targets.keys()].slice(0, needs ? targets.size : REPLY_BATCH)
      .filter(id => {
        const read = cached.current.get(id);
        return id === active || !read || read.stamp !== targets.get(id) || read.checked <= stale;
      });
    if (ids.length) timeout = setTimeout(() => void check(ids, 0), 180);
    return () => { stopped = true; clearTimeout(timeout); };
  }, [key, connection, active, focus, needs, enabled]);

  return useMemo(() => {
    if (!enabled || !ready.size) return NONE;
    return new Set(recent.filter(t => ready.get(t.id) === t.latestAttentionAt).map(t => t.id));
  }, [recent, enabled, ready]);
}
