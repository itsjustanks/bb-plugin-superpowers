import { appMime, appVersion, bounded, object, type AppTool, type Data, type Embedded } from "./content";

export type Proposal =
  | { kind: "tool"; name: string; args: Data }
  | { kind: "link"; url: string }
  | { kind: "message"; text: string };
export type Presentation = Embedded & { primary?: AppTool; callable?: AppTool[] };
type Options = {
  snapshot: Presentation;
  post: (message: Data) => void;
  review: (item: Proposal, resolve: (result?: Data) => void) => void;
  resize: (height: number) => void;
  context: () => Data;
  ready: () => void;
};
type Id = string | number;
const validId = (n: unknown): n is Id =>
  (typeof n === "number" && Number.isSafeInteger(n)) || (typeof n === "string" && n.length < 160);

function propose(method: string, params: Data, snapshot: Presentation): Proposal | null {
  if (
    method === "tools/call" &&
    typeof params.name === "string" &&
    snapshot.callable?.some((t) => t.name === params.name)
  ) {
    const args = params.arguments ?? {};
    if (object(args) && bounded(args, 16384)) return { kind: "tool", name: params.name, args };
  }
  if (method === "ui/open-link" && typeof params.url === "string" && params.url.length <= 2048) {
    try {
      const url = new URL(params.url);
      if (url.protocol === "https:" && !url.username && !url.password) return { kind: "link", url: url.href };
    } catch {
      /* invalid URL */
    }
  }
  if (
    method === "ui/message" &&
    params.role === "user" &&
    Array.isArray(params.content) &&
    params.content.every((x) => object(x) && x.type === "text" && typeof x.text === "string")
  ) {
    const text = params.content
      .map((x) => x.text)
      .join("\n")
      .trim();
    if (text && text.length <= 4096) return { kind: "message", text };
  }
  return null;
}

// One instance per mount. Only this bridge can receive an approval from
// the host UI. A view has no direct access to the BB SDK or the server lease.
export function appBridge({ snapshot, post, review, resize, context, ready }: Options) {
  let phase: "new" | "starting" | "ready" | "closed" = "new";
  let pending = false;
  const used = new Set<Id>();
  const send = (value: Data) => {
    if (phase !== "closed") post({ jsonrpc: "2.0", ...value });
  };
  const reply = (id: Id, result: Data) => send({ id, result });
  const reject = (id: Id, code = -32601) =>
    send({ id, error: { code, message: "This app request is unavailable." } });
  const notify = (method: string, params: Data) => send({ method, params });
  const toolInfo = snapshot.primary
    ? {
        toolInfo: {
          tool: {
            name: snapshot.primary.name,
            inputSchema: snapshot.primary.schema,
            _meta: { ui: { resourceUri: snapshot.uri } },
          },
        },
      }
    : {};
  let latest = { input: snapshot.input, result: snapshot.result };
  function deliver() {
    if (phase !== "ready") return;
    if (latest.input) notify("ui/notifications/tool-input", { arguments: latest.input });
    if (latest.result) notify("ui/notifications/tool-result", latest.result);
  }
  function height(value: unknown) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0)
      resize(Math.min(720, Math.max(144, Math.ceil(value))));
  }
  function request(proposal: Proposal | null, done: (r?: Data) => void) {
    if (pending || !proposal) return done();
    pending = true;
    let settled = false;
    review(proposal, (r) => {
      if (settled || phase === "closed") return;
      settled = true;
      pending = false;
      done(r);
    });
  }
  function legacy(m: Data) {
    if (phase !== "new" || !object(m.payload)) return;
    const p = m.payload;
    if (m.type === "ui-size-change") return height(p.height);
    const action =
      m.type === "prompt"
        ? propose("ui/message", { role: "user", content: [{ type: "text", text: p.prompt }] }, snapshot)
        : m.type === "link"
          ? propose("ui/open-link", { url: p.url }, snapshot)
          : m.type === "tool"
            ? propose("tools/call", { name: p.toolName, arguments: p.params }, snapshot)
            : null;
    if (action)
      request(action, (r) => {
        if (validId(m.messageId))
          post({
            type: "ui-message-response",
            messageId: m.messageId,
            payload: r ? { result: r } : { error: "Declined" },
          });
      });
  }
  return {
    receive(raw: unknown) {
      if (phase === "closed" || !object(raw) || !bounded(raw, 65536)) return;
      if (raw.jsonrpc !== "2.0") return legacy(raw);
      const { method, id } = raw;
      if (typeof method !== "string") return;
      const params = object(raw.params) ? raw.params : {};
      if (id === undefined) {
        if (method === "ui/notifications/initialized" && phase === "starting") {
          phase = "ready";
          ready();
          deliver();
        } else if (phase === "ready" && method === "ui/notifications/size-changed") height(params.height);
        return;
      }
      if (!validId(id)) return;
      if (method === "ping") return reply(id, {});
      if (method === "ui/initialize" && phase === "new") {
        phase = "starting";
        return reply(id, {
          protocolVersion: appVersion,
          hostInfo: { name: "BB Superpowers", version: "0.8.0" },
          hostCapabilities: {
            openLinks: {},
            message: { text: {} },
            sandbox: { csp: {}, permissions: {} },
            ...((snapshot.callable?.length ?? 0) > 0 ? { serverTools: { listChanged: false } } : {}),
            serverResources: { listChanged: false },
          },
          hostContext: { ...context(), ...toolInfo, displayMode: "inline", availableDisplayModes: ["inline"] },
        });
      }
      if (phase !== "ready") return reject(id);
      if (method === "ui/request-display-mode") return reply(id, { mode: "inline" });
      if (method === "tools/list")
        return reply(id, {
          tools: (snapshot.callable ?? []).map((tool) => ({
            name: tool.name,
            inputSchema: tool.schema,
            _meta: { ui: { resourceUri: tool.uri } },
          })),
        });
      if (method === "resources/list")
        return reply(id, { resources: [{ uri: snapshot.uri, name: "Current view", mimeType: appMime }] });
      if (method === "resources/read" && params.uri === snapshot.uri)
        return reply(id, { contents: [{ uri: snapshot.uri, mimeType: appMime, text: snapshot.html }] });
      if (used.has(id) || used.size >= 256) return reject(id, -32600);
      used.add(id);
      const proposal = propose(method, params, snapshot);
      if (!proposal) return reject(id);
      request(proposal, (r) => (r ? reply(id, r) : reject(id, -32000)));
    },
    deliver(input: Data, result: Data) {
      latest = { input, result };
      deliver();
    },
    update() {
      if (phase === "ready") notify("ui/notifications/host-context-changed", context());
    },
    dispose() {
      if (phase === "ready") send({ method: "ui/resource-teardown", id: "host-close", params: {} });
      phase = "closed";
    },
  };
}
