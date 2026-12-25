import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { appService } from "@/lib/mcp-apps/server";
import { gatewayLifetime, gatewayTransport } from "@/lib/mcp-apps/gateway";
import { searchArgs, searchMatches, searchTool } from "@/lib/mcp-apps/composio";
import { type Data, appMime } from "@/lib/mcp-apps/content";

const scope = { threadId: "thr_demo", projectId: "project", connection: "design_team" };
const uri = "ui://example/chart";
const token = "synthetic-credential-for-thread";
const endpoint = "/api/v1/plugins/bb--mcp-gateway";
const query = "Find an email draft";
const root = "https://connect.composio.dev/mcp";
const definition = {
  name: "chart",
  inputSchema: { type: "object" },
  _meta: { ui: { resourceUri: uri } },
};
const search = {
  name: searchTool,
  inputSchema: { type: "object", properties: { queries: { type: "array" }, session: { type: "object" } } },
};
const found = {
  successful: true,
  data: {
    results: [{ primary_tool_slugs: ["MAIL_DRAFTS"], related_tool_slugs: ["MAIL_DRAFTS", "<junk>"] }],
    tool_schemas: {
      MAIL_DRAFTS: {
        tool_slug: "MAIL_DRAFTS", toolkit: "mail", description: "private-untrusted",
        input_schema: { required: ["folder"], properties: { folder: { default: "private-default" } } },
      },
    },
    toolkit_connection_statuses: [{ toolkit: "MAIL", has_active_connection: true, accounts: ["private-account"] }],
    session_id: "private-session",
  },
};
const matches = [{ name: "MAIL_DRAFTS", toolkit: "mail", connected: true, required: ["folder"] }];
const dispose: (() => void)[] = [];
afterEach(() => {
  for (const f of dispose.splice(0).reverse()) f();
});

async function setup(composio = false) {
  const server = {
    id: "gateway-config", slug: scope.connection, connection: scope.connection, homeProjectId: null,
    url: composio ? root : "https://app.example.org/mcp", on: true, updatedAt: 2,
    headerNames: ["X-Service-Auth"], signedIn: false, signIn: null as null | Data,
  };
  const state = {
    malformedGrant: {} as Data, code: 200, enabled: true, archived: false,
    mode: "normal", defs: [composio ? search : definition] as Data[],
    onRequest: (_method: string) => {},
  };
  const calls: { path: string; token?: string; method: string; params: Data }[] = [];
  const cli: Data[] = [];
  let origin = "";
  const local = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const data = body && JSON.parse(body);
    if (req.url === endpoint + "/cli") {
      cli.push({ ...data, header: req.headers["x-bb-mcp-token"] });
      const grant = {
        header: "x-bb-mcp-token", threadId: scope.threadId, token, ttlMs: 660000, url: origin + endpoint + "/http/mcp",
        ...state.malformedGrant,
      };
      res.writeHead(state.code, { "content-type": "application/json", location: origin + "/other" });
      res.end(JSON.stringify({ exitCode: 0, stdout: JSON.stringify(grant) }));
      return;
    }
    const method = data?.method || req.method;
    calls.push({ path: req.url!, method, token: req.headers["x-bb-mcp-token"] as string, params: data?.params });
    state.onRequest(method);
    if (method === "DELETE" || method === "notifications/initialized") {
      res.writeHead(202);
      return res.end();
    }
    if (state.mode === "redirect") {
      res.writeHead(307, { location: origin + "/elsewhere" });
      return res.end();
    }
    const result = method === "initialize" ? { protocolVersion: "2025-11-25" }
      : method === "tools/list" ? { tools: state.enabled ? state.defs : [] }
      : method === "resources/read" ? { contents: [{ uri, mimeType: appMime, text: "<main>Live</main>" }] }
      : composio ? { content: [{ type: "text", text: JSON.stringify(found) }] }
      : { content: [{ type: "text", text: "Updated" }], _meta: { internal: "private-metadata" }, extra: "private" };
    res.writeHead(200, { "Content-Type": "text/event-stream", "Mcp-Session-Id": "session-id" });
    res.end("event: message\r\ndata: " + JSON.stringify({ jsonrpc: "2.0", id: data.id, result }) + "\r\n\r\n");
  });
  await new Promise<void>((resolve) => local.listen(0, "127.0.0.1", resolve));
  dispose.push(() => { local.close(); local.closeAllConnections(); });
  const address = local.address();
  if (!address || typeof address === "string") throw new Error();
  origin = "http://127.0.0.1:" + address.port;
  const sdk = {
    threads: { list: async () => [{
      id: scope.threadId, projectId: scope.projectId, visibility: "visible", deletedAt: null,
      archivedAt: state.archived ? 5 : null,
    }] },
    plugins: {
      callRpc: async ({ method, outputSchema }: { method: string; outputSchema: { parse: (d: unknown) => unknown } }) =>
        outputSchema.parse(method === "tools.list" ? (() => { throw new Error("Unrelated server stalled"); })() :
          method === "access.thread" ? { ...scope, connections: [server] }
          : method === "connections.list" ? { connections: [server] }
          : { tools: state.defs.map(d => ({ connection: server.slug, tool: d.name, enabled: state.enabled })), failed: [] }),
    },
  };
  const direct = vi.fn(async (): Promise<never> => { throw new Error("No direct calls"); });
  let now = 100;
  const service = appService(sdk as unknown as BbPluginApi["sdk"], direct, () => now, gatewayTransport(() => origin));
  dispose.push(() => service.dispose());
  const handle = async (data: Data) => await service.handle({ ...scope, ...data }, AbortSignal.timeout(4000)) as Data;
  const discover = () => handle({ action: "discover" });
  const open = (token: unknown) => handle({ action: "open", token, tool: "chart" });
  const run = (token: unknown) => handle({ action: "call", sequence: 1, token, tool: "chart", args: { day: 1 } });
  const find = (token: unknown, extra: Data = {}) =>
    handle({ action: "search", sequence: 1, tool: searchTool, token, query, ...extra });
  return { origin, server, calls, cli, state, direct, discover, open, run, find, handle, expire: service.expire, advance: (ms: number) => now += ms };
}

describe("BB Gateway app sessions", () => {
  it.each(["header", "oauth"])("reads and runs only via a BB %s connection", async (kind) => {
    const t = await setup();
    if (kind === "oauth") {
      t.server.headerNames = [];
      t.server.signIn = { signedInAt: 10, needsMoreAccess: false, issuer: "issuer", scope: null };
      t.server.signedIn = true;
    }
    const list = await t.discover();
    expect(list).toMatchObject({ apps: ["chart"], viaGateway: true, composio: false });
    expect(t.cli).toEqual([{ threadId: scope.threadId, argv: ["token", "--thread", scope.threadId, "--ttl", "11m", "--json"] }]);
    expect(t.calls.map(c => c.method)).toEqual(["initialize", "notifications/initialized", "tools/list"]);
    const view = await t.open(list.token);
    expect(view.html).toBe("<main>Live</main>");
    const answer = await t.run(list.token);
    expect(answer.result).toEqual({ content: [{ type: "text", text: "Updated" }] });
    expect(JSON.stringify([list, view, answer])).not.toMatch(/synthetic-credential|session-id|private|X-Service-Auth/);
    await t.handle({ action: "close", token: list.token });
    await vi.waitFor(() => expect(t.calls.at(-1)?.method).toBe("DELETE"));
    expect(t.calls.every(c => c.path === endpoint + "/http/mcp?connection=design_team" && c.token === token)).toBe(true);
    expect(t.calls.filter(c => c.method === "tools/call")).toHaveLength(1);
    expect(t.direct).not.toHaveBeenCalled();
  });

  it.each(["project", "thread", "off", "archived", "sign-in", "needs consent"])("rejects %s before token issuance", async (reason) => {
    const t = await setup();
    if (reason === "off") t.server.on = false;
    if (reason === "archived") t.state.archived = true;
    if (reason === "sign-in") t.server.signedIn = true;
    if (reason === "needs consent") {
      t.server.signedIn = true;
      t.server.signIn = { signedInAt: 1, needsMoreAccess: true, issuer: "issuer", scope: null };
    }
    await expect(t.handle({ action: "discover", ...(reason === "thread" ? { threadId: "other" } :
      reason === "project" ? { projectId: "other" } : {}) })).rejects.toThrow();
    expect(t.cli).toHaveLength(0);
    expect(t.direct).not.toHaveBeenCalled();
  });

  it.each([{ url: "http://example.org/mcp" }, { threadId: "other" }, { header: "authorization" },
    { ttlMs: 86400000 }, { token: "" }, { token: "never-in-a-header\r\n" }])("rejects altered gateway grants %#", async (fields) => {
    const t = await setup();
    t.state.malformedGrant = fields;
    await expect(t.discover()).rejects.toThrow("BB Gateway");
    expect(t.calls).toHaveLength(0);
    expect(t.direct).not.toHaveBeenCalled();
  });

  it.each(["http://localhost:8765", "https://example.org", "http://127.0.0.1:9000/path", "http://user@127.0.0.1:8080"])
    ("requires BB's exact numerical loopback origin %s", async (origin) => {
      await expect(gatewayTransport(() => origin)(scope, AbortSignal.timeout(200))).rejects.toThrow();
    });

  it.each(["issuer", "mcp"])("does not follow a redirect from %s or retry without authentication", async (part) => {
    const t = await setup();
    if (part === "issuer") t.state.code = 302;
    else t.state.mode = "redirect";
    await expect(t.discover()).rejects.toThrow();
    expect(t.calls).toHaveLength(part === "issuer" ? 0 : 1);
    expect(t.direct).not.toHaveBeenCalled();
  });

  it.each(["off", "headers", "permission", "archived", "expired", "newest"])("refuses a stale %s grant", async (reason) => {
    const t = await setup();
    const { token } = await t.discover();
    await t.open(token);
    if (reason === "off") t.server.on = false;
    if (reason === "headers") t.server.headerNames = [];
    if (reason === "permission") t.state.enabled = false;
    if (reason === "archived") t.state.archived = true;
    if (reason === "expired") t.advance(gatewayLifetime);
    if (reason === "newest") t.server.updatedAt++;
    await expect(t.run(token)).rejects.toThrow();
    expect(t.calls.filter(c => c.method === "tools/call")).toHaveLength(0);
  });

  it("allows a reviewed call to finish across an idle sweep while there is token lifetime left", async () => {
    const t = await setup();
    const { token } = await t.discover();
    await t.open(token);
    t.advance(gatewayLifetime - 40_000);
    t.state.onRequest = method => {
      if (method === "tools/call") { t.advance(45_000); t.expire(); }
    };
    expect(await t.run(token)).toHaveProperty("result");
    await expect(t.run(token)).rejects.toThrow();
    expect(t.calls.filter(c => c.method === "tools/call")).toHaveLength(1);
  });

  it("admits no write without time to confirm it", async () => {
    const t = await setup();
    const { token } = await t.discover();
    await t.open(token);
    t.advance(gatewayLifetime - 25_000);
    await expect(t.run(token)).rejects.toThrow();
    expect(t.calls.some(c => c.method === "tools/call")).toBe(false);
  });

  it.each(["sign in", "disabled"])("withholds results after %s changes at dispatch", async reason => {
    const t = await setup();
    t.server.signedIn = true;
    t.server.signIn = { signedInAt: 1, needsMoreAccess: false, issuer: "account", scope: null };
    const { token } = await t.discover();
    await t.open(token);
    t.state.onRequest = method => {
      if (method !== "tools/call") return;
      if (reason === "sign in") t.server.signIn!.signedInAt = 2;
      else t.state.enabled = false;
    };
    await expect(t.run(token)).rejects.toThrow(/action may have run/);
    await expect(t.run(token)).rejects.toThrow();
    expect(t.calls.filter(c => c.method === "tools/call")).toHaveLength(1);
  });

  it("withholds the result if access changes during a call and never repeats it", async () => {
    const t = await setup();
    const { token } = await t.discover();
    await t.open(token);
    t.state.onRequest = (method) => { if (method === "tools/call") t.server.on = false; };
    await expect(t.run(token)).rejects.toThrow();
    t.server.on = true;
    await expect(t.run(token)).rejects.toThrow();
    expect(t.calls.filter(c => c.method === "tools/call")).toHaveLength(1);
  });
});

describe("Composio tool finder", () => {
  it("searches on the selected connection only, once per review, and projects a minimal result", async () => {
    const t = await setup(true);
    const view = await t.discover();
    expect(view).toMatchObject({ apps: [], composio: true, viaGateway: true });
    expect(t.calls.some(c => c.method === "tools/call")).toBe(false);
    expect(await t.find(view.token)).toEqual({ matches });
    expect(t.calls.find(c => c.method === "tools/call")?.params).toEqual({ name: searchTool, arguments: searchArgs(query) });
    await expect(t.find(view.token)).rejects.toThrow();
    expect(t.calls.filter(c => c.method === "tools/call")).toHaveLength(1);
    expect(t.calls.some(c => c.method === "resources/read")).toBe(false);
  });

  it.each(["other host", "visibility", "disabled", "schema", "real app"])("does not invent a finder for %s", async (reason) => {
    const t = await setup(true);
    if (reason === "other host") t.server.url = "https://connect.composio.dev.example.com/mcp";
    if (reason === "visibility") t.state.defs = [{ ...search, _meta: { ui: { visibility: ["model"] } } }];
    if (reason === "disabled") t.state.enabled = false;
    if (reason === "schema") t.state.defs = [{ ...search, inputSchema: {} }];
    if (reason === "real app") t.state.defs = [{ ...search, _meta: definition._meta }];
    expect((await t.discover()).composio).toBeFalsy();
  });

  it.each([{ query: "" }, { query: "x".repeat(241) }, { tool: "COMPOSIO_MULTI_EXECUTE_TOOL" },
    { args: { extra: true } }, { connection: "other" }])("refuses a forged search %#", async (extra) => {
    const t = await setup(true);
    const view = await t.discover();
    await expect(t.find(view.token, extra)).rejects.toThrow();
    expect(t.calls.some(c => c.method === "tools/call")).toBe(false);
  });

  it("never exposes the search action to an app or executes arbitrary arguments", async () => {
    const t = await setup(true);
    const view = await t.discover();
    await expect(t.handle({ action: "call", token: view.token, tool: searchTool, args: {}, sequence: 1 })).rejects.toThrow();
    expect(t.calls.some(c => c.method === "tools/call")).toBe(false);
  });

  it("reads a structured response without storing account metadata", () => {
    expect(searchMatches({ structuredContent: found })).toEqual(matches);
    expect(searchMatches({ isError: true, structuredContent: found })).toBeNull();
    expect(searchMatches({ content: [{ type: "text", text: "bad JSON" }] })).toBeNull();
  });
});
