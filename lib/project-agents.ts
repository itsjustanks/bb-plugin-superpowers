import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { AgentPage } from "./project-info";

const limit = 24;

/** The caller verifies project ownership and the visible thread before and after this read. */
export async function recentDelegations(
  sdk: BbPluginApi["sdk"], projectId: string, threadId: string, signal: AbortSignal,
): Promise<AgentPage> {
  signal.throwIfAborted();
  const { rows, timelinePage } = await sdk.threads.timeline({
    threadId, segmentLimit: 6, includeNestedRows: true, deferContent: true, signal,
  });
  signal.throwIfAborted();

  const groups = [rows];
  const calls: Extract<(typeof rows)[number], { workKind:"delegation" }>[] = [];
  let group;
  while ((group = groups.pop())) {
    for (const row of group) {
      if (row.threadId !== threadId) continue;
      if (row.kind === "turn" && row.children) groups.push(row.children);
      if (row.kind !== "work" || row.workKind !== "delegation") continue;
      calls.push(row);
      if (row.childRows) groups.push(row.childRows);
    }
  }

  const agents: AgentPage["agents"] = [];
  const seen = new Set<string>();
  for (const row of calls.sort((a,b) => b.sourceSeqStart - a.sourceSeqStart ||
      b.sourceSeqEnd - a.sourceSeqEnd)) {
    if (seen.has(row.id)) continue;
    if (agents.length === limit) return { projectId, threadId, agents, truncated: true };
    seen.add(row.id);
    // A background launch can finish before the delegated work does. Only
    // the background record, when present, speaks for that work's outcome.
    agents.push({
      label: row.backgroundScript ? "Background agent" : row.background ? "Background agent launch" : "Provider agent",
      status: row.backgroundScript?.status ?? row.status,
    });
  }
  return { projectId, threadId, agents, truncated: Boolean(timelinePage.olderCursor) };
}
