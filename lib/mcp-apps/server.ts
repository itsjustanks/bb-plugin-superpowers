import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { visibleThreads } from "../assistant-context";
import {
  appPath,
  accessChangedAfterCall,
  bounded,
  object,
  resource,
  slugPattern,
  toolPattern,
  toolUri,
  type AppTarget,
  type AppTool,
} from "./content";
import { AppConnection, InvalidToolInput, publicEndpoint, type Wire } from "./transport";
import { gatewayId as pluginId, gatewayLifetime, gatewayTransport, type Gateway } from "./gateway";
import { offersSearch, searchArgs, searchLimit, searchMatches, searchTool } from "./composio";

const idleLimit = 10 * 60 * 1000;
const id = z.string().regex(/^[\w-]{1,160}$/);
const target = z.object({ threadId: id, projectId: id, connection: z.string().regex(slugPattern) }).strict();
const live = target.extend({ token: z.string().regex(/^[a-f0-9]{64}$/) });
const tool = z.string().regex(toolPattern);
const command = z.discriminatedUnion("action", [
  target.extend({ action: z.literal("discover") }),
  live.extend({ action: z.literal("open"), tool }),
  live.extend({ action: z.literal("call"), tool, args: z.unknown(), sequence: z.number().int().positive() }),
  live.extend({
    action: z.literal("search"),
    tool: z.literal(searchTool),
    query: z.string().trim().min(1).max(searchLimit).regex(/^[^\x00-\x1f\x7f]+$/),
    sequence: z.number().int().positive(),
  }),
  live.extend({ action: z.literal("close") }),
]);
const access = z.object({
  threadId: id,
  projectId: id,
  connections: z.array(
    z.object({
      connection: z.string(),
      id: z.string(),
      url: z.string(),
      homeProjectId: z.string().nullable(),
      on: z.boolean(),
      signedIn: z.boolean().optional(),
    })
  ),
});
const catalog = z.object({
  connections: z.array(
    z.object({
      slug: z.string(),
      id: z.string(),
      url: z.string(),
      homeProjectId: z.string().nullable(),
      updatedAt: z.number(),
      headerNames: z.array(z.string()),
      signIn: z.object({
        signedInAt: z.number(),
        needsMoreAccess: z.boolean(),
        issuer: z.string(),
        scope: z.string().nullable(),
      }).nullable(),
    })
  ),
});
const tools = z.object({
  tools: z.array(z.object({ connection: z.string(), tool: z.string(), enabled: z.boolean() })),
  failed: z.array(z.unknown()),
});
type Sdk = BbPluginApi["sdk"];
type Grant = { key: string; url: URL; gateway: boolean; allowed: Set<string> | null };
type Definition = AppTool & { appVisible: boolean };
const unavailable = "This chat can’t reach that app. Check MCP connections.";
const unsupported =
  "This app requires a public HTTPS address. Check the connection in BB.";
const needsGateway =
  "This connection needs BB Gateway for sign-in. Check MCP connections and reopen the app.";
const changed = "App access changed or expired. Close the app and check again.";
const missing = "No supported view was returned. The original tool is still available in chat.";
class Notice extends Error {}
class AccessChanged extends Notice {}

async function grant(sdk: Sdk, scope: AppTarget, expected?: string): Promise<Grant> {
  const { threadId, projectId, connection } = scope;
  const thread = (await visibleThreads(sdk, [threadId], "chat")).get(threadId);
  if (thread?.projectId !== projectId) throw new Notice(unavailable);
  const rights = await sdk.plugins.callRpc({
    pluginId,
    method: "access.thread",
    input: { threadId },
    outputSchema: access,
  });
  const matches = rights.connections.filter((c) => c.connection === connection);
  const row = matches[0];
  if (
    rights.threadId !== threadId ||
    rights.projectId !== projectId ||
    matches.length !== 1 ||
    !row?.on ||
    (row.homeProjectId !== null && row.homeProjectId !== projectId)
  )
    throw new Notice(unavailable);
  const index = await sdk.plugins.callRpc({
    pluginId,
    method: "connections.list",
    input: null,
    outputSchema: catalog,
  });
  const servers = index.connections.filter((x) => x.slug === connection);
  const server = servers[0];
  if (
    !server ||
    servers.length !== 1 ||
    server.id !== row.id ||
    server.url !== row.url ||
    server.homeProjectId !== row.homeProjectId
  )
    throw new Notice(changed);
  if (server.signIn ? !row.signedIn || server.signIn.needsMoreAccess : row.signedIn)
    throw new Notice(needsGateway);
  let url: URL;
  try {
    url = publicEndpoint(row.url);
  } catch {
    throw new Notice(unsupported);
  }
  const gateway = !!server.signIn || server.headerNames.length > 0;
  const key = JSON.stringify([
    threadId, projectId, connection, server.id, server.homeProjectId, url.href,
    server.updatedAt, server.headerNames, server.signIn,
  ]);
  if (expected !== undefined && expected !== key) throw new Notice(changed);
  // BB's connection-specific MCP tools/list and tools/call both enforce
  // disabled tools. The generic RPC enumerates every connection upstream.
  if (gateway) return { key, url, gateway, allowed: null };
  const indexTools = await sdk.plugins.callRpc({
    pluginId,
    method: "tools.list",
    input: { connection },
    outputSchema: tools,
  });
  if (indexTools.failed.length) throw new Notice(unavailable);
  const allowed = new Set<string>();
  const seen = new Set<string>();
  for (const entry of indexTools.tools) {
    if (entry.connection !== connection) continue;
    if (seen.has(entry.tool)) throw new Notice(unavailable);
    seen.add(entry.tool);
    if (entry.enabled) allowed.add(entry.tool);
  }
  return { key, url, gateway, allowed };
}

async function advertised(client: AppConnection, permit: Grant, signal: AbortSignal) {
  let finder: string | undefined;
  let cursor: string | undefined;
  const result: Definition[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < 5; page++) {
    const data = await client.request("tools/list", cursor ? { cursor } : {}, signal);
    if (!Array.isArray(data.tools)) throw new Notice(missing);
    for (const def of data.tools) {
      if (!object(def) || typeof def.name !== "string" || !toolPattern.test(def.name) || (permit.allowed && !permit.allowed.has(def.name)))
        continue;
      if (seen.has(def.name)) throw new Notice(changed);
      seen.add(def.name);
      const uri = toolUri(def);
      if (!object(def.inputSchema) || !bounded(def.inputSchema, 16384)) continue;
      if (!uri) {
        if (permit.gateway && offersSearch(permit.url, def, def.inputSchema))
          finder = JSON.stringify(def.inputSchema);
        continue;
      }
      const meta = object(def._meta) ? def._meta : {};
      const visibility = object(meta.ui) ? meta.ui.visibility : undefined;
      const appVisible = visibility === undefined || (Array.isArray(visibility) && visibility.includes("app"));
      if (appVisible || (Array.isArray(visibility) && visibility.includes("model")))
        result.push({ name: def.name, uri, schema: def.inputSchema, appVisible });
    }
    if (result.length > 100 || !bounded(result, 256 * 1024)) throw new Notice(missing);
    if (data.nextCursor == null || data.nextCursor === "") return { views: result, finder };
    if (typeof data.nextCursor !== "string" || data.nextCursor.length > 2048) throw new Notice(missing);
    cursor = data.nextCursor;
  }
  throw new Notice(missing);
}

type Session = {
  threadId: string;
  projectId: string;
  connection: string;
  key: string;
  client: AppConnection;
  definitions: Definition[];
  finder?: string;
  deadline: number;
  until: number;
  uri?: string;
  sequence: number;
  busy: boolean;
};
export function appService(sdk: Sdk, wire?: Wire, now = Date.now, gateway?: Gateway) {
  const sessions = new Map<string, Session>();
  let disposed = false;
  let running = 0;
  function drop(token: string) {
    const session = sessions.get(token);
    sessions.delete(token);
    session?.client.close();
  }
  function expire() {
    for (const [token, s] of sessions) if (!s.busy && s.until <= now()) drop(token);
  }
  // BB checks permission on dispatch. A view also loses its result if
  // access or account changed while the upstream request was in flight.
  async function recheck(cmd: AppTarget, permit: Grant, session?: Session, signal?: AbortSignal) {
    if (!permit.gateway) return;
    try {
      await grant(sdk, cmd, permit.key);
      if (session && signal && "tool" in cmd) {
        const { views, finder } = await advertised(session.client, permit, signal);
        const expected = session.definitions.find(d => d.name === cmd.tool);
        const current = views.find(d => d.name === cmd.tool);
        if (expected ? JSON.stringify(current) !== JSON.stringify(expected) :
          !session.finder || finder !== session.finder || cmd.tool !== searchTool) throw new Notice(changed);
        await grant(sdk, cmd, permit.key);
      }
    } catch (error) {
      if (error instanceof Notice && session) throw new AccessChanged(accessChangedAfterCall);
      throw error;
    }
  }
  async function dispatch(raw: unknown, signal: AbortSignal) {
    const cmd = command.parse(raw);
    const { threadId, projectId, connection } = cmd;
    expire();
    if (disposed || signal.aborted) throw new Notice(changed);
    if (cmd.action === "discover") {
      if (sessions.size + running > 24) throw new Notice("Close another app and try again.");
      const permit = await grant(sdk, cmd);
      if (permit.gateway && !gateway) throw new Notice(needsGateway);
      const deadline = permit.gateway ? now() + gatewayLifetime : Infinity;
      const transport = permit.gateway ? await gateway!(cmd, signal).catch(() => {
        throw new Notice(needsGateway);
      }) : wire;
      if (disposed || signal.aborted) throw new Notice(changed);
      const client = new AppConnection(permit.url, transport);
      try {
        await client.start(signal);
        const { views: definitions, finder } = await advertised(client, permit, signal);
        if (!definitions.length && !finder) {
          client.close();
          return { apps: [] };
        }
        const apps = definitions.map(({ name }) => name);
        await recheck(cmd, permit);
        if (disposed || signal.aborted || now() >= deadline) throw new Notice(changed);
        const token = randomBytes(32).toString("hex");
        sessions.set(token, {
          threadId,
          projectId,
          connection,
          key: permit.key,
          client,
          definitions,
          finder,
          deadline,
          until: Math.min(deadline, now() + idleLimit),
          sequence: 0,
          busy: false,
        });
        return { token, apps, host: permit.url.hostname, viaGateway: permit.gateway, composio: !!finder };
      } catch (error) {
        client.close();
        throw error;
      }
    }
    const token = cmd.token;
    const session = sessions.get(token);
    if (
      !session ||
      session.threadId !== threadId ||
      session.projectId !== projectId ||
      session.connection !== connection
    )
      throw new Notice(changed);
    if (cmd.action === "close") {
      drop(token);
      return {};
    }
    if (session.busy) throw new Notice("Wait for the current request.");
    // A gateway credential lasts 11 minutes. Leave the whole 90s call
    // budget plus clock margin for an admitted request. Never discard
    // an in-flight reply merely because the idle sweep ran.
    const finishBy = session.deadline + 60_000;
    if (cmd.action !== "open" && now() + 95_000 >= finishBy) {
      drop(token);
      throw new Notice(changed);
    }
    session.busy = true;
    try {
      const permit = await grant(sdk, cmd, session.key);
      const active = () =>
        !disposed && !signal.aborted && sessions.get(token) === session && now() < finishBy;
      if (!active() || (permit.allowed && !permit.allowed.has(cmd.tool))) throw new Notice(changed);
      if (cmd.action === "search") {
        // Only a local search form can use this operation. An embedded view
        // can never add a tool to the list or supply Composio execution args.
        if (!session.finder || session.uri || cmd.sequence !== session.sequence + 1) throw new Notice(changed);
        const { finder } = await advertised(session.client, permit, signal);
        if (!active() || session.finder !== finder) throw new Notice(changed);
        session.sequence++;
        const result = await session.client.request(
          "tools/call", { name: searchTool, arguments: searchArgs(cmd.query) }, signal
        );
        await recheck(cmd, permit, session, signal);
        if (!active()) throw new Notice(changed);
        const matches = searchMatches(result);
        if (!matches) throw new Notice("This search didn’t return a tool list. Check Composio in BB.");
        return { matches };
      }
      const approved = session.definitions.find((d) => d.name === cmd.tool);
      if (!approved) throw new Notice(missing);
      // The remote service can change visibility or move a tool to another
      // resource without editing the BB connection. Reject that stale review.
      const { views: current } = await advertised(session.client, permit, signal);
      const definition = current.find((d) => d.name === cmd.tool);
      if (!active() || !definition || JSON.stringify(definition) !== JSON.stringify(approved))
        throw new Notice(changed);
      if (cmd.action === "open") {
        if (session.uri) throw new Notice(changed);
        const { uri } = definition;
        const result = await session.client.request("resources/read", { uri }, signal);
        await recheck(cmd, permit, session, signal);
        if (!active() || !Array.isArray(result.contents) || result.contents.length !== 1)
          throw new Notice(missing);
        const view = resource(result.contents[0], uri);
        if (!view) throw new Notice(missing);
        session.uri = uri;
        session.until = Math.min(session.deadline, now() + idleLimit);
        const callable = current.filter(
          (d) =>
            d.uri === uri &&
            d.appVisible &&
            session.definitions.some(
              (prev) => prev.name === d.name && JSON.stringify(prev) === JSON.stringify(d)
            )
        );
        return { ...view, callable, primary: definition, host: permit.url.hostname };
      }
      if (
        !session.uri ||
        session.uri !== definition.uri ||
        !definition.appVisible ||
        !object(cmd.args) ||
        !bounded(cmd.args, 16384) ||
        cmd.sequence !== session.sequence + 1
      )
        throw new Notice(changed);
      // Consume the sequence before I/O. A timeout must never replay a write.
      session.sequence++;
      session.until = Math.min(session.deadline, now() + idleLimit);
      const result = await session.client
        .request("tools/call", { name: cmd.tool, arguments: cmd.args }, signal)
        .catch((error: unknown) => {
          if (!(error instanceof InvalidToolInput)) throw error;
          return {
            isError: true,
            content: [{ type: "text", text: "Invalid arguments. Check the input schema." }],
          };
        });
      await recheck(cmd, permit, session, signal);
      if (!active() || !bounded(result, 256 * 1024) || !Array.isArray(result.content))
        throw new Notice(missing);
      session.until = Math.min(session.deadline, now() + idleLimit);
      if (!permit.gateway) return { result };
      const safe = result as Record<string, unknown>;
      return { result: {
        content: safe.content,
        ...(object(safe.structuredContent) && { structuredContent: safe.structuredContent }),
        ...(typeof safe.isError === "boolean" && { isError: safe.isError }),
      } };
    } catch (error) {
      drop(token);
      throw error;
    } finally {
      session.busy = false;
    }
  }

  return {
    expire,
    dispose() {
      disposed = true;
      for (const token of sessions.keys()) drop(token);
    },
    async handle(raw: unknown, signal: AbortSignal) {
      if (++running > 8) {
        running--;
        throw new Notice("Wait for another app request to finish.");
      }
      try {
        return await dispatch(raw, signal);
      } finally {
        running--;
      }
    },
  };
}

async function payload(req: Request) {
  if (
    !req.body ||
    req.headers.get("x-superpowers-action") !== "mcp-app" ||
    req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json" ||
    req.headers.has("content-encoding") ||
    Number(req.headers.get("content-length")) > 32768 ||
    (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin")
  )
    throw new Notice(unavailable);
  const reader = req.body.getReader();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 5000);
  const parts: Buffer[] = [];
  try {
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (timedOut || req.signal.aborted) throw new Notice(unavailable);
      if (chunk.done) break;
      if ((size += chunk.value.length) > 32768 || parts.length >= 1024) throw new Notice(unavailable);
      parts.push(Buffer.from(chunk.value));
    }
    return JSON.parse(Buffer.concat(parts).toString()) as unknown;
  } finally {
    clearTimeout(timeout);
    void reader.cancel().catch(() => {});
  }
}

export function registerApps(bb: BbPluginApi) {
  if (!bb.http?.route || !bb.http.experimental_caller || !bb.onDispose) return;
  const service = appService(bb.sdk, undefined, Date.now, gatewayTransport(() => bb.server.loopbackBaseUrl));
  const timer = setInterval(service.expire, 60000);
  timer.unref?.();
  bb.onDispose(() => {
    clearInterval(timer);
    service.dispose();
  });
  bb.http.route(
    "POST",
    appPath,
    async (c) => {
      const json = (body: unknown, status: number) =>
        new Response(JSON.stringify(body), {
          status,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      if (bb.http.experimental_caller(c).kind !== "owner") return json({ error: unavailable }, 403);
      const req = c.req.raw;
      let execution = false;
      try {
        const raw = await payload(req);
        execution = object(raw) && raw.action === "call";
        return json(
          await service.handle(
            raw,
            AbortSignal.any([req.signal, AbortSignal.timeout(execution || (object(raw) && raw.action === "search") ? 90000 : 30000)])
          ),
          200
        );
      } catch (error) {
        return json(
          {
            error: execution && error instanceof AccessChanged
              ? accessChangedAfterCall
              : execution
              ? "No confirmed result. Check the original service before trying again."
              : error instanceof Notice
                ? error.message
                : unavailable,
          },
          400
        );
      }
    },
    { auth: "local" }
  );
}
