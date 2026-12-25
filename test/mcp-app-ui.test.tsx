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

function finder(search?: () => Promise<unknown>) {
  const ops: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init: RequestInit) => {
    const input = JSON.parse(String(init.body));
    ops.push(input);
    const data = input.action === "discover"
      ? { token: "a".repeat(64), viaGateway: true, composio: true, apps: [], host: "connect.composio.dev" }
      : input.action === "search" ? await search?.() ?? {
          matches: [{ name: "MAIL_DRAFTS", toolkit: "mail", required: ["folder"], connected: true }],
        } : {};
    return { ok: true, json: async () => data };
  }));
  return ops;
}

const finderTarget = { threadId: "demo", projectId: "project", connection: "work" };
const review = async () => {
  select("Check for apps · work");
  const field = await screen.findByLabelText("What would you like to do?");
  fireEvent.change(field, { target: { value: "Find drafts" } });
  fireEvent.keyDown(field, { key: "Enter" });
};

it("keeps the finder bound to one connection and requires a deliberate search before drafting", async () => {
  const ops = finder();
  const add = vi.fn();
  render(<LinkedApp {...finderTarget} add={add} />);
  await review();
  expect(document.activeElement).toBe(screen.getByRole("group", {name:"Review tool search"}));
  expect(screen.getByText("Find drafts").closest("blockquote")).toBeTruthy();
  expect(screen.getByText("COMPOSIO_SEARCH_TOOLS").closest("details")?.open).toBe(false);
  fireEvent.click(screen.getByText("Exact request"));
  expect(screen.getByText("COMPOSIO_SEARCH_TOOLS").closest("details")?.open).toBe(true);
  select("Edit search");
  select("Review search");
  expect(ops.map(o => o.action)).toEqual(["discover"]);
  select("Run once");
  expect(await screen.findByText("Drafts")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByText("Matching tools"));
  expect(ops[1]).toEqual({
    ...finderTarget, token: "a".repeat(64), action: "search", sequence: 1, tool: "COMPOSIO_SEARCH_TOOLS", query: "Find drafts",
  });
  expect(add).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Drafts"));
  select("Add to draft");
  expect(add).toHaveBeenCalledWith(expect.stringContaining("MAIL_DRAFTS on the work Composio connection"));
  select("Ask for this finder in chat");
  expect(add).toHaveBeenLastCalledWith(expect.stringContaining('::mcp-app{server="work" tool="COMPOSIO_SEARCH_TOOLS"}'));
  expect(screen.queryByRole("textbox")?.outerHTML).not.toContain("a".repeat(64));
  expect(screen.queryByTitle("Interactive MCP app")).toBeNull();
  select("Close");
  expect(ops.map(o => o.action)).toEqual(["discover", "search", "close"]);
});

function inlineFinder(threadId: string, projectId = "project") {
  return renderSlot(
    { component: () => <LinkedApp {...finderTarget} tool="COMPOSIO_SEARCH_TOOLS" input={{ queries: ["private"] }} /> },
    {},
    { composer: { text: "Original", attachmentCount: 2, scope: { kind: "thread", threadId, projectId, environmentId: null } } }
  );
}

it.each([["demo", "project", true], ["elsewhere", "project", false], ["demo", "other", false]] as const)(
  "offers an inline match to the original draft only (%s / %s)", async (threadId, projectId, sameDraft) => {
    const ops = finder();
    const view = inlineFinder(threadId, projectId);
    select("Check for apps");
    const field = await screen.findByLabelText("What would you like to do?");
    fireEvent.change(field, { target: { value: "Find drafts" } });
    select("Review search");
    select("Run once");
    fireEvent.click(await screen.findByText("Drafts"));
    expect(screen.getByRole("button", { name: "Copy name" })).toBeTruthy();
    if (sameDraft) {
      select("Add to draft");
      expect(view.composer.text).toContain("Original\n\nCheck MAIL_DRAFTS on the work Composio connection.");
      expect(screen.getByText("Added to this chat’s draft.")).toBeTruthy();
    } else {
      expect(screen.queryByText("Add to draft")).toBeNull();
      expect(view.composer.text).toBe("Original");
    }
    expect(view.composer.attachmentCount).toBe(2);
    expect(view.composer.submits).toEqual([]);
    expect(ops.map(o => o.action)).toEqual(["discover", "search"]);
  }
);

it("never submits an assistant-provided search or offers a different tool for an inline reference", async () => {
  const ops = finder();
  const view = render(<LinkedApp {...finderTarget} tool="other" />);
  select("Check for apps");
  await screen.findByText("No compatible app advertised for this chat.");
  view.unmount();
  inlineFinder("demo");
  select("Check for apps");
  const field = await screen.findByLabelText("What would you like to do?") as HTMLInputElement;
  expect(field.value).toBe("");
  expect(screen.queryByText("private")).toBeNull();
  expect(ops.map(o => o.action)).toEqual(["discover", "close", "discover"]);
});

it("drops late Composio results and pending consent if the chat changes", async () => {
  let finish!: (value: unknown) => void;
  const ops = finder(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<LinkedApp {...finderTarget} />);
  await review();
  select("Run once");
  view.rerender(<LinkedApp {...finderTarget} threadId="next" />);
  finish({ matches: [{ name: "OLD_RESULT", toolkit: "old", required: null, connected: null }] });
  await waitFor(() => expect(ops.map(o => o.action)).toEqual(["discover", "search", "close"]));
  expect(screen.queryByText("OLD_RESULT")).toBeNull();
  expect(screen.queryByText("Run once")).toBeNull();
});

it("cleans up a failed search without retrying or revealing the remote error", async () => {
  const ops = finder(async () => { throw new Error("private gateway error"); });
  render(<LinkedApp {...finderTarget} />);
  await review();
  select("Run once");
  expect(await screen.findByText(/Couldn’t confirm the search/)).toBeTruthy();
  expect(document.body.innerText ?? "").not.toContain("private gateway error");
  expect(ops.map(o => o.action)).toEqual(["discover", "search", "close"]);
});
