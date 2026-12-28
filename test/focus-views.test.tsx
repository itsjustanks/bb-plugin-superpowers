// @vitest-environment jsdom
import { readFileSync } from "node:fs";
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

async function setup(touch = true, errors = false, projects = "Project channels") {
  const loaded = await loadPluginApp(app);
  const onNavigate = vi.fn();
  const parent = thread("parent", { title: "Checkout review", isPinned: true });
  const reply = thread("reply", { parentThreadId: parent.id, title: "Receipt copy", hasPendingInteraction: true });
  const data = [parent, reply, thread("worker", { parentThreadId: parent.id, title: "Payment retries", status: "active" }),
    thread("queue", { title: "Refund email", queuedWork: "waiting" }), thread("done", { isUnread: true, title: "New chart" })];
  if (errors) data.push(
    thread("other", { parentThreadId: "parent", projectId:"proj_b", title:"Ship", queuedWork:"failed" }),
    thread("stop", { status:"error", title:"Build" }),
  );
  const list = renderSlot(loaded.threadLists[0]!, { activeThreadId: parent.id, activeProjectId: null,
    onNavigate, isCompactViewport: touch, experimental_scrollElement: document.createElement("div") }, {
    settings: { projects, language: "English", expandChildren: true, foldChildren: true },
    sidebarThreads: { status: "ready", threads: data, projects: [project("proj_a", "Northstar"), project("proj_b", "Studio")], sections: [] },
    rpc: { folders_get: () => ({ layout: null, revision: 0 }) },
  });
  return { list, onNavigate, settings: () => renderSlot(loaded.settingsSections.find(s => s.id === "phone-spacing")!, {}) };
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
describe("Focused sidebar", () => {
  it.each([false, true])("still supports List headers with separate pins, leaving Needs you independent (phone %s)", async touch => {
    await setup(touch, false, "List headers");
    const pins = button("Collapse Pinned");
    const project = button("Collapse Northstar");
    expect(pins.compareDocumentPosition(project) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(project);
    expect(screen.queryByRole("link", {name:/Refund email/})).toBeNull();
    expect(screen.getByRole("link", {name:/Checkout review/})).toBeTruthy();
    fireEvent.click(pins);
    fireEvent.click(button("Needs you 1"));
    expect(screen.getByRole("link", {name:/Receipt copy/})).toBeTruthy();
    fireEvent.click(button("All"));
    fireEvent.click(button("Expand Northstar"));
    expect(screen.getByRole("link", {name:/Refund email/})).toBeTruthy();
  });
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
  it("separates errors and shows a nested chat’s actual project", async () => {
    await setup(false,true);
    fireEvent.click(button("Needs you 3"));
    const tab = within(screen.getByRole("region", {name:"Needs you"}));
    expect(tab.getAllByRole("heading").map(el=>el.textContent)).toEqual(["Waiting for input 1","Errors 2"]);
    expect(tab.getByRole("link",{name:/Ship/}).textContent).toContain("Message failed to send · Studio");
    expect(tab.getByRole("link",{name:/Build/}).textContent).toContain("Stopped with an error");
  });
  it("keeps real folder and search actions a tap away and restores the classic layout", async () => {
    await setup();
    const strip = button("All").parentElement!;
    expect(button("Search chats").parentElement).toBe(strip);
    expect(strip.querySelector(":scope > .chat-to-top")?.getAttribute("aria-hidden")).toBe("true");
    expect(strip.contains(button("New chat"))).toBe(true);
    expect(button(/Needs you 1/).parentElement).toBe(strip);
    expect(button("View options").parentElement).toBe(strip);
    fireEvent.click(button("View options"));
    expect(button("Edit folders")).toBeTruthy();
    fireEvent.click(button("Search chats"));
    fireEvent.keyDown(screen.getByRole("searchbox"),{ key:"Escape" });
    expect(document.activeElement).toBe(button("Search chats"));
    act(() => focusTabs.set(false));
    expect(screen.queryByRole("button",{name:"View options"})).toBeNull();
    expect(screen.getByRole("button", {name:/Attention/})).toBeTruthy();
  });
  it.each([true, false])("follows BB scale even with a legacy text setting (touch %s)", async touch => {
    localStorage.setItem("superpowers/larger-chat-text", "on");
    localStorage.setItem("bb-plugin-ui-scale:percent", "80");
    const root = document.documentElement;
    const initial = root.style.fontSize;
    try {
      root.style.fontSize = "80%";
      const { settings, onNavigate } = await setup(touch);
      settings();
      const list = document.querySelector(".superpowers")!;
      const sample = document.querySelector(".sp-layout-sample")!;
      expect(screen.queryByRole("switch", { name: "Larger chat text" })).toBeNull();
      for (const target of [list, sample]) expect(target.hasAttribute("data-large-text")).toBe(false);
      fireEvent.click(button("Compact"));
      expect(list.querySelector(".sp-compact")).toBeTruthy();
      expect(root.style.fontSize).toBe("80%");
      fireEvent.click(button("Reset this device"));
      expect(root.style.fontSize).toBe("80%");
      expect(localStorage.getItem("bb-plugin-ui-scale:percent")).toBe("80");
      expect(onNavigate).not.toHaveBeenCalled();
    } finally {
      root.style.fontSize = initial;
    }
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

it("keeps text relative to BB’s root size and leaves the native editor font alone", () => {
  for (const file of ["app.css", "experience.css", "mcp-apps.css", "chat-tasks.css", "bot-callbacks.css", "components/mention-badges.tsx"]) {
    expect(readFileSync(file, "utf8"), file).not.toMatch(/(?:font-size|--sp-(?:title|compact-title|copy|stamp|label)):[^;}]*\dpx/);
  }
  expect(readFileSync("components/phone-spacing.tsx", "utf8")).not.toMatch(/font-size:|line-height:/);
});

it("keeps Comfortable titles and detail spacing independent of the focus toolbar", () => {
  const base = readFileSync("app.css", "utf8");
  const focus = readFileSync("experience.css", "utf8");
  expect(base).toMatch(/\.superpowers \.sp-roomy\s*\{[^}]*font-size:\s*var\(--sp-title\)/);
  expect(base).toMatch(/\.superpowers \.sp-compact\s*\{[^}]*font-size:\s*var\(--sp-compact-title\)/);
  // The narrow timestamp grid supplies its own gap. A focus override used
  // to add a second margin to that layout and shrink desktop titles.
  expect(focus).not.toMatch(/\.sp-roomy\s*\{[^}]*font-size:/);
  expect(focus).not.toMatch(/\.sp-location\s*\{[^}]*margin-top:/);
  expect(base).toMatch(/\[data-stack-time\] \.sp-location\s*\{[^}]*margin-top:\s*0\b/);
});
