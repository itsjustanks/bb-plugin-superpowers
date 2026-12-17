import { describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { appService, registerApps } from "@/lib/mcp-apps/server";
import { appMime, parseBlock, resource, type Data } from "@/lib/mcp-apps/content";
import { InvalidToolInput, publicEndpoint, publicIp, replyReader, type Wire } from "@/lib/mcp-apps/transport";

const rpcReply = (body: string, id: number, stream: boolean, final: boolean) =>
  replyReader(id, stream)(new TextEncoder().encode(body), final);
const target = { threadId: "chat", projectId: "workspace", connection: "charts" };
const uri = "ui://reports/chart";
const html = "<main>Chart</main>";
const open = { action: "open", ...target, tool: "preview" };
const call = { action: "call", ...target, tool: "refresh", args: { range: 10 }, sequence: 1 };
const resourceData = { mimeType: appMime, uri, text: html };
const descriptor = (name: string, visibility = ["app"], resourceUri = uri) => ({
  name,
  inputSchema: { type: "object" },
  _meta: { ui: { visibility, resourceUri } },
});

function demo() {
  const server = {
    id: "one",
    slug: "charts",
    connection: "charts",
    updatedAt: 1,
    name: "Charts",
    url: "https://chart.example.org/mcp",
    homeProjectId: "workspace",
    headerNames: [] as string[],
    signIn: null as null | object,
    on: true,
  };
  const row = {
    id: "chat",
    projectId: "workspace",
    visibility: "visible",
    archivedAt: null as null | number,
    deletedAt: null,
  };
  const defs = [
    descriptor("preview", ["model"]),
    descriptor("refresh"),
    descriptor("disabled"),
    descriptor("other", ["app"], "ui://other"),
    { name: "old", _meta: { "ui/resourceUri": uri }, inputSchema: { type: "object" } },
  ];
  const tools = defs.map(({ name }) => ({ tool: name, connection: "charts", enabled: name !== "disabled" }));
  const sdk = {
    threads: { list: async () => [row] },
    plugins: {
      callRpc: vi.fn(async ({ method, outputSchema }) =>
        outputSchema.parse(
          method === "access.thread"
            ? { threadId: "chat", projectId: "workspace", connections: [server] }
            : method === "connections.list"
              ? { connections: [server] }
              : { tools, failed: [] }
        )
      ),
    },
  };
  const sent: string[] = [];
  const answers = { invalid: false };
  const exchange: Wire = async (url, body, headers, id, _signal, endSession) => {
    if (endSession) {
      sent.push("end-session");
      expect(body).toBe("");
      expect(headers["MCP-Session-Id"]).toBe("opaque");
      return { result: {} };
    }
    expect(url.href).toBe(server.url);
    expect(headers).not.toHaveProperty("Authorization");
    const { method, params } = JSON.parse(body);
    sent.push(method);
    if (method === "initialize") {
      expect(params.capabilities.extensions["io.modelcontextprotocol/ui"].mimeTypes).toEqual([appMime]);
      return { result: { protocolVersion: "2025-11-25" }, session: "opaque" };
    }
    expect(headers["MCP-Session-Id"]).toBe("opaque");
    expect(headers["MCP-Protocol-Version"]).toBe("2025-11-25");
    if (method === "notifications/initialized") expect(id).toBeNull();
    if (method === "tools/list")
      return {
        result: params.cursor ? { tools: defs.slice(2) } : { tools: defs.slice(0, 2), nextCursor: "next" },
      };
    if (method === "resources/read") {
      expect(params).toEqual({ uri: expect.stringMatching(/^ui:\/\//) });
      return { result: { contents: [resourceData] } };
    }
    if (method === "tools/call") {
      if (answers.invalid) throw new InvalidToolInput();
      expect(params).toEqual({ name: "refresh", arguments: { range: 10 } });
      return { result: { content: [{ type: "text", text: "OK" }] } };
    }
    return { result: {} };
  };
  const signal = new AbortController();
  let now = 100;
  const service = appService(sdk as unknown as BbPluginApi["sdk"], exchange, () => now);
  const use = async (input: Data) => (await service.handle(input, signal.signal)) as Data;
  const discover = () => use({ action: "discover", ...target });
  const start = async () => {
    const { token } = await discover();
    const view = await use({ ...open, token });
    return { token, view };
  };
  return {
    server,
    tools,
    row,
    defs,
    sent,
    signal,
    use,
    start,
    service,
    discover,
    answers,
    later: (ms = 600001) => {
      now += ms;
    },
  };
}

describe("Chat-scoped MCP Apps", () => {
  it("negotiates once, reads only on open, hides model-only and disabled actions, and does not replay", async () => {
    const t = demo();
    const { token, apps } = await t.discover();
    expect(apps).toEqual(["preview", "refresh", "other", "old"]);
    expect(t.sent).toEqual(["initialize", "notifications/initialized", "tools/list", "tools/list"]);
    const view = await t.use({ ...open, token });
    expect(view).toMatchObject({
      uri,
      html,
      host: "chart.example.org",
      callable: [{ name: "refresh" }, { name: "old" }],
    });
    expect(JSON.stringify(view)).not.toContain("opaque");
    const results = await Promise.allSettled([t.use({ ...call, token }), t.use({ ...call, token })]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    await expect(t.use({ ...call, token })).rejects.toThrow();
    expect(t.sent.filter((v) => v === "tools/call")).toHaveLength(1);
  });
  it.each(["preview", "disabled", "other", "invented"])("rejects a frame call to %s", async (tool) => {
    const t = demo(),
      { token } = await t.start();
    await expect(t.use({ ...call, token, tool })).rejects.toThrow();
    expect(t.sent).not.toContain("tools/call");
  });
  it.each([
    "thread",
    "project",
    "connection",
    "archive",
    "off",
    "revised",
    "disabled",
    "expiry",
    "shutdown",
    "cancel",
    "close",
    "auth",
  ])("rejects stale authority after %s", async (change) => {
    const t = demo(),
      { token } = await t.start();
    const cmd = { ...call, token };
    if (change === "thread") cmd.threadId = "other";
    if (change === "project") cmd.projectId = "other";
    if (change === "connection") cmd.connection = "other";
    if (change === "archive") t.row.archivedAt = 1;
    if (change === "off") t.server.on = false;
    if (change === "revised") t.server.updatedAt++;
    if (change === "disabled") t.tools[1]!.enabled = false;
    if (change === "expiry") t.later();
    if (change === "shutdown") t.service.dispose();
    if (change === "cancel") t.signal.abort();
    if (change === "close") await t.use({ ...target, action: "close", token });
    if (change === "auth") t.server.signIn = {};
    await expect(t.use(cmd)).rejects.toThrow();
    expect(t.sent).not.toContain("tools/call");
  });
  it("keeps review open for correctable argument errors, then closes the session exactly once", async () => {
    const t = demo(),
      { token } = await t.start();
    t.answers.invalid = true;
    const invalid = await t.use({ ...call, token });
    expect(invalid.result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: expect.stringContaining("Invalid") }],
    });
    t.answers.invalid = false;
    const next = await t.use({ ...call, sequence: 2, token });
    expect(next.result).toMatchObject({ content: [{ text: "OK" }] });
    await t.use({ ...target, action: "close", token });
    t.service.dispose();
    expect(t.sent.filter((x) => x === "end-session")).toHaveLength(1);
  });
  it("extends the idle timeout only for activity in this session", async () => {
    const t = demo(),
      first = await t.start(),
      second = await t.start();
    t.later(580000);
    await t.use({ ...call, token: first.token });
    t.later(21000);
    t.service.expire();
    await expect(t.use({ ...call, token: second.token })).rejects.toThrow();
    const active = await t.use({ ...call, token: first.token, sequence: 2 });
    expect(active.result).toMatchObject({ content: [{ text: "OK" }] });
    t.service.dispose();
  });
  it("declines authenticated servers and foreign homes before discovery", async () => {
    const t = demo();
    t.server.headerNames = ["X-Token"];
    await expect(t.discover()).rejects.toThrow("sign-in");
    t.server.headerNames = [];
    t.server.homeProjectId = "other";
    await expect(t.discover()).rejects.toThrow();
    expect(t.sent).toEqual([]);
  });
  it("will not read a different UI or an unlisted name", async () => {
    const t = demo();
    (t.defs[0]! as ReturnType<typeof descriptor>)._meta.ui.resourceUri = "ui://different";
    await expect(t.start()).rejects.toThrow("supported view");
    const { token } = await t.discover();
    await expect(t.use({ ...open, token, tool: "new" })).rejects.toThrow();
  });
  it.each(["uri", "visibility", "schema"])(
    "revokes the view when a tool changes %s without editing BB",
    async (key) => {
      const t = demo(),
        { token } = await t.start();
      const next = descriptor(
        "refresh",
        key === "visibility" ? ["model"] : ["app"],
        key === "uri" ? "ui://other" : uri
      );
      if (key === "schema") next.inputSchema.type = "string";
      t.defs[1] = next;
      await expect(t.use({ ...call, token })).rejects.toThrow();
      expect(t.sent).not.toContain("tools/call");
    }
  );
  it("accepts only strict owner requests and cleans up on disposal", async () => {
    let dispose!: () => void;
    let handler!: (c: unknown) => Promise<Response>;
    let kind = "plugin";
    const sdk = { threads: { list: vi.fn() } };
    registerApps({
      sdk,
      http: {
        route: (_: string, __: string, h: typeof handler, opts: unknown) => {
          handler = h;
          expect(opts).toEqual({ auth: "local" });
        },
        experimental_caller: () => ({ kind }),
      },
      onDispose: (f: () => void) => {
        dispose = f;
      },
    } as unknown as BbPluginApi);
    try {
      const post = async (headers: Record<string, string>) =>
        handler({
          req: {
            raw: new Request("https://example.com", {
              method: "POST",
              headers: { "Content-Type": "application/json", ...headers },
              body: JSON.stringify({ ...target, action: "discover", url: "https://example.com" }),
            }),
          },
        });
      const custom = { "X-Superpowers-Action": "mcp-app" };
      expect((await post(custom)).status).toBe(403);
      kind = "owner";
      expect((await post({})).status).toBe(400);
      expect((await post({ ...custom, "Sec-Fetch-Site": "cross-site" })).status).toBe(400);
      expect((await post(custom)).status).toBe(400);
      expect(sdk.threads.list).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });
});
describe("MCP content and wire format", () => {
  it("parses self-contained UI resources but never binds a pasted result to a live server", () => {
    expect(parseBlock(JSON.stringify({ server: "charts", tool: "preview", arguments: { count: 3 } }))).toEqual({
      connection: "charts",
      tool: "preview",
      input: { count: 3 },
    });
    const item = { type: "resource", resource: resourceData };
    const parsed = parseBlock(
      JSON.stringify({ content: [item], server: "charts", tool: "preview", structuredContent: { n: 2 } })
    );
    expect(parsed).toMatchObject({ uri, html, result: { content: [], structuredContent: { n: 2 } } });
    expect(parsed).not.toHaveProperty("connection");
    expect(parseBlock(JSON.stringify({ content: [item, item] }))).toBeNull();
    expect(
      parseBlock(JSON.stringify({ server: "charts", tool: "preview", url: "https://elsewhere" }))
    ).toBeNull();
    expect(resource({ ...resourceData, uri: "https://elsewhere" })).toBeNull();
    expect(resource({ ...resourceData, mimeType: "text/uri-list" })).toBeNull();
    expect(resource({ ...resourceData, text: "x".repeat(1048577) })).toBeNull();
    expect(resource({ uri, mimeType: "text/html", blob: btoa(html) })).toEqual({ uri, html });
  });
  it("allows message-supplied chart data and strips metadata without ever binding embedded HTML to tools", () => {
    const where = { server: "charts", tool: "report" };
    const content = [{ type: "text", text: "Friday", _meta: { note: "private" } }];
    const toolResult = { content, structuredContent: { n: 3 }, _meta: { note: "private" } };
    const decoded = parseBlock(JSON.stringify({ ...where, toolResult }));
    expect(decoded).toEqual({
      connection: "charts",
      tool: "report",
      result: { content: [{ type: "text", text: "Friday" }], structuredContent: { n: 3 } },
    });
    expect(JSON.stringify(decoded)).not.toContain("private");
    const embedded = { content: [{ type: "resource", resource: resourceData }] };
    expect(parseBlock(JSON.stringify({ ...where, toolResult: embedded }))).not.toHaveProperty("connection");
    expect(parseBlock(JSON.stringify({ ...where, toolResult: { content: [{ type: "image" }] } }))).toBeNull();
    expect(
      parseBlock(JSON.stringify({ ...where, toolResult: { structuredContent: { n: "a".repeat(140000) } } }))
    ).toBeNull();
  });
  it("matches JSON and SSE replies by id and rejects mismatched terminal frames", () => {
    const frame = JSON.stringify({ jsonrpc: "2.0", id: 3, result: { ok: true } });
    expect(rpcReply(frame, 3, false, true)).toEqual({ ok: true });
    expect(rpcReply("event: message\r\ndata: " + frame + "\r\n\r\n", 3, true, false)).toEqual({ ok: true });
    expect(rpcReply("data: " + frame, 3, true, false)).toBeUndefined();
    expect(() => rpcReply(frame, 2, false, true)).toThrow();
    expect(() => rpcReply('{"jsonrpc":"2.0","id":3,"error":{"code":-32602}}', 3, false, true)).toThrow(
      InvalidToolInput
    );
    expect(() => rpcReply('{"jsonrpc":"2.0","id":3,"error":{}}', 3, false, true)).toThrow();
  });
  it("finishes on a split event boundary before the server closes", () => {
    const read = replyReader(3, true);
    const message = JSON.stringify({ jsonrpc: "2.0", id: 3, result: { title: "Hello 👋" } });
    const stream = new TextEncoder().encode(
      ':keepalive\r\n\r\ndata: {"jsonrpc":"2.0","method":"ping"}\n\ndata: ' + message + "\r\n\r\n"
    );
    for (const byte of stream.slice(0, -1)) expect(read(Uint8Array.of(byte))).toBeUndefined();
    expect(read(stream.slice(-1))).toEqual({ title: "Hello 👋" });
    expect(() => replyReader(3, true)(new Uint8Array(2097153))).toThrow();
  });
  it("accepts public HTTPS with no credentials, private addresses, alternate ports or parameters", () => {
    expect(publicEndpoint("https://charts.example.org/mcp").hostname).toBe("charts.example.org");
    for (const host of [
      "http://charts.example.org",
      "https://private.local",
      "https://localhost",
      "https://127.1",
      "https://[::1]",
      "https://charts.example.org:8080",
      "https://charts.example.org/?key=test",
      "https://id@example.org",
    ])
      expect(() => publicEndpoint(host)).toThrow();
    for (const ip of [
      "::1",
      "not an IP",
      "0.0.0.0",
      "10.0.0.1",
      "127.0.0.1",
      "169.254.0.1",
      "192.168.1.1",
      "172.16.0.1",
      "172.31.255.255",
      "100.64.0.1",
      "198.18.1.1",
      "192.0.2.1",
      "224.0.0.1",
    ])
      expect(publicIp(ip)).toBe(false);
    expect(publicIp("1.1.1.1")).toBe(true);
  });
});
