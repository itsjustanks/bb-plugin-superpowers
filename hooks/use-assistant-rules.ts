import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRealtimeConnectionState, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "@/lib/rpc";
import { RULES_CHANNEL, type AssistantRules, type Role, type RuleState } from "@/lib/assistant-rules";

export function useAssistantRoster() {
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const [roster, set] = useState(new Map<string, Role>());
  const [refresh, bump] = useState(0);
  const connection = useRealtimeConnectionState();
  useRealtime(RULES_CHANNEL, useCallback(() => bump(n => n + 1), []));
  useEffect(() => {
    let alive = true;
    void rpc.current.call("assistant_roster", null).then(rows => {
      if (alive && Array.isArray(rows)) set(new Map(rows.map(row => [row.threadId, row.role])));
    }).catch(() => {});
    return () => { alive = false; };
  }, [connection, refresh]);
  return roster;
}

// The enclosing dialog is keyed to the actual BB thread, even when an older
// provider session owns the visual shortcut.
export function useAssistantRules(threadId: string) {
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const [state, setState] = useState<RuleState | null>(null);
  const [draft, setDraft] = useState<AssistantRules | null>(null);
  const [failed, fail] = useState(false);
  const [refresh, bump] = useState(0);
  const [revision, mark] = useState(0);
  useRealtime(RULES_CHANNEL, useCallback((event: unknown) => {
    const next = event as {threadId: string; revision: number} | null;
    if (next?.threadId === threadId && Number.isSafeInteger(next.revision)) mark(n => Math.max(n, next.revision));
  }, [threadId]));
  useEffect(() => {
    let alive = true;
    fail(false);
    void rpc.current.call("assistant_rules_get", { threadId }).then(data => {
      if (data?.threadId !== threadId || !data.rules) throw Error();
      if (alive) setState(data);
    }).catch(() => { if (alive) fail(true); });
    return () => { alive = false; };
  }, [threadId, refresh]);
  const rules = draft ?? state?.rules;
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(state?.rules);
  return {
    rules, dirty, failed, fresh: state?.revision === 0 && !dirty, retry: () => bump(n => n + 1),
    stale: !!state && revision > state.revision,
    change: (patch: Partial<AssistantRules>) => {
      if (state) setDraft(old => ({ ...old ?? state.rules, ...patch }));
    },
    save: async () => {
      if (!state || !dirty || !draft) return;
      const saved = await rpc.current.call("assistant_rules_set", { ...state, rules: draft });
      if (saved.threadId !== threadId || saved.revision !== state.revision + 1) throw Error();
      setState(saved);
      setDraft(null);
    },
  };
}
