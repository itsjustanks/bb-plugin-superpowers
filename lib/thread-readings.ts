import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { plain, readMemorySummaries } from "./companion-data";
import type { ChatKey, MemoryScope, SharedNotes, Usage } from "./thread-context";

type Host = BbPluginApi["sdk"];

// Memory currently exposes only listMemories. Send the owner a page of
// summaries from the selected scope, never details or another project.
export async function sharedNotes(sdk: Host, chat: ChatKey, scope: MemoryScope, offset: number): Promise<SharedNotes> {
  const counts = { here: 0, project: 0, global: 0 };
  const selected = (await readMemorySummaries(sdk)).filter(m => {
    if (m.scope === "global" ? m.projectId !== null : m.projectId !== chat.projectId) return false;
    counts[m.scope]++;
    if (m.sourceThreadId === chat.threadId) counts.here++;
    return scope === "here" ? m.sourceThreadId === chat.threadId : m.scope === scope;
  }).sort((a,b) => b.updatedAt - a.updatedAt);
  return { counts, rows: selected.slice(offset,offset+10).map(m => ({
    name:plain(m.name), summary:plain(m.summary,320), updatedAt:m.updatedAt,
    here:m.sourceThreadId === chat.threadId, scope:m.scope, pinned:m.pinned === true,
  })) };
}

function valid(n: number | null): n is number {
  return n !== null && Number.isSafeInteger(n) && n >= 0;
}

// Compare consecutive samples only if BB's newest sample agrees with its
// current count. Do not join readings across provider sessions or models.
export async function usageReport(sdk: Host, threadId: string): Promise<Usage | null> {
  const { usage } = await sdk.threads.context({ threadId });
  if (!usage || !valid(usage.usedTokens) || !valid(usage.modelContextWindow) || !usage.modelContextWindow) return null;
  const { snapshot, usedTokens: used, modelContextWindow: limit, estimated } = usage;
  // BB may carry the latest category snapshot forward through smaller
  // incremental updates. Keep the snapshot's own total and timestamp.
  const matches = snapshot && valid(snapshot.usedTokens) && snapshot.contextWindowTokens === limit &&
    snapshot.estimated === estimated;
  const breakdown = matches ? {
    capturedAt:snapshot.capturedAt, used:snapshot.usedTokens,
    categories:snapshot.categories.filter(c => c.kind === "used" && valid(c.tokens)).slice(0,20)
      .map(c => ({label:plain(c.label,60), tokens:c.tokens})),
  } : null;
  const recent: number[] = [];
  try {
    const type = "thread/contextWindowUsage/updated";
    const events = await sdk.threads.events.list({threadId, types:[type,"turn/started"], order:"desc", limit:32});
    const roots = new Map<string,number>();
    for (const e of events) {
      if (e.threadId === threadId && e.type === "turn/started" && e.scope.kind === "turn" && !e.data.parentToolCallId)
        roots.set(e.scope.turnId,e.seq);
    }
    let session: string | undefined, seq = Infinity;
    let snapshotId = snapshot?.providerSessionId;
    let modelName = snapshot?.model;
    for (const event of events) {
      if (event.threadId !== threadId || event.seq >= seq || recent.length >= 16) break;
      seq = event.seq;
      if (event.type === "turn/started") continue;
      if (event.type !== type) break;
      if (event.scope.kind === "turn" && (roots.get(event.scope.turnId) ?? Infinity) >= seq) continue;
      const sample = event.data.contextWindowUsage;
      const id = event.data.providerThreadId;
      if (!id || !valid(sample.usedTokens) || sample.estimated !== estimated || sample.modelContextWindow !== limit) break;
      if (!recent.length) {
        if (sample.usedTokens !== used) break;
        session = id;
      }
      if (id !== session) break;
      if (sample.snapshot) {
        snapshotId ??= sample.snapshot.providerSessionId;
        modelName ??= sample.snapshot.model;
        if (sample.snapshot.providerSessionId !== snapshotId || sample.snapshot.model !== modelName) break;
      }
      recent.push(sample.usedTokens);
    }
  } catch { /* Some providers expose only the latest reading. */ }
  return { used, limit, estimated, breakdown, recent:recent.reverse() };
}
