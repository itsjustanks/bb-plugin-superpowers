// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";
import { loadShortcuts, saveShortcuts, shortcutKey } from "../lib/visual-briefs";

const key = shortcutKey("test-plugin");
const first = { name: "My tasks", prompt: "Show a task board" };
const second = { name: "History", prompt: "Show a timeline" };
const third = { name: "Review", prompt: "Group the findings" };
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
function enter(name: string, prompt: string) {
  fireEvent.change(screen.getByLabelText("Shortcut name"), {target: {value: name}});
  fireEvent.change(screen.getByLabelText("Request"), {target: {value: prompt}});
}
async function show() {
  const loaded = await loadPluginApp(app);
  renderSlot(loaded.settingsSections.find(s => s.id === "sidebar-setup")!, {}, {
    sdk: { plugins: {list: async () => ({plugins:[]}) as never},
      system: {uiPreferences: {list:async () => ({ preferences:{} }) as never}} },
  });
  fireEvent.click(screen.getByText("Visual shortcuts"));
  await screen.findByText("My shortcuts");
  await screen.findByText("Recommended companion · Generative UI");
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

it("supports creating, editing, cancelling and explicitly removing a browser shortcut", async () => {
  await show();
  click("Add shortcut");
  expect(document.activeElement).toBe(screen.getByLabelText("Shortcut name"));
  expect(screen.getByText("Save shortcut").hasAttribute("disabled")).toBe(true);
  enter("  My tasks ",first.prompt);
  click("Save shortcut");
  expect(loadShortcuts(key)).toEqual([first]);
  expect(document.activeElement).toBe(screen.getByRole("button",{name:"Edit My tasks"}));
  click("Edit My tasks");
  enter(second.name, second.prompt);
  fireEvent.keyDown(screen.getByLabelText("Request"),{key:"Escape"});
  expect(loadShortcuts(key)).toEqual([first]);
  click("Edit My tasks");
  enter(second.name, second.prompt);
  click("Save shortcut");
  expect(loadShortcuts(key)).toEqual([second]);
  click("Edit History");
  click("Remove");
  click("Cancel");
  expect(loadShortcuts(key)).toEqual([second]);
  click("Remove");
  click("Confirm removal");
  expect(localStorage.getItem(key)).toBeNull();
  expect(document.activeElement).toBe(screen.getByText("Add shortcut"));
});
it("keeps built-in and user labels unique, bounds the list, and stores nothing in other plugins", async () => {
  saveShortcuts(key, [], [first, second]);
  await show();
  click("Add shortcut");
  for (const name of ["My TASKS", "  CHECK a release ", "Review the work"]) {
    enter(name,third.prompt);
    click("Save shortcut");
    expect(screen.getByRole("alert").textContent).toContain("different name");
    expect(loadShortcuts(key)).toEqual([first, second]);
  }
  enter(third.name,third.prompt);
  click("Save shortcut");
  expect(screen.queryByText("Add shortcut")).toBeNull();
  expect(loadShortcuts(key)).toEqual([first,second,third]);
  expect(loadShortcuts(shortcutKey("another-plugin"))).toEqual([]);
});
it("preserves other tabs' changes and unsaved text if the snapshot is out of date", async () => {
  await show();
  click("Add shortcut");
  enter(first.name,first.prompt);
  saveShortcuts(key,[],[second]);
  click("Save shortcut");
  expect(screen.getByRole("alert").textContent).toContain("another tab");
  expect(screen.getByDisplayValue(first.prompt)).toBeTruthy();
  expect(loadShortcuts(key)).toEqual([second]);
});
it("preserves a draft if browser storage is denied", async () => {
  await show();
  click("Add shortcut");
  enter(first.name,first.prompt);
  vi.spyOn(Storage.prototype,"setItem").mockImplementation(() => { throw new Error("private"); });
  click("Save shortcut");
  expect(screen.getByRole("alert").textContent).toContain("Couldn’t save");
  expect(screen.getByDisplayValue(first.prompt)).toBeTruthy();
  expect(loadShortcuts(key)).toEqual([]);
});
it.each(["malformed", "null", JSON.stringify([first,second,third,first]),
  JSON.stringify([{name:"unsafe\nname",prompt:"Show a panel"}]),
  JSON.stringify([{name:"x",prompt:"0".repeat(481)}]), "x".repeat(12_001)
])("discards invalid browser records without writing over them %#", async raw => {
  localStorage.setItem(key,raw);
  expect(loadShortcuts(key)).toBeNull();
  expect(saveShortcuts(key,[],[first])).toEqual("unavailable");
  expect(localStorage.getItem(key)).toBe(raw);
});
