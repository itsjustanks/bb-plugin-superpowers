// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { briefRequest, shortcutKey } from "../lib/visual-briefs";
import { project, thread } from "./fixtures";
import { appendToDraft } from "../lib/composer-action";
import { safeFile } from "../components/chat-files";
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
  open?: boolean; blank?: boolean; compact?: boolean; hidden?: boolean; extras?: boolean; paths?: ReturnType<typeof vi.fn>; rpc?: ReturnType<typeof vi.fn> };
async function setup({ role = "primary", id = "current", other, duplicate, stale, open, blank, compact, hidden, extras, paths, rpc }: Options = {}) {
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
  const preview = vi.fn(() => true);
  const view = renderSlot({ component: () => <div data-app-composer="" data-app-composer-role={role}>
    <div className="grid"><div className="contents"><Banner /></div></div>
    <div data-follow-up-composer-anchor=""><div data-follow-up-composer="" hidden={hidden}>
      <MockForm />{duplicate && <MockForm />}
    </div></div></div> }, {}, {
    ...(extras ? {
      sdk: { threads:{ storagePaths:paths }, environments:{paths} } as never,
      sidebarThreads: { status:"ready" as const, threads:[
        thread(id,{projectId:"project"}), thread("hidden",{isHidden:true}),
        thread("archived",{isArchived:true}), thread("other",{title:"Weekly report", isPinned:true,providerId:"codex"})],
        projects:[project("proj_a","Reports")],sections:[] },
      openFilePreview: preview, rpc: {thread_apps:rpc ?? vi.fn()},
    } : {}),
    composer: { text:draft, attachmentCount:2,
      scope:{ kind:"thread", threadId:id, projectId:"project", environmentId:extras ? "worktree" : null } },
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
  const click = (name?: RegExp) => {
    fireEvent.click(query.getByRole("button",{name:"Chat tools"}));
    if (name) fireEvent.click(screen.getByRole("button",{name}));
  };
  return { view, query, selectTab, close, closeTab, click, preview };
}
const tabs = /Panel tabs/;
const jump = /Messages/;

it("remains absent on desktop and unmounts on pointer change without altering the native draft", async () => {
  const touch = pointer(false);
  const { query, view } = await setup();
  const send = query.getByText("Send");
  expect(query.queryByRole("button",{name:"Chat tools"})).toBeNull();
  touch(true);
  expect(query.getByRole("button",{name:"Chat tools"}).getAttribute("type")).toBe("button");
  touch(false);
  expect(query.queryByRole("button",{name:"Chat tools"})).toBeNull();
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
  const tool = {name:"Chat tools"};
  expect(screen.queryByRole("button", tool)).toBeNull();
  fireEvent.click(choice);
  expect(localStorage.getItem("superpowers/desktop-chat-tools")).toBe("on");
  expect(screen.getAllByRole("button", tool)).toHaveLength(1);
  fireEvent.click(wide.query.getByRole("button", tool));
  expect(document.activeElement).toBe(screen.getByRole("searchbox", {name:"Find a message preview"}));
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
  localStorage.setItem("superpowers/phone-composer", "off");
  act(() => { window.dispatchEvent(new StorageEvent("storage",{key:"superpowers/phone-composer"})); });
  expect(form.querySelector(selector)).toBeTruthy();
  const key = "superpowers/phone-chat-tools";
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

it("moves keyboard focus into the monitor and back to this composer's trigger", async () => {
  pointer();
  const session = {id:"test-desktop",backend:"desktop",hostId:"host_1",createdAt:1,expiresAt:9e12};
  const request = vi.fn().mockResolvedValueOnce(Response.json({
    automation:true,bridge:"connected",chatMachine:"Build",choices:[],sessions:[session],
  })).mockResolvedValueOnce(Response.json({state:"ready"}));
  vi.stubGlobal("fetch",request);
  vi.spyOn(HTMLElement.prototype,"getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  const { query,click,view }=await setup();
  const trigger=query.getByRole("button",{name:"Chat tools"});
  click(/^Browser/);
  fireEvent.click(await screen.findByRole("button",{name:/BB Desktop/}));
  const dismiss=await screen.findByRole("button",{name:"Close monitor"});
  await waitFor(()=>expect(document.activeElement===dismiss).toBe(true));
  fireEvent.click(dismiss);
  await waitFor(()=>expect(document.activeElement===trigger).toBe(true));
  expect(view.composer.text).toBe(draft);
  expect(view.composer.submits).toEqual([]);
  expect(request.mock.calls.map(c=>JSON.parse(c[1].body).action)).toEqual(["health","watch"]);
});

it("presents ten on-demand tools without requesting files, tasks, history or connections on open", async () => {
  pointer();
  const rpc = vi.fn(), paths = vi.fn();
  const { click,view } = await setup({ extras:true, paths, rpc });
  expect(view.container.querySelectorAll("[data-tool]")).toHaveLength(1);
  click();
  expect(document.querySelectorAll("button[data-action]")).toHaveLength(10);
  expect(document.querySelector('[data-action="context"]')?.textContent).toContain("Chat context");
  expect(document.querySelector('[data-action="browser"]')?.textContent).toContain("Browser");
  expect(document.querySelector('[data-action="outputs"]')?.textContent).toContain("Pinned outputs");
  expect(document.querySelector('[data-action="tasks"]')?.textContent).toContain("Tasks");
  expect(view.sdkCalls).toEqual([]);
  expect(paths).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("inserts an exact cross-project chat pill and keeps attachments",async()=>{
  pointer();
  const {click,view} = await setup({extras:true});
  click(/Mention a chat/);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"report"}});
  expect(screen.queryByText("archived")).toBeNull();
  expect(screen.queryByText("hidden")).toBeNull();
  expect(screen.getByText(/Reports.*Pinned/)).toBeTruthy();
  fireEvent.click(screen.getByText("Weekly report"));
  expect(view.composer.text).toBe(draft+" @thread:other ");
  expect(view.composer.draft.mentions[0]).toMatchObject({kind:"thread",threadId:"other",projectId:"proj_a",
    from:draft.length+1,to:draft.length+1+"@thread:other".length});
  expect(view.composer.attachmentCount).toBe(2);
  expect(view.composer.submits).toEqual([]);
});

it("uses BB file preview on the current environment only and rejects unsafe paths", async () => {
  pointer();
  const paths = vi.fn(async ({environmentId}) => ({paths:[
    {kind:"file",path:environmentId?"src/app.tsx":"screens/home.png",name:environmentId?"app.tsx":"home.png"},
    {kind:"file",path:"../private",name:"private"},
  ],truncated:false}));
  const { click,view,preview } = await setup({extras:true,paths});
  click(/^Files/);
  expect(await screen.findByText("home.png")).toBeTruthy();
  expect(paths.mock.calls[0]?.[0]).toMatchObject({threadId:"current",limit:30,includeDirectories:false});
  expect(paths.mock.calls[0]?.[0]).not.toHaveProperty("query");
  expect(screen.queryByText("private")).toBeNull();
  fireEvent.click(screen.getByText("Workspace"));
  expect(screen.queryByText("home.png")).toBeNull();
  fireEvent.click(await screen.findByRole("button",{name:"Preview src/app.tsx"}));
  expect(paths.mock.calls[1]?.[0]).toMatchObject({environmentId:"worktree",folders:"main",includeFiles:true});
  expect(paths.mock.calls[1]?.[0]).not.toHaveProperty("query");
  expect(preview).toHaveBeenCalledWith({target:{kind:"workspace",path:"src/app.tsx",environmentId:"worktree"},location:null});
  expect(view.composer.text).toBe(draft);
  expect(view.composer.submits).toEqual([]);
});

it("inserts an attachment reference without reading or uploading it", async () => {
  pointer();
  const paths = vi.fn(async () => ({paths:[{kind:"file",path:"folder/a.md",name:"a.md"}],truncated:false}));
  const {click,view,preview} = await setup({extras:true,paths});
  click(/^Files/);
  fireEvent.click(await screen.findByRole("button",{name:"Mention folder/a.md"}));
  expect(view.composer.draft.mentions[0]).toMatchObject({kind:"path",path:"folder/a.md",source:"thread-storage",entryKind:"file"});
  expect(view.composer.attachmentCount).toBe(2);
  expect(preview).not.toHaveBeenCalled();
  expect(view.composer.submits).toEqual([]);
});

it.each(["../other","dir/../x","\\\\machine","/root/b","C:/Windows","a//b","a\u0000b"])("rejects a nonrelative or unsafe file %j",path=>{
  expect(safeFile({path,name:"test"})).toBe(false);
});

it("drops a late file response on a pane change",async()=>{
  pointer();
  let finish!: (data: unknown)=>void;
  const paths=vi.fn((_args: {signal: AbortSignal})=>new Promise(resolve=>{finish=resolve;}));
  const {click,view}=await setup({extras:true,paths});
  click(/^Files/);
  await waitFor(()=>expect(paths).toHaveBeenCalledOnce());
  const signal=paths.mock.calls[0]![0]!.signal;
  await view.setComposerScope({kind:"thread",threadId:"other",projectId:"project",environmentId:"worktree"});
  expect(signal.aborted).toBe(true);
  await act(async()=>finish({paths:[{kind:"file",name:"stale",path:"stale"}]}));
  expect(screen.queryByText("stale")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(view.composer.submits).toEqual([]);
});

it("keeps voice input editable, asks before inserting and never sends",async()=>{
  pointer();
  const { click,view }=await setup();
  click(/^Voice note/);
  const input=screen.getByRole("textbox",{name:"Voice note"});
  expect(screen.getByText("Add to draft").hasAttribute("disabled")).toBe(true);
  fireEvent.change(input,{target:{value:"Another idea"}});
  expect(view.composer.text).toBe(draft);
  fireEvent.click(screen.getByRole("button",{name:"Back to Chat tools"}));
  fireEvent.click(screen.getByText("Voice note"));
  expect(screen.getByDisplayValue("Another idea")).toBeTruthy();
  fireEvent.click(screen.getByText("Add to draft"));
  expect(view.composer.text).toBe(draft+"\n\nAnother idea");
  expect(view.composer.submits).toEqual([]);
});

it("only appends the selected brief",async()=>{
  pointer();
  const {click,view}=await setup();
  click(/^Inline brief/);
  fireEvent.click(screen.getByText("Review the work"));
  expect(view.composer.text.startsWith(draft+"\n\nReview this chat")).toBe(true);
  expect(view.composer.submits).toEqual([]);
});

it("shows visual and browser shortcuts from the same picker in Chat tools",async()=>{
  pointer();
  const prompt = "Plot our results.";
  localStorage.setItem(shortcutKey("test-plugin"), JSON.stringify([{name:"My chart", prompt}]));
  const {click,view}=await setup();
  click(/^Inline brief/);
  expect(screen.getByText("Compare screenshots")).toBeTruthy();
  expect(screen.getByText("Make a cut list")).toBeTruthy();
  expect(screen.getByText("Check a release")).toBeTruthy();
  expect(screen.getByText("Review email")).toBeTruthy();
  expect(screen.getByText("Explore results")).toBeTruthy();
  fireEvent.click(screen.getByText("My chart"));
  expect(view.composer.text).toBe(draft+"\n\n"+briefRequest(prompt));
  expect(view.composer.submits).toEqual([]);
});

it("shows Gateway access separately from provider configuration and retries wrong-owner results",async()=>{
  pointer();
  const data={threadId:"current",projectId:"project",gateway:true,provider:"ok",truncated:false,
    apps:[{name:"Reports",source:"gateway",on:false},{name:"Billing",source:"codex-config",on:null}]};
  const rpc=vi.fn().mockResolvedValueOnce({...data,threadId:"other"}).mockResolvedValueOnce(data);
  const {click,view}=await setup({extras:true,rpc});
  click(/^MCP connections/);
  expect(await screen.findByText("Connections unavailable.")).toBeTruthy();
  expect(screen.queryByText("Billing")).toBeNull();
  fireEvent.click(screen.getByText("Refresh"));
  expect(await screen.findByText("Configured")).toBeTruthy();
  expect(screen.getByText("Off")).toBeTruthy();
  expect(rpc.mock.calls[0]![0]).toMatchObject({threadId:"current",projectId:"project"});
  expect(view.composer.text).toBe(draft);
  expect(view.composer.submits).toEqual([]);
});

it("rejects any draft whose editor, thread, project or environment has changed",()=>{
  const owner={kind:"thread" as const,key:"a",threadId:"t",environmentId:"env",projectId:"p"};
  const insert=vi.fn();
  for(const change of [{key:"b"},{threadId:"other"},{projectId:"other"},{environmentId:"other"},{kind:"queued-message"}]){
    const editor={...owner,...change};
    expect(appendToDraft({key:editor.key,scope:editor,insert} as never,owner,"test")).toBe(false);
  }
  expect(insert).not.toHaveBeenCalled();
});

it("drafts an MCP result card request without copying server data, calling tools or submitting", async () => {
  pointer();
  const rpc = vi.fn().mockResolvedValue({threadId:"current",projectId:"project",gateway:true,
    provider:"ok",truncated:false,apps:[{name:"Private connection",source:"gateway",on:true}]});
  const {click,view} = await setup({extras:true,rpc});
  click(/^MCP connections/);
  expect(await screen.findByText("On for this chat")).toBeTruthy();
  fireEvent.click(screen.getByText("Visualize last result"));
  expect(view.composer.text.startsWith(draft+"\n\nShow the latest MCP tool result")).toBe(true);
  expect(view.composer.text).toContain("Gen UI card");
  expect(view.composer.text).toContain("copyable reply");
  expect(view.composer.text).toContain("Open in Slashy for a verified matching open_in_slashy");
  expect(view.composer.text).toContain("Copy draft");
  expect(view.composer.text).not.toMatch(/https?:|SHOW_DRAFTS/);
  expect(view.composer.text).not.toContain("Private connection");
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(view.composer.submits).toEqual([]);
});

it("keeps app discovery on demand and drafts only the chosen server and view", async () => {
  pointer();
  const rpc = vi.fn().mockResolvedValue({threadId:"current",projectId:"project",gateway:true,
    provider:"ok",truncated:false,apps:[{name:"charts",source:"gateway",on:true},{name:"notes",source:"gateway",on:false}]});
  const sent:string[]=[];
  vi.stubGlobal("fetch",vi.fn(async (_:string,request:RequestInit)=>{
    const op=JSON.parse(String(request.body));
    expect(op.connection).toBe("charts");
    sent.push(op.action);
    return {ok:true,json:async()=>({apps:["summary"],host:"example.org",token:"e".repeat(64)})};
  }));
  const {click,view} = await setup({extras:true,rpc});
  click(/^MCP connections/);
  fireEvent.click(await screen.findByText("Interactive MCP apps"));
  const choice = await screen.findByText("Check for apps · charts");
  expect(sent).toEqual([]);
  expect(screen.queryByText("Check for apps · notes")).toBeNull();
  fireEvent.click(choice);
  fireEvent.click(await screen.findByText("Ask in chat"));
  expect(view.composer.text).toContain('::mcp-app{server="charts" tool="summary"}');
  expect(view.composer.text).not.toContain("e".repeat(64));
  expect(view.composer.submits).toEqual([]);
  expect(sent).toEqual(["discover","close"]);
});

it("drafts an offline list request even with no gateway",async()=>{
  pointer();
  const rpc=vi.fn().mockRejectedValue(new Error("Unavailable"));
  const {click,view}=await setup({extras:true,rpc});
  click(/^MCP connections/);
  fireEvent.click(await screen.findByText("Make a searchable list"));
  expect(view.composer.text).toContain("mcp-result JSON code fence");
  expect(view.composer.text).toContain("Don’t call tools");
  expect(view.composer.submits).toEqual([]);
});
