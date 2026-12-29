import { isClaudeProvider } from "./project-documents";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { routeName } from "./assistant-contract";
import { chatMcp, MCP_GATEWAY, PROJECT_SOURCES, sourceRequest, sourceSummary, type SourceRequest } from "./project-sources";
import { boundedBody } from "./webhook";

const access = z.object({
  projectId: z.string(),
  threadId: z.string(),
  connections: z.array(z.object({
    connection: z.string(),
    homeProjectId: z.string().nullable(),
    enabled: z.boolean(),
    override: z.enum(["off", "on"]).nullable(),
    on: z.boolean(),
  })),
});
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const empty = (status: number) => new Response(null, { status, headers });
type Sdk = BbPluginApi["sdk"];
type Summary = z.infer<typeof sourceSummary>;
type Status = Summary["guide"];

async function contextPlugins(sdk: Sdk, signal: AbortSignal) {
  const inventory = await sdk.plugins.list({ signal }).catch(() => null);
  function status(id: string): Status {
    if (!inventory) return "unknown";
    const plugin = inventory.plugins.find(row => row.id === id);
    if (!plugin) return "unavailable";
    if (!plugin.enabled) return "off";
    return plugin.status === "running" ? "active" : "unavailable";
  }
  let guide = status("bb-guide");
  if (guide === "active") {
    // BB Guide's settings are booleans. Custom instructions stores its
    // instruction body in settings, so only inspect its installation status.
    const settings = await sdk.plugins.getSettings({ pluginId: "bb-guide", signal }).catch(() => null);
    const introduction = settings?.values.introduction;
    guide = introduction === true ? "active" : introduction === false ? "off" : "unknown";
  }
  return { guide, customInstructions: status("custom-instructions"), memory: status("memory") };
}

async function visibleChat(sdk: Sdk, projectId: string, threadId: string, signal: AbortSignal) {
  const chat = await sdk.threads.get({ threadId, signal }).catch(() => null);
  return chat?.id === threadId && chat.projectId === projectId && chat.visibility === "visible" &&
    chat.archivedAt === null && chat.deletedAt === null ? chat : null;
}

async function inspectChat(sdk: Sdk, input: Extract<SourceRequest, { action: "chat-mcp" }>, signal: AbortSignal) {
  const { projectId, threadId } = input;
  const result = { projectId, threadId, available: false, partial: false, rows: [] as z.infer<typeof chatMcp>["rows"] };
  // The Gateway read reports access policy. It does not probe MCP servers
  // or scan the provider's configuration files.
  const snapshot = await sdk.plugins.callRpc({
    pluginId: MCP_GATEWAY, method: "access.thread", input: { threadId }, outputSchema: access, signal,
  }).catch(() => null);
  if (snapshot?.projectId !== projectId || snapshot.threadId !== threadId) return result;
  result.available = true;
  const seen = new Set<string>();
  for (const row of snapshot.connections) {
    if (row.homeProjectId !== null && row.homeProjectId !== projectId) {
      if (row.on) result.partial = true;
      continue;
    }
    const name = routeName.safeParse(row.connection);
    if (!name.success || seen.has(name.data) || result.rows.length >= 80) {
      result.partial = true;
      continue;
    }
    seen.add(name.data);
    result.rows.push({
      name: name.data,
      definition: row.homeProjectId === null ? "user" : "project",
      enabled: row.enabled,
      override: row.override,
      on: row.on,
    });
  }
  return result;
}

export function registerProjectSources(bb: BbPluginApi, offersAgreements?: (projectId: string) => boolean,
  orchestrator?: (projectId:string,threadId:string)=>boolean, claudeGuide?:()=>boolean) {
  if (!bb.http?.route || !bb.http.experimental_caller) return;
  const { sdk } = bb;
  bb.http.route("POST", PROJECT_SOURCES, async c => {
    if (bb.http.experimental_caller(c).kind !== "owner") return empty(403);
    const raw = c.req.raw;
    const bytes = await boundedBody(raw, 1024);
    if (!bytes) return empty(400);
    let value: unknown;
    try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { return empty(400); }
    const parsed = sourceRequest.safeParse(value);
    if (!parsed.success) return empty(400);
    const input = parsed.data;
    const { projectId, threadId } = input;
    const { signal } = raw;
    try {
      const project = await sdk.projects.get({ projectId, signal }).catch(() => null);
      if (project?.id !== projectId) return empty(404);
      const chat = threadId === null ? null : await visibleChat(sdk, projectId, threadId, signal);
      if (threadId !== null && !chat) return empty(404);
      signal.throwIfAborted();
      const body = input.action === "chat-mcp"
        ? chatMcp.parse(await inspectChat(sdk, input, signal))
        : sourceSummary.parse({
          projectId, threadId,
          chat: chat ? (chat.parentThreadId || chat.sourceThreadId || chat.originKind === "fork" ? "child-or-fork" : "top-level") : null,
          ...await contextPlugins(sdk, signal),
          ...(threadId && orchestrator && {orchestrator:orchestrator(projectId,threadId)}),
          offersAgreements: offersAgreements?.(projectId),
          ...(chat?.environmentId && isClaudeProvider(chat.providerId) && {claudeGuide:claudeGuide?.()}),
        });
      if (chat) {
        const current = await visibleChat(sdk, projectId, chat.id, signal);
        if (!current || current.environmentId !== chat.environmentId || current.providerId !== chat.providerId ||
          current.parentThreadId !== chat.parentThreadId || current.sourceThreadId !== chat.sourceThreadId ||
          current.originKind !== chat.originKind) return empty(409);
      }
      signal.throwIfAborted();
      return Response.json(body, { headers });
    } catch { return empty(503); }
  }, { auth: "local" });
}
