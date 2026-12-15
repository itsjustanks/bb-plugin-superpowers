// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { touchQuery } from "../hooks/use-touch-layout";

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function pointer(initial = true) {
  let touch = initial;
  const subs = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return touch && query === touchQuery; },
    addEventListener(_event: string, f: () => void) { if (query === touchQuery) subs.add(f); },
    removeEventListener(_event: string, f: () => void) { subs.delete(f); },
  }));
  return (next: boolean) => act(() => { touch = next; subs.forEach(cb => cb()); });
}

const item = (n: number, role: "user" | "assistant", preview: string) => ({
  id: "m" + n, messageSeq: n, role, preview, senderThreadId: null, attachmentSummary: null,
});
const draft = "Keep my draft and attachments.";
type Options = { role?: string; id?: string; other?: boolean; duplicate?: boolean; stale?: boolean;
  open?: boolean; blank?: boolean; compact?: boolean; hidden?: boolean };
async function setup({ role = "primary", id = "current", other, duplicate, stale, open, blank, compact, hidden }: Options = {}) {
  const loaded = await loadPluginApp(app);
  const Banner = loaded.composerCustomizations[0]!.banners![0]!.component;
  const selectTab = vi.fn(() => !stale);
  const close = vi.fn(() => true);
  const closeTab = vi.fn();
  function MockForm() {
    return <div data-bb-plugin={other ? "unsupported" : "bb--composer"}>
      <form data-promptbox="" data-promptbox-compact={compact ? "" : undefined}>
        <div data-promptbox-action-row="">
          <div data-promptbox-expanded-only="" data-promptbox-standard-actions="" />
          <div data-promptbox-standard-actions=""><button type="submit">Send</button></div>
        </div>
      </form>
    </div>;
  }
  const view = renderSlot({ component: () => <div data-app-composer="" data-app-composer-role={role}>
    <div className="grid"><div className="contents"><Banner /></div></div>
    <div data-follow-up-composer-anchor=""><div data-follow-up-composer="" hidden={hidden}>
      <MockForm />{duplicate && <MockForm />}
    </div></div></div> }, {}, {
    composer: { text:draft, attachmentCount:2,
      scope:{ kind:"thread", threadId:id, projectId:"project", environmentId:null } },
    experimental_panel: { selectTab, close, closeTab },
    experimental_panelTabs: { selectedKey:blank ? null : "tab-A", open:!!open, tabs:blank ? [] : [
      { key:"tab-A", title:"Info", detail:{ kind:"info" }, status:null, closable:false },
      { key:"tab-B", title:"Terminal", detail:{ kind:"terminal", terminalId:"test" }, status:"Running", closable:true },
    ] },
    conversationOutlines: { [id]: {
      user: [item(1, "user", "Check the receipt"), item(9, "user", "Check the amount")],
      assistant: [item(2, "assistant", "A draft reply"), item(12, "assistant", "It fits")],
    } },
    timelineViewport: { visibleMessageIds:["m12"], atLatest:true },
  });
  const query = within(view.container);
  const click = (name: RegExp) => fireEvent.click(query.getByRole("button",{name}));
  return { view, query, selectTab, close, closeTab, click };
}
const tabs = /Right panel tabs/;
const jump = /Jump to message/;

it("remains absent on desktop and unmounts on pointer change without altering the native draft", async () => {
  const touch = pointer(false);
  const { query, view } = await setup();
  const send = query.getByText("Send");
  expect(query.queryByRole("button",{name:tabs})).toBeNull();
  touch(true);
  expect(query.getByRole("button",{name:tabs}).getAttribute("type")).toBe("button");
  touch(false);
  expect(query.queryByRole("button",{name:tabs})).toBeNull();
  expect(query.getByText("Send")).toBe(send);
  expect(view.composer.text).toBe(draft);
  expect(view.composer.attachmentCount).toBe(2);
  expect(view.composer.submits).toEqual([]);
});

it("adds a single desktop search shortcut only to a wide primary composer after opt-in", async () => {
  pointer(false);
  const wide = await setup();
  const narrow = await setup({id:"narrow"});
  const secondary = await setup({id:"side", role:"secondary"});
  const compact = await setup({id:"compact", compact:true});
  for (const editor of [wide, narrow, secondary, compact]) {
    const model = editor.view.container.querySelector("[data-promptbox-expanded-only]")!;
    Object.defineProperty(model, "clientWidth", {value:editor === narrow ? 225 : 400});
  }
  const settings = (await loadPluginApp(app)).settingsSections.find(s => s.id === "phone-spacing")!;
  renderSlot(settings, {});
  const choice = screen.getByRole("switch", {name:"Chat tools in desktop composer"});
  const tool = {name:/Chat tools — search messages/};
  expect(screen.queryByRole("button", tool)).toBeNull();
  fireEvent.click(choice);
  expect(localStorage.getItem("superpowers/desktop-chat-tools")).toBe("on");
  expect(screen.getAllByRole("button", tool)).toHaveLength(1);
  fireEvent.click(wide.query.getByRole("button", tool));
  expect(screen.getByRole("searchbox", {name:"Find a message preview"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name:/Panel tabs/}));
  fireEvent.click(screen.getByRole("button", {name:/Terminal/}));
  expect(wide.selectTab.mock.calls).toEqual([["tab-B"]]);
  expect(narrow.selectTab).not.toHaveBeenCalled();
  fireEvent.click(choice);
  expect(screen.queryByRole("button", tool)).toBeNull();
  expect(wide.view.composer.text).toBe(draft);
  expect(wide.view.composer.submits).toEqual([]);
  expect(wide.view.composer.attachmentCount).toBe(2);
});

it.each([{role:"secondary"}, {other:true}, {duplicate:true}, {hidden:true}])("skips a non-primary or unreliable mount %j", async options => {
  pointer();
  const {view} = await setup(options);
  expect(view.container.querySelector("[data-tool]")).toBeNull();
});

it("follows compact and voice transitions and removes itself on device opt-out", async () => {
  pointer();
  const {view} = await setup();
  const selector = "[data-sp-tools-root]";
  const form = view.container.querySelector("form")!;
  expect(form.querySelector("[data-promptbox-standard-actions] > "+selector)).toBeTruthy();
  form.dataset.promptboxCompact = "";
  await waitFor(() => expect(form.querySelector("[data-promptbox-action-row] > "+selector)).toBeTruthy());
  expect(form.querySelectorAll(selector)).toHaveLength(1);
  form.dataset.promptboxVoiceActive = "";
  await waitFor(() => expect(form.querySelector(selector)).toBeNull());
  delete form.dataset.promptboxVoiceActive;
  await waitFor(() => expect(form.querySelector(selector)).toBeTruthy());
  const key = "superpowers/phone-composer";
  localStorage.setItem(key,"off");
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key })); });
  expect(form.querySelector(selector)).toBeNull();
});

it("opens an existing terminal by key in the invoking pane and keeps the draft", async () => {
  pointer();
  const first = await setup();
  const second = await setup({id:"second",compact:true});
  second.click(tabs);
  expect(screen.getByRole("button",{name:"Info"}).getAttribute("aria-current")).toBe("true");
  fireEvent.click(screen.getByRole("button",{name:/Terminal/}));
  expect(first.selectTab).not.toHaveBeenCalled();
  expect(second.selectTab.mock.calls).toEqual([["tab-B"]]);
  expect(second.closeTab).not.toHaveBeenCalled();
  expect(second.view.navigateCalls).toEqual([]);
  expect(second.view.composer.text).toBe(draft);
  expect(second.view.composer.submits).toEqual([]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("hides the pane without closing a single tab", async () => {
  pointer();
  const {click,close,closeTab,selectTab} = await setup({open:true});
  click(tabs);
  fireEvent.click(screen.getByText("Hide right panel"));
  expect(close).toHaveBeenCalledTimes(1);
  expect(closeTab).not.toHaveBeenCalled();
  expect(selectTab).not.toHaveBeenCalled();
});

it("handles a tab disappearing without falling through to another surface", async () => {
  pointer();
  const {click,selectTab,view} = await setup({stale:true});
  click(tabs);
  fireEvent.click(screen.getByRole("button",{name:/Terminal/}));
  expect(screen.getByRole("status").textContent).toMatch(/no longer available/);
  expect(selectTab).toHaveBeenCalledTimes(1);
  expect(view.navigateCalls).toEqual([]);
  expect(view.composer.text).toBe(draft);
});

it("finds previews newest first and jumps to the exact reply in the current chat", async () => {
  pointer();
  const {click,view} = await setup({blank:true});
  click(tabs);
  expect(screen.getByText(/No tabs yet/)).toBeTruthy();
  fireEvent.click(screen.getByText("Messages"));
  const list = screen.getByRole("navigation");
  const items = within(list).getAllByRole("button");
  expect(items.map(x=>x.querySelector("span span")?.textContent)).toEqual(["It fits","Check the amount","A draft reply","Check the receipt"]);
  expect(items[0]!.textContent).toContain("In view");
  const search = screen.getByRole("searchbox");
  fireEvent.change(search,{target:{value:"DRAFT"}});
  expect(within(list).getAllByRole("button")).toHaveLength(1);
  fireEvent.keyDown(search,{key:"Enter"});
  expect(view.navigateCalls).toEqual([{method:"toThread",threadId:"current",options:{messageSeq:2}}]);
  expect(view.composer.text).toBe(draft);
  expect(view.composer.submits).toEqual([]);
  expect(view.sdkCalls).toEqual([]);
});

it("drops an open picker if its scope changes and never navigates to the previous chat", async () => {
  pointer();
  const {view,click} = await setup();
  click(jump);
  expect(screen.getByText("Check the receipt")).toBeTruthy();
  await view.setComposerScope({kind:"thread",threadId:"other",projectId:"project",environmentId:null});
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(view.navigateCalls).toEqual([]);
  click(jump);
  expect(screen.getByText("No messages yet.")).toBeTruthy();
  await view.setComposerScope({kind:"new-thread",projectId:"project"});
  expect(view.container.querySelector("[data-tool]")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("uses the editor gutter only when the model row is tight and the gutter is free", async () => {
  pointer();
  const { view } = await setup();
  const form = view.container.querySelector("form")!;
  const model = form.querySelector<HTMLElement>("[data-promptbox-expanded-only]")!;
  const field = document.createElement("div");
  field.dataset.promptboxInputRegion = "";
  const editor = document.createElement("div");
  editor.dataset.promptboxEditorScroll = "";
  field.append(editor);
  Object.defineProperty(model, "clientWidth", { value: 194 });
  form.prepend(field);
  const controls = "[data-sp-tools-root]";
  await waitFor(() => expect(field.querySelector(controls)).toBeTruthy());
  const native = document.createElement("button");
  field.append(native);
  await waitFor(() => expect(model.querySelector(controls)).toBeTruthy());
  expect(form.querySelectorAll(controls)).toHaveLength(1);
  native.remove();
  await waitFor(() => expect(field.querySelector(controls)).toBeTruthy());
});

it("honours BB's CSS-only collapsed state and lets a blurred editor collapse", async () => {
  pointer();
  const { view, click } = await setup();
  const form = view.container.querySelector("form")!;
  const model = form.querySelector<HTMLElement>("[data-promptbox-expanded-only]")!;
  const controls = "[data-sp-tools-root]";
  form.dataset.promptboxCollapsed = "";
  await waitFor(() => expect(model.querySelector(controls)).toBeTruthy());
  model.style.display = "none";
  form.dataset.promptboxCollapsed = "narrow";
  await waitFor(() => expect(form.querySelector("[data-promptbox-action-row] > " + controls)).toBeTruthy());
  click(tabs);
  expect(form.querySelector('[aria-haspopup][aria-expanded="true"]')).toBeNull();
  expect(form.querySelectorAll(controls)).toHaveLength(1);
});
