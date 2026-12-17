import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { routeName, type AppList, type Snapshot } from "./assistant-contract";
import { NOTES_LIMIT, routeKey, type Source } from "./assistant-rules";

type Sdk = BbPluginApi["sdk"];
type Row = Awaited<ReturnType<Sdk["threads"]["list"]>>[number];
export async function visibleThreads(sdk: Sdk, ids: string[], view: "bot" | "chat" = "bot") {
  if (!ids.length) return new Map<string, Row>();
  const rows = await sdk.threads.list({ threadIds: ids, archived: false, includeHidden: false, limit: ids.length });
  return new Map(rows.filter(t => ids.includes(t.id) && t.visibility === "visible" &&
    t.archivedAt === null && t.deletedAt === null && (view === "chat" || !t.lifecycleOwnerThreadId)).map(t => [t.id, t]));
}

export async function assistantTarget(sdk: Sdk, threadId: string) {
  const row = (await visibleThreads(sdk, [threadId])).get(threadId);
  if (!row || row.parentThreadId || row.originKind === "fork" || row.sourceThreadId)
    throw new Error("Open a visible top-level chat.");
  return row;
}

const gatewayId = "bb--mcp-gateway";
const access = z.object({
  threadId: z.string(), projectId: z.string(),
  connections: z.array(z.object({ connection: z.string(), on: z.boolean() })),
});
const scan = z.object({
  hostId: z.string(), projectPath: z.string().nullable(),
  found: z.array(z.object({ source: z.string(), name: z.string() })),
  unreadable: z.array(z.unknown()),
});
const sources = new Map<string, Source[]>([
  ["codex", ["codex-config"]], ["claude", ["claude-user", "claude-project", "mcp-json"]],
  ["claude-code", ["claude-user", "claude-project", "mcp-json"]],
  ["opencode", ["opencode"]], ["gemini", ["gemini"]], ["gemini-cli", ["gemini"]],
]);

// Run only while the user inspects Apps or saves a preference. BB owns detection
// and credential handling. A provider file is not proof of active session access.
export async function assistantApps(sdk: Sdk, thread: Row): Promise<AppList> {
  const threadId = thread.id;
  const allowed = sources.get(thread.providerId);
  const hostId = thread.environmentHostId;
  const projectPath = thread.environmentPath;
  const [shared, native] = await Promise.all([
    sdk.plugins.callRpc({ pluginId: gatewayId, method: "access.thread", input: { threadId }, outputSchema: access }).catch(() => null),
    !hostId || !allowed ? null : sdk.plugins.callRpc({ pluginId: gatewayId, method: "imports.scan",
      input: { hostId, projectPath }, outputSchema: scan }).catch(() => null),
  ]);
  const result: AppList = { threadId, apps: [], gateway: false, provider: allowed ? "unavailable" : "unsupported", truncated: false };
  const seen = new Set<string>();
  function add(source: Source, value: string, on: boolean | null) {
    const name = routeName.safeParse(value);
    if (!name.success || result.apps.length >= 80) { result.truncated = true; return; }
    const app = { source, name: name.data, on };
    const key = routeKey(app);
    if (seen.has(key)) return;
    seen.add(key);
    result.apps.push(app);
  }
  if (shared?.threadId === threadId && shared.projectId === thread.projectId) {
    result.gateway = true;
    for (const row of shared.connections) add("gateway", row.connection, row.on);
  }
  if (allowed && hostId && native?.hostId === hostId && native.projectPath === projectPath) {
    result.provider = native.unreadable.length ? "partial" : "ok";
    for (const row of native.found) {
      const source = allowed.find(id => id === row.source);
      if (source) add(source, row.name, null);
    }
  }
  return result;
}

const recap = z.object({
  recap: z.object({
    threadId: z.string(), summary: z.string(), generatedAt: z.number(), suppressed: z.boolean(),
  }).nullable(),
});
const plain = (s: string, n: number) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")
  .replace(/\s+/g, " ").trim().slice(0, n).trim();

export async function threadBrief(sdk: Sdk, row: Row): Promise<Snapshot> {
  // Only an existing BB Recap. Never start a worker, or fall back to a transcript.
  const saved = (await sdk.plugins.callRpc({ pluginId: "bb-recap", method: "recap_get",
    input: { threadId: row.id }, outputSchema: recap }).catch(() => null))?.recap;
  const usable = saved && !saved.suppressed && saved.threadId === row.id && saved.generatedAt > 0;
  const summary = usable ? plain(saved.summary, NOTES_LIMIT) || null : null;
  return {
    id: row.id, title: plain(row.title || row.titleFallback || "Untitled chat", 90),
    provider: row.providerId, status: row.hasPendingInteraction ? "needs input" : row.status,
    summary, generatedAt: usable && summary ? saved.generatedAt : null,
  };
}
