// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";
import { cliManagerRepo, cliManagerSource } from "../components/cli-manager-companion";

afterEach(cleanup);
const active = { id: "cli-manager", status: "running", enabled: true };

async function setup(installed: unknown[] = []) {
  const plugins = [...installed];
  const list = vi.fn(async () => ({ plugins }));
  const install = vi.fn(async (_args: unknown) => { plugins.push(active); return active; });
  const section = (await loadPluginApp(app)).settingsSections.find(s => s.id === "sidebar-setup")!;
  const view = renderSlot(section, {}, {
    sdk: {
      plugins: { list, install, installJobs: { list: async () => [] } } as never,
      system: { uiPreferences: { list: async () => ({ preferences: {} }) as never } },
    },
  });
  await waitFor(() => expect(screen.queryByText(/Checking CLI Manager/)).toBeNull());
  return { view, plugins, list, install };
}
const review = () => fireEvent.click(screen.getByRole("button", { name: "Review CLI Manager install" }));
const confirm = () => screen.getByRole("button", { name: "Install CLI Manager" });

it("installs the fixed source, once, only after a second click", async () => {
  const h = await setup();
  review();
  expect(screen.getByText(/full access/)).toBeTruthy();
  expect(screen.getByRole("link", { name: /bb-plugin-cli-manager/ }).getAttribute("href")).toBe(cliManagerRepo);
  expect(h.install).not.toHaveBeenCalled();
  const button = confirm();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(await screen.findByText("CLI Manager is running.")).toBeTruthy();
  expect(h.install.mock.calls).toEqual([[{ source: cliManagerSource }]]);
});

it("installs nothing when cancelled", async () => {
  const h = await setup();
  review();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Install CLI Manager?" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Review CLI Manager install" }));
  expect(h.install).not.toHaveBeenCalled();
});

it.each([active, { ...active, enabled: false }, { ...active, status: "error" }])("leaves an existing copy alone %j", async row => {
  const h = await setup([row]);
  expect(screen.queryByText("Review CLI Manager install")).toBeNull();
  expect(screen.getByText("Manage CLI Manager")).toBeTruthy();
  expect(h.install).not.toHaveBeenCalled();
});

it("doesn't install over a copy that another tab added", async () => {
  const h = await setup();
  review();
  h.plugins.push({ ...active, enabled: false });
  fireEvent.click(confirm());
  expect(await screen.findByText(/installed but disabled/)).toBeTruthy();
  expect(h.install).not.toHaveBeenCalled();
});

it("doesn't offer a repeat, or show the error, when the outcome is unclear", async () => {
  const h = await setup();
  h.install.mockRejectedValueOnce(new Error("private detail"));
  review();
  fireEvent.click(confirm());
  expect(await screen.findByText(/Couldn’t confirm installation/)).toBeTruthy();
  expect(screen.queryByText(/private detail/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Install CLI Manager" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check CLI Manager again" }));
  expect(await screen.findByText("Review CLI Manager install")).toBeTruthy();
});
