import { describe, expect, it, vi } from "vitest";
import { appBridge, type Presentation, type Proposal } from "@/lib/mcp-apps/bridge";
import { appVersion, type Data } from "@/lib/mcp-apps/content";

const uri = "ui://reports/chart";
const tool = { uri, name: "chart", schema: { type: "object" } };
const ticket = { name: "chart", arguments: { range: 7 } };

function fixture(live = true) {
  const snapshot: Presentation = {
    uri,
    html: "<main>Chart</main>",
    input: { range: 3 },
    result: { content: [], structuredContent: { n: 14 } },
    ...(live ? { callable: [tool], primary: tool } : {}),
  };
  const sent: Data[] = [];
  const review = vi.fn<(item: Proposal, resolve: (result?: Data) => void) => void>();
  const resize = vi.fn();
  const ready = vi.fn();
  const bridge = appBridge({
    snapshot,
    context: () => ({ theme: "dark" }),
    post: (m) => sent.push(m),
    review,
    resize,
    ready,
  });
  const msg = (method: string, params: Data = {}, id?: number) =>
    bridge.receive({ jsonrpc: "2.0", method, params, id });
  const connect = () => {
    msg("ui/initialize", {}, 0);
    msg("ui/notifications/initialized");
  };
  return { msg, connect, bridge, review, sent, resize, ready };
}
describe("MCP app host bridge", () => {
  it("delivers input, structured output and view changes only after initialization", () => {
    const f = fixture();
    f.msg("tools/call", ticket, 1);
    f.msg("ui/notifications/initialized");
    expect(f.review).not.toHaveBeenCalled();
    expect(f.ready).not.toHaveBeenCalled();
    f.msg("ui/initialize", {}, 2);
    expect(f.sent.at(-1)).toMatchObject({
      id: 2,
      result: {
        protocolVersion: appVersion,
        hostCapabilities: { serverTools: { listChanged: false } },
        hostContext: { theme: "dark", displayMode: "inline", toolInfo: { tool: { name: "chart" } } },
      },
    });
    f.msg("ui/notifications/initialized");
    f.msg("ui/notifications/initialized");
    expect(f.ready).toHaveBeenCalledTimes(1);
    expect(f.sent.slice(-2)).toMatchObject([
      { method: "ui/notifications/tool-input", params: { arguments: { range: 3 } } },
      { method: "ui/notifications/tool-result", params: { structuredContent: { n: 14 } } },
    ]);
    f.bridge.deliver(ticket.arguments, { content: [{ type: "text", text: "Seven days" }] });
    expect(f.sent.at(-1)).toMatchObject({ params: { content: [{ text: "Seven days" }] } });
    f.bridge.update();
    expect(f.sent.at(-1)).toMatchObject({ method: "ui/notifications/host-context-changed" });
    for (const height of [0, 12, 400, 8500]) f.msg("ui/notifications/size-changed", { height });
    expect(f.resize.mock.calls).toEqual([[144], [400], [720]]);
  });

  it("sends each reviewed result once, refuses duplicate or overlapping requests and drops late replies", () => {
    const f = fixture();
    f.connect();
    f.msg("tools/call", ticket, 1);
    f.msg("tools/call", ticket, 2);
    expect(f.review).toHaveBeenCalledTimes(1);
    const [item, resolve] = f.review.mock.calls[0]!;
    expect(item).toEqual({ kind: "tool", name: "chart", args: { range: 7 } });
    expect(f.sent.at(-1)).toMatchObject({ id: 2, error: { code: -32000 } });
    resolve({ content: [] });
    resolve();
    expect(f.sent.at(-1)).toMatchObject({ id: 1, result: { content: [] } });
    f.msg("tools/call", ticket, 1);
    expect(f.sent.at(-1)).toMatchObject({ id: 1, error: { code: -32600 } });
    f.msg("tools/call", ticket, 3);
    f.bridge.dispose();
    f.review.mock.calls[1]![1]({ content: [] });
    f.msg("tools/call", ticket, 4);
    expect(f.review).toHaveBeenCalledTimes(2);
    expect(f.sent.at(-1)).toMatchObject({ method: "ui/resource-teardown" });
  });

  it("cannot turn an embedded view into a live session or read other resources", () => {
    const f = fixture(false);
    f.connect();
    expect(f.sent[0]).not.toHaveProperty("result.hostCapabilities.serverTools");
    f.msg("tools/list", {}, 1);
    expect(f.sent.at(-1)).toMatchObject({ result: { tools: [] } });
    f.msg("resources/read", { uri }, 2);
    expect(f.sent.at(-1)).toMatchObject({ result: { contents: [{ uri, text: "<main>Chart</main>" }] } });
    for (const [i, [method, params]] of (
      [
        ["resources/read", { uri: "ui://different" }],
        ["tools/call", ticket],
        ["ui/open-link", { url: "javascript:void(0)" }],
        ["ui/open-link", { url: "https://user@example.org" }],
        ["ui/message", { role: "assistant", content: [{ type: "text", text: "Hello" }] }],
        ["ui/message", { role: "user", content: [{ type: "text", text: "a".repeat(4100) }] }],
        ["sampling/createMessage", {}],
        ["ui/update-model-context", {}],
      ] as const
    ).entries()) {
      f.msg(method, params, i + 3);
      expect(f.sent.at(-1)).toMatchObject({ id: i + 3, error: { code: -32601 } });
    }
    expect(f.review).not.toHaveBeenCalled();
  });

  it("routes legacy prompts and modern links through review, never auto-approves either", () => {
    const f = fixture(false);
    f.bridge.receive({ type: "prompt", messageId: "a", payload: { prompt: "Review this" } });
    expect(f.review.mock.calls[0]![0]).toEqual({ kind: "message", text: "Review this" });
    f.review.mock.calls[0]![1]();
    expect(f.sent.at(-1)).toMatchObject({
      type: "ui-message-response",
      messageId: "a",
      payload: { error: "Declined" },
    });
    f.connect();
    f.msg("ui/open-link", { url: "https://example.org" }, 3);
    expect(f.review.mock.calls[1]![0]).toEqual({ kind: "link", url: "https://example.org/" });
    f.review.mock.calls[1]![1]({});
    expect(f.sent.at(-1)).toMatchObject({ id: 3, result: {} });
    f.bridge.receive({ type: "prompt", messageId: "b", payload: { prompt: "Ignored after handshake" } });
    expect(f.review).toHaveBeenCalledTimes(2);
  });
});
