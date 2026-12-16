import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRealtime, useRealtimeConnectionState, useRpc, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { EMPTY_SWITCHES, projectSessions, SWITCH_CHANNEL, type Switch, type Switches } from "@/lib/provider-sessions";
import type { rpcContract } from "@/lib/rpc";

/** BB owns session data. Only verified edges come from the plugin. */
export function useProviderSessions(threads: readonly PluginSidebarThread[], enabled: boolean) {
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const connection = useRealtimeConnectionState();
  const [data, setData] = useState(EMPTY_SWITCHES);
  const receive = useCallback((value: unknown) => {
    const next = value as Switches | null;
    if (Array.isArray(next?.links) && Number.isSafeInteger(next.revision))
      setData(old => old.revision <= next.revision ? next : old);
  }, []);
  useRealtime(SWITCH_CHANNEL, receive);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = async (retryOnce: boolean) => {
      try {
        const value = await rpc.current.call("switches_get", null);
        if (active) receive(value);
      } catch {
        if (active && retryOnce) retry = setTimeout(() => { void load(false); }, 2000);
      }
    };
    void load(true);
    return () => { active = false; clearTimeout(retry); };
  }, [connection, enabled, receive]);

  const setSeparate = async (link: Switch, separate: boolean) => {
    receive(await rpc.current.call("switch_set", { from:link.from, to:link.to, separate }));
  };
  const links = enabled ? data.links : EMPTY_SWITCHES.links;
  const projected = useMemo(() => projectSessions(threads, links), [threads, links]);
  return { projected, links, setSeparate };
}
