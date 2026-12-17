// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { deviceLayout, focusTabs, phoneChatTools, phoneSpacing } from "../lib/device-toggle";
import { project, thread } from "./fixtures";

beforeAll(() => {
  globalThis.IntersectionObserver ??= class {
    observe() {} disconnect() {} unobserve() {}
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
});

async function setup(touch = true) {
  const loaded = await loadPluginApp(app);
  const onNavigate = vi.fn();
  const parent = thread("parent", { title: "Checkout review", isPinned: true });
  const reply = thread("reply", { parentThreadId: parent.id, title: "Receipt copy", hasPendingInteraction: true });
  const data = [parent, reply, thread("worker", { parentThreadId: parent.id, title: "Payment retries", status: "active" }),
    thread("queue", { title: "Refund email", queuedWork: "waiting" }), thread("done", { isUnread: true, title: "New chart" })];
  const list = renderSlot(loaded.threadLists[0]!, { activeThreadId: parent.id, activeProjectId: null,
    onNavigate, isCompactViewport: touch, experimental_scrollElement: document.createElement("div") }, {
    settings: { language: "English", expandChildren: true, foldChildren: true },
    sidebarThreads: { status: "ready", threads: data, projects: [project("proj_a", "Northstar")], sections: [] },
    rpc: { folders_get: () => ({ layout: null, revision: 0 }) },
  });
  return { list, onNavigate, settings: () => renderSlot(loaded.settingsSections.find(s => s.id === "phone-spacing")!, {}) };
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
describe("Focused sidebar", () => {
  it.each([false, true])("counts only exact requests, retains parent rows and opens the real child (phone %s)", async touch => {
    const { list, onNavigate } = await setup(touch);
    expect(document.querySelector(".sp-busy-count")).toBeNull();
    expect(screen.getByRole("link", {name: /Receipt copy/}).getAttribute("data-chat-parent")).toBe("parent");
    expect(button(/Needs you 1/).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button(/Needs you 1/));
    const requests = within(screen.getByRole("region", {name:"Needs you"}));
    expect(requests.getAllByRole("link")).toHaveLength(1);
    expect(requests.getByText("Checkout review")).toBeTruthy();
    expect(requests.getByText(/1 working · 1 queued · 1 unread/)).toBeTruthy();
    fireEvent.click(requests.getByRole("link", {name: /Receipt copy/}), {ctrlKey:true});
    expect(list.inspection.navigateCalls).toMatchObject([{ threadId:"reply" }]);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    fireEvent.click(button(/Other activity/));
    expect(screen.getAllByRole("link").map(a => a.dataset.sidebarThreadId)).toEqual(["worker","queue","done"]);
    fireEvent.click(button("All"));
    expect(screen.getByRole("link",{name:/Checkout review/})).toBeTruthy();
    fireEvent.click(document.querySelector(".sp-disclosure")!);
    expect(document.querySelector(".sp-waiting-child")).toBeNull();
    expect(screen.getAllByRole("link",{name:/Receipt copy/})).toHaveLength(1);
  });
  it("keeps real folder and search actions a tap away and restores the classic layout", async () => {
    await setup();
    expect(button("Search chats")).toBeTruthy();
    expect(button("New chat")).toBeTruthy();
    fireEvent.click(button("View options"));
    expect(button("Edit folders")).toBeTruthy();
    fireEvent.click(button("Search chats"));
    fireEvent.keyDown(screen.getByRole("searchbox"),{ key:"Escape" });
    expect(document.activeElement).toBe(button("Search chats"));
    act(() => focusTabs.set(false));
    expect(screen.queryByRole("button",{name:"View options"})).toBeNull();
    expect(screen.getByRole("button", {name:/Attention/})).toBeTruthy();
  });
  it.each([true, false])("adjusts just the chat list and sample, keeping BB scale and the current chats (touch %s)", async touch => {
    const key = "superpowers/larger-chat-text";
    localStorage.setItem(key, "invalid");
    const { settings, onNavigate } = await setup(touch);
    settings();
    const choice = screen.getByRole("switch", { name: "Larger chat text" });
    const list = document.querySelector(".superpowers")!;
    const sample = document.querySelector(".sp-layout-sample")!;
    const original = document.querySelector("[data-chat-row=parent] a");
    const root = document.documentElement.getAttribute("style");
    expect(original).toBeTruthy();
    expect(list.hasAttribute("data-large-text")).toBe(false);
    fireEvent.click(choice);
    expect(localStorage.getItem(key)).toBe("on");
    for (const target of [list, sample]) expect(target.hasAttribute("data-large-text")).toBe(true);
    expect(document.querySelector("[data-chat-row=parent] a")).toBe(original);
    expect(document.documentElement.getAttribute("style")).toBe(root);
    expect(onNavigate).not.toHaveBeenCalled();
    act(() => {
      localStorage.removeItem(key);
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(sample.hasAttribute("data-large-text")).toBe(false);
    fireEvent.click(choice);
    fireEvent.click(button("Compact"));
    expect(list.querySelector(".sp-compact")).toBeTruthy();
    expect(list.hasAttribute("data-large-text")).toBe(true);
    fireEvent.click(button("Reset this device"));
    expect(list.hasAttribute("data-large-text")).toBe(false);
    expect(sample.hasAttribute("data-large-text")).toBe(false);
    expect(document.documentElement.getAttribute("style")).toBe(root);
  });
  it("previews and applies device-only choices live without changing shared data", async () => {
    const { settings } = await setup();
    settings();
    fireEvent.click(button("Compact"));
    expect(deviceLayout.get()).toBe("compact");
    expect(document.querySelector("[data-chat-row=parent] .sp-compact")).toBeTruthy();
    expect(document.querySelector(".sp-layout-sample")?.getAttribute("data-size")).toBe("compact");
    fireEvent.click(screen.getByRole("switch",{name:"Phone composer spacing"}));
    expect(phoneSpacing.get()).toBe(false);
    expect(phoneChatTools.get()).toBe(true);
    localStorage.setItem("superpowers/expanded-chats",'["parent"]');
    fireEvent.click(button("Reset this device"));
    expect(deviceLayout.get()).toBe("adaptive");
    expect(phoneSpacing.get()).toBe(true);
    expect(localStorage.getItem("superpowers/expanded-chats")).toBe('["parent"]');
  });
});
