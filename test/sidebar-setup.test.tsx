// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";

afterEach(cleanup);

function saved(list: string, navigation: string) {
  return { preferences: {
    "sidebar.threadListProvider": { value: list, revision: 2 },
    "sidebar.navigationProvider": { value: navigation, revision: 1 },
  } };
}

async function setup(list: (options: { signal: AbortSignal }) => Promise<unknown>, settings: Record<string,boolean> = {}) {
  const loaded = await loadPluginApp(app);
  const section = loaded.settingsSections.find(s => s.id === "sidebar-setup")!;
  const set = vi.fn(), reset = vi.fn();
  const view = renderSlot(section, {}, {
    settings,
    sdk: { system: { uiPreferences: { list: list as never, set, reset } } },
  });
  return { view, set, reset };
}

it("reports BB choices separately, never claims Automatic and opens Appearance only on demand", async () => {
  const list = vi.fn(async () => saved("chat-sidebar/chats", "__automatic__"));
  const { view, set, reset } = await setup(list);
  expect(await screen.findByText("Chat Sidebar")).toBeTruthy();
  expect(screen.getByText("Automatic")).toBeTruthy();
  expect(screen.queryByText("Superpowers")).toBeNull();
  expect(view.inspection.navigateCalls).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Open Appearance" }));
  expect(view.inspection.navigateCalls).toEqual([{method:"experimental_toSettings",target:{section:"appearance"}}]);
  list.mockResolvedValueOnce(saved("superpowers/chats", "superpowers/adaptive"));
  fireEvent.click(screen.getByRole("button", { name: "Refresh sidebar settings" }));
  expect(await screen.findByText(/Both choices/)).toBeTruthy();
  expect(screen.getAllByText("Superpowers")).toHaveLength(2);
  expect(screen.getByText("Expandable sub-agents")).toBeTruthy();
  expect(screen.queryByText("Fold sub-agents into their parent chat")).toBeNull();
  expect(list).toHaveBeenCalledTimes(2);
  expect(set).not.toHaveBeenCalled();
  expect(reset).not.toHaveBeenCalled();
});

it("preserves an independent navigation choice and conceals unknown plugin identifiers", async () => {
  await setup(async () => saved("superpowers/chats", "private/example"));
  expect(await screen.findByText(/keep your current layout/)).toBeTruthy();
  expect(screen.getByText("Another plugin")).toBeTruthy();
  expect(document.body.textContent).not.toContain("private/example");
});

it("stays usable after an error and does not expose the error text", async () => {
  const list = vi.fn(async () => saved("thread-list/thread-list", "navigation/top-list"))
    .mockRejectedValueOnce(new Error("unrelated sensitive text"));
  await setup(list);
  expect(await screen.findByText(/Couldn’t read sidebar/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("sensitive");
  fireEvent.click(screen.getByRole("button", { name: "Refresh sidebar settings" }));
  expect(await screen.findByText("BB thread list")).toBeTruthy();
  expect(screen.getByText("Top list")).toBeTruthy();
});

it("aborts on leaving the settings page and ignores refresh while a read is pending", async () => {
  const list = vi.fn((_options: { signal: AbortSignal }) => new Promise(() => {}));
  const { view } = await setup(list);
  fireEvent.click(screen.getByRole("button", { name: "Refresh sidebar settings" }));
  expect(list).toHaveBeenCalledOnce();
  view.unmount();
  expect(list.mock.calls[0]![0].signal.aborted).toBe(true);
});

it.each([
  [true,true,false,false],
  [false,true,true,false],
  [false,false,true,true],
] as const)("reports just the missing child setting for folding %s and expansion %s", async (fold,expand,hintFold,hintExpand) => {
  const { set, reset } = await setup(async () => saved("superpowers/chats","superpowers/adaptive"),
    {foldChildren:fold,expandChildren:expand});
  await screen.findByText(/Both choices/);
  expect(Boolean(screen.queryByText("Fold sub-agents into their parent chat"))).toBe(hintFold);
  expect(Boolean(screen.queryByText("Expandable sub-agents"))).toBe(hintExpand);
  expect(set).not.toHaveBeenCalled();
  expect(reset).not.toHaveBeenCalled();
});
