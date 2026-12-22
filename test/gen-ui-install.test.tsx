// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";
import { GenUiCompanion } from "../components/gen-ui-companion";
import { genUiRepo } from "../lib/gen-ui-install";

afterEach(cleanup);
const selector = { marketplace: "bb-community", entryId: "genui" };
const git = { kind: "git", url: genUiRepo + ".git", range: ">=0.1.0",
  resolvedTag: "v0.3.2", resolvedCommit: "abc0123456".repeat(4) };
const release = { kind: "marketplace", ...selector, pluginId: "genui", official: true,
  author: { name: "ComicBit", github: "ComicBit" }, compatible: true, incompatibleReason: null, resolvedSource: git };
const active = { id: "genui", status: "running", enabled: true };
async function setup({ installed = [] as unknown[], plan = release as unknown, inline = false } = {}) {
  const plugins = [...installed];
  const list = vi.fn(async () => ({ plugins }));
  const jobs = vi.fn<() => Promise<unknown>>(async () => []);
  const installPlan = vi.fn(async () => plan);
  const install = vi.fn(async () => { plugins.push(active); return active; });
  const enable = vi.fn();
  const loaded = await loadPluginApp(app);
  const section = loaded.settingsSections.find(s => s.id === "sidebar-setup")!;
  const view = renderSlot(inline ? { component: () => <GenUiCompanion inline /> } : section, {}, {
    sdk: {
      plugins: { list, installJobs: { list: jobs }, catalog: { installPlan, install }, enable } as never,
      system: { uiPreferences: { list: async () => ({ preferences: {} }) as never } },
    },
  });
  await waitFor(() => expect(screen.queryByText(/Checking Generative UI/)).toBeNull());
  return { view, plugins, list, install, jobs, installPlan, enable };
}
const review = () => screen.getByRole("button", { name: "Review GenUI install" });
async function confirm() {
  fireEvent.click(review());
  return screen.findByRole("button", { name: "Install Generative UI" });
}

it("only installs the reviewed Community source after confirmation, then refreshes status", async () => {
  const h = await setup();
  expect(h.installPlan).not.toHaveBeenCalled();
  const button = await confirm();
  expect(h.installPlan).toHaveBeenCalledWith(expect.objectContaining(selector));
  expect(h.install).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: /v0.3.2/ })).toBe(document.activeElement);
  expect(screen.getByText(/full access/)).toBeTruthy();
  expect(screen.getByRole("link", { name: /ComicBit/ }).getAttribute("href")).toBe(genUiRepo + "/tree/" + git.resolvedCommit);
  fireEvent.click(button);
  fireEvent.click(button);
  expect(await screen.findByText("Generative UI is running.")).toBeTruthy();
  expect(h.install.mock.calls).toEqual([[{ ...selector, confirmedSource: git }]]);
  expect(h.enable).not.toHaveBeenCalled();
  expect(h.view.inspection.navigateCalls).toEqual([]);
});

it("cancels a review without installing or activating, and restores focus", async () => {
  const h = await setup();
  await confirm();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(review());
  expect(h.install).not.toHaveBeenCalled();
  expect(h.enable).not.toHaveBeenCalled();
});
it.each([active, { ...active, enabled: false }, { ...active, status: "error" },
  { ...active, status: "missing" }])("respects an existing registration %j", async row => {
  const h = await setup({ installed: [row] });
  expect(screen.queryByText("Review GenUI install")).toBeNull();
  expect(screen.getByText("Manage Generative UI")).toBeTruthy();
  expect(h.installPlan).not.toHaveBeenCalled();
  expect(h.enable).not.toHaveBeenCalled();
});
it("only shows status in a bot editor", async () => {
  const h = await setup({ inline: true });
  expect(screen.getByText(/Review the install/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(h.installPlan).not.toHaveBeenCalled();
});
it.each([
  { official: false }, { marketplace: "unrelated" }, { entryId: "other" }, { pluginId: "other" },
  { kind: "bundled" }, { author: { github: "someone-else" } }, { compatible: false },
  ...[{ url: git.url + ".example" }, { resolvedTag: "v1.0.0-beta" }, { resolvedCommit: "fake" },
    { subdir: "another-plugin" }, { ref: "main" }, { kind: "npm" }, { unresolvedReason: "unknown" }]
    .map(change => ({ resolvedSource: { ...git, ...change } })),
])("won't present an unverified source %j", async override => {
  const h = await setup({ plan: { ...release, ...override } });
  fireEvent.click(review());
  expect(await screen.findByText(/Couldn’t verify a compatible/)).toBeTruthy();
  expect(screen.queryByText("Install Generative UI")).toBeNull();
  expect(h.install).not.toHaveBeenCalled();
});
it("rechecks for a concurrent install or disable instead of replacing it", async () => {
  const h = await setup();
  const button = await confirm();
  h.plugins.push({ ...active, enabled: false });
  fireEvent.click(button);
  expect(await screen.findByText(/installed but disabled/)).toBeTruthy();
  expect(h.install).not.toHaveBeenCalled();
  expect(h.enable).not.toHaveBeenCalled();
});
it("doesn't start a second install while a job is running", async () => {
  const h = await setup();
  h.jobs.mockResolvedValue([{ target: { kind: "catalog", ...selector }, state: "running" }]);
  fireEvent.click(await confirm());
  expect(await screen.findByText(/Couldn’t confirm installation/)).toBeTruthy();
  expect(h.install).not.toHaveBeenCalled();
});
it("doesn't install after the settings pane closes during preflight", async () => {
  const h = await setup();
  let resolve!: (result: unknown[]) => void;
  h.jobs.mockImplementation(() => new Promise(r => { resolve = r; }));
  fireEvent.click(await confirm());
  await waitFor(() => expect(h.jobs).toHaveBeenCalledOnce());
  h.view.lifecycle.unmount();
  await act(async () => resolve([]));
  expect(h.install).not.toHaveBeenCalled();
});
it("discards an uncertain confirmation and never repeats it or leaks an error", async () => {
  const h = await setup();
  h.install.mockRejectedValueOnce(new Error("private detail"));
  fireEvent.click(await confirm());
  expect(await screen.findByText(/Couldn’t confirm installation/)).toBeTruthy();
  expect(screen.queryByText(/private detail/)).toBeNull();
  expect(screen.queryByText("Install Generative UI")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check Generative UI again" }));
  expect(await screen.findByText("Review GenUI install")).toBeTruthy();
  expect(h.install).toHaveBeenCalledOnce();
});
