// @vitest-environment jsdom
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectConnections } from "../components/project-connections";
import { ProjectSources } from "../components/project-sources";
import type { ProjectRequest } from "../lib/project-home";
import type { SourceRequest } from "../lib/project-sources";
import { thread } from "./fixtures";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const projectId = "proj_a";
const threadId = "thr_a";
const standard = { projectId, name: "Example", personal: false, threads: [thread(threadId)] };
const row = { id: "item", name: "Documentation", slug: "docs", on: true, enabled: true, override: null, revision: "a".repeat(64) };
const request = (init: RequestInit) => JSON.parse(String(init.body)) as ProjectRequest | SourceRequest;
const summary = { projectId, threadId, chat: "top-level", guide: "active", customInstructions: "active", memory: "off" };
const chatAccess = { projectId, threadId, available: true, partial: false, rows: [
  { name: "docs", definition: "user", enabled: true, override: "off", on: false },
] };
function pending() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

it("loads the source card on expansion and uses native settings and plugin navigation", async () => {
  const fetch = vi.fn(async () => Response.json(summary));
  vi.stubGlobal("fetch", fetch);
  const view = renderSlot({ component: ProjectSources }, { projectId, threadId }, {
    settings: { preferMcpViews: true, mediaStudioSkill: true, suggestTaskPlans: false },
  });
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Context sources"));
  await screen.findByText("Plugin active");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Interactive results · Opted in")).toBeTruthy();
  expect(screen.getByText("Media Studio · On demand")).toBeTruthy();
  expect(screen.getByText("Inherited if present")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Superpowers defaults" }).getAttribute("href")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "BB Custom instructions" }));
  expect(view.inspection.navigateCalls).toMatchObject([{ method: "experimental_toPluginManagement", pluginId: "custom-instructions" }]);
});

it("clears the context immediately when the selection changes and ignores the superseded reply", async () => {
  const late = pending();
  let firstSignal: AbortSignal | null | undefined;
  const fetch = vi.fn(async (_: string, init: RequestInit) => {
    if (request(init).projectId === projectId) {
      firstSignal = init.signal;
      return late.promise;
    }
    return Response.json({ ...summary, projectId: "proj_b", threadId: null, chat: null, guide: "off" });
  });
  vi.stubGlobal("fetch", fetch);
  const view = renderSlot({ component: ProjectSources }, { projectId, threadId });
  fireEvent.click(screen.getByText("Context sources"));
  await screen.findByText("Checking BB settings…");
  expect(fetch).toHaveBeenCalledTimes(1);
  view.rerender(<ProjectSources projectId="proj_b"/>);
  expect(firstSignal?.aborted).toBe(true);
  await act(async () => late.resolve(Response.json(summary)));
  expect(screen.queryByText("Active", { exact: true })).toBeNull();
  expect(fetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
    body: JSON.stringify({ action: "context", projectId: "proj_b", threadId: null }),
  }));
});

it("requires a project review and uses the exact revision for writes", async () => {
  const moves: unknown[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const cmd = request(init);
    moves.push(cmd);
    if (cmd.action === "set") return Response.json({ projectId, rows: [{ ...row, override: "off", on: false }] });
    return Response.json({ projectId, rows: [row] });
  });
  renderSlot({ component: ProjectConnections }, standard);
  await screen.findByText("Inherited here");
  const select = screen.getByLabelText("Documentation project access");
  fireEvent.change(select, { target: { value: "off" } });
  let review = screen.getByRole("group", { name: "Review access change" });
  expect(document.activeElement).toBe(review);
  expect(within(review).getByText(/connection will be off/)).toBeTruthy();
  expect(moves).toEqual([{ action: "connections", projectId }]);
  fireEvent.click(within(review).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("group", { name: "Review access change" })).toBeNull();
  fireEvent.change(select, { target: { value: "off" } });
  review = screen.getByRole("group", { name: "Review access change" });
  fireEvent.click(within(review).getByRole("button", { name: "Apply to project" }));
  await screen.findByText("Project override · Off");
  expect(moves[1]).toEqual({ action: "set", projectId, connection: row.id, override: "off", expected: row.revision });
});

it("discards a project review before rendering the next project and rejects a late read", async () => {
  const late = pending();
  const fetch = vi.fn(async (_: string, init: RequestInit) => {
    const cmd = request(init);
    if (cmd.action === "set") return late.promise;
    return Response.json({ projectId: cmd.projectId, rows: cmd.projectId === projectId ? [row] : [] });
  });
  vi.stubGlobal("fetch", fetch);
  const view = renderSlot({ component: ProjectConnections }, standard);
  fireEvent.change(await screen.findByLabelText("Documentation project access"), { target: { value: "off" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply to project" }));
  const write = fetch.mock.calls[1]?.[1];
  view.rerender(<ProjectConnections {...standard} projectId="proj_b" threads={[]}/>);
  expect(write?.signal?.aborted).toBe(true);
  expect(screen.queryByText("Documentation")).toBeNull();
  expect(screen.queryByRole("group", { name: "Review access change" })).toBeNull();
  await act(async () => late.resolve(Response.json({ projectId, rows: [{ ...row, override: "off", on: false }] })));
  await screen.findByText("No Gateway connections available for this project.");
  expect(screen.queryByText("Documentation")).toBeNull();
});

it("checks Personal only after a local chat is selected and ignores an old chat reply", async () => {
  const late = pending();
  const fetch = vi.fn(async (_: string, init: RequestInit) => {
    const cmd = request(init);
    if (cmd.action === "chat-mcp" && cmd.threadId === threadId) return late.promise;
    return Response.json({ ...chatAccess, threadId: "thr_other", rows: [
      { ...chatAccess.rows[0], name: "notes", override: null, on: true },
    ] });
  });
  vi.stubGlobal("fetch", fetch);
  const { inspection } = renderSlot({ component: ProjectConnections }, {
    ...standard, personal: true, threads: [thread(threadId), thread("thr_other"), thread("thr_foreign", { projectId: "proj_other" })],
  });
  expect(fetch).not.toHaveBeenCalled();
  const choose = screen.getByLabelText("Chat connections");
  expect(within(choose).queryByRole("option", { name: "thr_foreign" })).toBeNull();
  fireEvent.change(choose, { target: { value: threadId } });
  fireEvent.change(choose, { target: { value: "thr_other" } });
  expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(true);
  await act(async () => late.resolve(Response.json(chatAccess)));
  await screen.findByText("Inherited access");
  expect(screen.queryByText("docs")).toBeNull();
  expect(screen.getByText("User connection · Default on")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Manage MCPs in BB" }));
  expect(inspection.navigateCalls).toMatchObject([{ method: "experimental_toPluginManagement", pluginId: "bb--mcp-gateway" }]);
});
