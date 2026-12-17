// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import plugin from "../app";
import { AppFence, LinkedApp } from "@/components/mcp-apps";

const message = { id: "m", threadId: "chat", projectId: "proj", turnId: "turn" };
const sample = { uri: "ui://demo/plan", mimeType: "text/html", text: "<div>Widget</div>" };
const example = {
  message,
  language: "mcp-ui",
  index: 0,
  status: "closed" as const,
  code: JSON.stringify({ resource: sample }),
  Original: () => <span>Fallback</span>,
};
const primary = { name: "chart", uri: sample.uri, schema: { type: "object" } };
const select = (text: string) => fireEvent.click(screen.getByRole("button", { name: text }));
const send = (from: Window, data: unknown, origin = "null") =>
  fireEvent(window, new MessageEvent("message", { source: from, data, origin }));
function rpc(from: Window, method: string, id?: number, params = {}) {
  send(from, { type: "app", data: { jsonrpc: "2.0", id, method, params } });
}
function init() {
  const frame = screen.getByTitle("Interactive MCP app") as HTMLIFrameElement;
  const origin = frame.contentWindow!;
  const post = vi.spyOn(origin, "postMessage");
  send(window, { type: "ready" });
  send(origin, { type: "ready" }, "https://example.org");
  expect(post).not.toHaveBeenCalled();
  send(origin, { type: "ready" });
  expect(post).toHaveBeenCalledTimes(1);
  send(origin, { type: "loaded" });
  rpc(origin, "ui/initialize", 1);
  rpc(origin, "ui/notifications/initialized");
  return origin;
}
function server() {
  const calls: string[] = [];
  const fake = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe("/api/v1/plugins/superpowers/http/mcp-apps");
    const { action } = JSON.parse(String(init.body));
    calls.push(action);
    const body =
      action === "discover"
        ? { apps: ["chart"], token: "1".repeat(64), host: "example.org" }
        : action === "open"
          ? { primary, html: sample.text, uri: sample.uri, callable: [primary] }
          : { result: { content: [{ type: "text", text: "Confirmed" }] } };
    return { ok: true, json: async () => body };
  });
  vi.stubGlobal("fetch", fake);
  return calls;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    callback();
    return 3;
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("registers only app-specific Markdown renderers and keeps partial or invalid source readable", async () => {
  const pluginApp = await loadPluginApp(plugin);
  const fence = pluginApp.codeFenceRenderers.find((f) => f.id === "mcp-apps")!;
  expect(fence.languages).toEqual(["mcp-app", "mcp-ui"]);
  expect(pluginApp.messageDirectives.some((x) => x.id === "mcp-app")).toBe(true);
  const view = render(<AppFence {...example} status="streaming" />);
  expect(screen.getByText("Fallback")).toBeTruthy();
  view.rerender(<AppFence {...example} code="bad" />);
  expect(screen.getByText("Fallback")).toBeTruthy();
  view.rerender(<AppFence {...example} />);
  expect(screen.queryByTitle("Interactive MCP app")).toBeNull();
  expect(screen.getByText("Open preview")).toBeTruthy();
});

it("requires a new click after a fence or chat changes and ignores messages from previous frames", () => {
  const calls = server();
  const view = render(<AppFence {...example} />);
  select("Open preview");
  expect(screen.getByTitle("Interactive MCP app").getAttribute("sandbox")).toEqual("allow-scripts");
  const prior = init();
  rpc(prior, "tools/call", 2, { name: "chart", arguments: {} });
  expect(screen.queryByText("Run once")).toBeNull();
  const next = { ...example, code: JSON.stringify({ ...sample, text: "Updated" }) };
  view.rerender(<AppFence {...next} />);
  expect(screen.queryByTitle("Interactive MCP app")).toBeNull();
  select("Open preview");
  const current = init();
  rpc(prior, "ui/open-link", 3, { url: "https://example.org" });
  expect(screen.queryByText("Open in browser")).toBeNull();
  rpc(current, "ui/open-link", 4, { url: "https://example.org" });
  expect(screen.getByRole("link").getAttribute("rel")).toContain("noopener");
  view.rerender(<AppFence {...next} message={{ ...message, threadId: "other" }} />);
  expect(screen.queryByText("Review link")).toBeNull();
  expect(calls).toEqual([]);
});

it("reviews connected tools once, requiring fresh access after a scope change", async () => {
  const calls = server();
  const target = { ...message, connection: "charts", tool: "chart" };
  const view = render(<LinkedApp {...target} />);
  expect(calls).toEqual([]);
  select("Check for apps");
  fireEvent.click(await screen.findByText("Open chart"));
  // Wait for the listener and relay document, which mount in an effect.
  await waitFor(() =>
    expect(screen.getByTitle("Interactive MCP app").getAttribute("srcdoc")).toContain("Content-Security-Policy")
  );
  const from = init();
  const request = { name: "chart", arguments: { day: 1 } };
  rpc(from, "tools/call", 2, request);
  select("Decline");
  expect(calls).toEqual(["discover", "open"]);
  rpc(from, "tools/call", 3, request);
  select("Run once");
  await screen.findByText("Result delivered to the app.");
  expect(calls).toEqual(["discover", "open", "call"]);
  rpc(from, "tools/call", 3, request);
  expect(screen.queryByText("Run once")).toBeNull();
  rpc(from, "tools/call", 4, request);
  view.rerender(<LinkedApp {...target} input={{ day: 2 }} />);
  expect(screen.queryByText("Run once")).toBeNull();
  expect(calls).toEqual(["discover", "open", "call", "close"]);
});

it("an app can propose a draft but cannot send it or act as another chat", async () => {
  const calls = server();
  const view = renderSlot(
    { component: () => <AppFence {...example} /> },
    {},
    {
      composer: {
        text: "Original",
        attachmentCount: 2,
        scope: { kind: "thread", threadId: "chat", projectId: "proj", environmentId: null },
      },
    }
  );
  select("Open preview");
  const from = init();
  const payload = { role: "user", content: [{ type: "text", text: "Draft text" }] };
  rpc(from, "ui/message", 2, payload);
  expect(view.composer.text).toBe("Original");
  select("Decline");
  expect(view.composer.text).toBe("Original");
  rpc(from, "ui/message", 3, payload);
  select("Add to draft");
  await waitFor(() => expect(view.composer.text).toBe("Original\n\nDraft text"));
  expect(view.composer.attachmentCount).toBe(2);
  expect(view.composer.submits).toEqual([]);
  expect(calls).toEqual([]);
});

it("delivers the supplied result to a reviewed frame only, without replaying a tool", async () => {
  const calls = server();
  const toolResult = { content: [], structuredContent: { days: 7 } };
  const code = JSON.stringify({ server: "charts", tool: "chart", toolResult });
  const view = render(<AppFence {...example} code={code} />);
  select("Check for apps");
  const open = await screen.findByRole("button", { name: "Open chart with result" });
  expect(screen.getByText("Review data from this message")).toBeTruthy();
  expect(screen.queryByTitle("Interactive MCP app")).toBeNull();
  fireEvent.click(open);
  await waitFor(() =>
    expect(screen.getByTitle("Interactive MCP app").getAttribute("srcdoc")).toContain("Content-Security-Policy")
  );
  const frame = init();
  expect(frame.postMessage).toHaveBeenCalledWith(
    { type: "host", data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: toolResult } },
    "*"
  );
  expect(calls).toEqual(["discover", "open"]);
  view.unmount();
  expect(calls).toEqual(["discover", "open", "close"]);
});

it("renders an offline searchable snapshot and never treats a result as a URL, tool or script", async () => {
  const calls = server();
  const pluginApp = await loadPluginApp(plugin);
  const Results = pluginApp.codeFenceRenderers.find((f) => f.id === "mcp-result")!.component;
  const items = Array.from({ length: 7 }, (_, i) => ({
    title: "Row " + i,
    subtitle: "Unsent",
    detail: i === 6 ? 'Literal <img src="https://example.org/a.png">' : "Summary",
  }));
  const props = { ...example, language: "mcp-result", code: JSON.stringify({ title: "Reports", items }) };
  const view = render(<Results {...props} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  select("Show 2 more");
  expect(screen.getAllByRole("listitem")).toHaveLength(7);
  const filter = screen.getByRole("searchbox");
  fireEvent.change(filter, { target: { value: "liTERAl" } });
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  fireEvent.click(screen.getByText("Row 6"));
  expect(screen.getByText(/Literal <img/)).toBeTruthy();
  expect(view.container.querySelector("img,script,iframe,a")).toBeNull();
  fireEvent.change(filter, { target: { value: "Not found" } });
  expect(screen.getByRole("status").textContent).toContain("No matching results");
  fireEvent.keyDown(filter, { key: "Escape" });
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  view.rerender(
    <Results
      {...props}
      code={JSON.stringify({ title: "Result", items: [{ title: "Action", tool: "write" }] })}
    />
  );
  expect(screen.getByText("Fallback")).toBeTruthy();
  expect(calls).toEqual([]);
});
