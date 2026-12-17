import { useEffect, useRef, useState } from "react";
import { experimental_useSidebarNavigation, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "@/lib/rpc";
import type { MemoryList, ScheduleList } from "@/lib/companion-data";

type Target = { threadId: string; projectId: string };

function useCompanion(target: Target, method: "bot_schedules" | "bot_memories") {
  const { threadId, projectId } = target;
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const [attempt, change] = useState(method === "bot_schedules" ? 1 : 0);
  const [data, set] = useState<MemoryList | ScheduleList | null>(null);
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!attempt) return;
    let live = true;
    fail(false);
    set(null);
    void (async () => {
      try {
        const result = await rpc.current.call(method, {threadId, projectId});
        if (result?.threadId !== threadId || result.projectId !== projectId) throw Error();
        if (live) set(result);
      } catch { if (live) fail(true); }
    })();
    return () => { live = false; };
  }, [attempt, method, threadId, projectId]);
  return { data: data?.threadId === threadId && data.projectId === projectId ? data : null, failed,
    loading: !!attempt && !data && !failed, check: () => change(i => i + 1) };
}

export function BotMemories(props: Target) {
  const { data, failed, loading, check } = useCompanion(props, "bot_memories");
  return <section className="sp-bot-reads">
    <div><strong>Written from this chat</strong>
      <small>BB Memory is shared. On request, Superpowers checks its index on the server and shows only summaries written here. Nothing is added to the brief.</small>
    </div>
    {data && <ul>{data.rows.map((item,i) => "summary" in item && <li key={i}>
      <strong>{item.name}</strong>
      <small>{item.scope === "global" ? "Shared globally" : "Shared with this project"} · {new Date(item.updatedAt).toLocaleDateString()}</small>
      <p>{item.summary}</p>
    </li>)}</ul>}
    <div role="status">
      {failed ? "Couldn’t check BB Memory. Check the plugin in Settings." : loading ? "Checking BB Memory…" :
        data && !data.total ? "No shared memories written here." :
          data && data.total > data.rows.length ? `Showing the latest ${data.rows.length} of ${data.total}.` : null}
    </div>
    <button type="button" className="sp-text-action" disabled={loading} onClick={check}>
      {data || failed ? "Check BB Memory again" : "Check BB Memory"}
    </button>
  </section>;
}

export function BotSchedules({ dirty, close, ...target }: Target & { dirty: boolean; close: () => void }) {
  const { data, failed, loading, check } = useCompanion(target, "bot_schedules");
  const nav = experimental_useSidebarNavigation();
  const item = nav.items.find(i => i.id === "__bb__/automations");
  return <section className="sp-bot-reads">
    <div><strong>Scheduled tasks</strong><small>Only automations targeting this chat. BB manages their timing and permissions.</small></div>
    <div role="status">
      {failed ? "Couldn’t check schedules. Check Automations in BB." : loading ? "Checking schedules…" :
        data && !data.total ? "No schedules for this chat." :
          data && data.total > data.rows.length ? `Showing ${data.rows.length} of ${data.total}.` : null}
    </div>
    {data && <ul>{data.rows.map((item,i) => "enabled" in item && <li key={i}>
      <strong>{item.name}</strong>
      <small>{!item.enabled ? "Off" : item.nextRunAt ? "Next · " + new Date(item.nextRunAt).toLocaleString() : "On · no next run"}
        {item.lastRunStatus && " · Last run " + item.lastRunStatus}</small>
    </li>)}</ul>}
    <div className="sp-setup-actions">
      <button type="button" disabled={loading} onClick={check}>Refresh schedules</button>
      {item && <button type="button" disabled={dirty || item.isDisabled || item.isLoading}
        onClick={() => { close(); nav.actions.activate(item.id, {target:"current"}); }}>Open Automations</button>}
    </div>
    {item && dirty && <small>Save your changes before opening Automations.</small>}
  </section>;
}
