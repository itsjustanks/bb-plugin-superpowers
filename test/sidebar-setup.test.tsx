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

async function setup(list: (options: { signal: AbortSignal }) => Promise<unknown>, settings: Record<string,boolean> = {},
  plugins: () => Promise<unknown> = async()=>({plugins:[]})) {
  const loaded = await loadPluginApp(app);
  const section = loaded.settingsSections.find(s => s.id === "sidebar-setup")!;
  const set = vi.fn(), reset = vi.fn();
  const view = renderSlot(section, {}, {
    settings,
    sdk: { plugins: {list:plugins as never}, system: { uiPreferences: { list: list as never, set, reset } } },
  });
  return { view, set, reset };
}

it("recommends Generative UI only when absent and sends the user to BB to manage it",async()=>{
  const list=vi.fn<()=>Promise<unknown>>()
    .mockResolvedValueOnce({plugins:[{id:"other-private-name",enabled:true,status:"running"}]})
    .mockResolvedValueOnce({plugins:[{id:"genui",enabled:false,status:"disabled"}]})
    .mockResolvedValueOnce({plugins:[{id:"genui",enabled:true,status:"error"}]})
    .mockResolvedValueOnce({plugins:[{id:"genui",enabled:true,status:"running"}]})
    .mockRejectedValueOnce(Error("private data"));
  const {view,set,reset}=await setup(async()=>saved("superpowers/chats","superpowers/adaptive"),{},list);
  expect(await screen.findByText(/Recommended companion/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("other-private-name");
  expect(view.inspection.navigateCalls).toHaveLength(0);
  fireEvent.click(screen.getByRole("button",{name:"Open Plugins"}));
  expect(view.inspection.navigateCalls[0]).toEqual({method:"experimental_toSettings",target:{section:"plugins"}});
  const refresh=()=>fireEvent.click(screen.getByRole("button",{name:"Check Generative UI again"}));
  for(const label of [/installed but disabled/,/needs attention/,/is running/]) {
    refresh();
    expect(await screen.findByText(label)).toBeTruthy();
    expect(screen.queryByText(/Recommended companion/)).toBeNull();
  }
  fireEvent.click(screen.getByRole("button",{name:"Manage Generative UI"}));
  expect(view.inspection.navigateCalls[1]).toEqual({method:"experimental_toPluginManagement",pluginId:"genui"});
  refresh();
  expect(await screen.findByText(/Couldn’t check Generative UI/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("private data");
  expect(set).not.toHaveBeenCalled();
  expect(reset).not.toHaveBeenCalled();
  expect(list).toHaveBeenCalledTimes(5);
});

it("reports BB choices separately, never claims Automatic and opens Appearance only on demand", async () => {
  const list = vi.fn(async () => saved("chat-sidebar/chats", "__automatic__"));
  const { view, set, reset } = await setup(list, { expandChildren: false });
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

it("leaves a fresh sidebar ready to open subthreads without a setup reminder", async () => {
  const { set, reset } = await setup(async () => saved("superpowers/chats", "superpowers/adaptive"));
  expect(await screen.findByText(/Both choices/)).toBeTruthy();
  expect(screen.queryByText("Expandable sub-agents")).toBeNull();
  expect(screen.queryByText("Fold sub-agents into their parent chat")).toBeNull();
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

it("checks only known companion badges and keeps installation and activation in BB",async()=>{
  const plugins=vi.fn(async()=>({plugins:[
    {id:"memory",enabled:true,status:"running"}, {id:"bb--mcp-gateway",enabled:false,status:"disabled"},
    {id:"automations",enabled:true,status:"stopped"}, {id:"private-name",enabled:true,status:"running"},
  ]}));
  const {view,set,reset}=await setup(async()=>saved("superpowers/chats","superpowers/adaptive"),{},plugins);
  const memory=await screen.findByRole("button",{name:"Memory · Running"});
  const recap=screen.getByRole("button",{name:"Recap · Find in Plugins"});
  expect(screen.getByRole("button",{name:"MCP connections · Disabled"})).toBeTruthy();
  expect(screen.getByRole("button",{name:"Automations · Check plugin"})).toBeTruthy();
  expect(plugins).toHaveBeenCalledOnce();
  expect(document.body.textContent).not.toContain("private-name");
  fireEvent.click(memory);
  fireEvent.click(recap);
  expect(view.inspection.navigateCalls).toEqual([
    {method:"experimental_toPluginManagement",pluginId:"memory"},
    {method:"experimental_toSettings",target:{section:"plugins"}},
  ]);
  expect(set).not.toHaveBeenCalled();
  expect(reset).not.toHaveBeenCalled();
});

it("sets just HTML defaults on request, guarded by the read revision", async () => {
  const key="fileOpener.byExtension";
  const value={html:"other/editor",htm:"__builtin__",png:"file-manager/preview",ts:"another/editor"};
  const list=vi.fn(async()=>({...saved("superpowers/chats","superpowers/adaptive"),
    preferences:{...saved("superpowers/chats","superpowers/adaptive").preferences,[key]:{revision:4,value}}}));
  const {set,reset}=await setup(list);
  const next={...value, html:"superpowers/html-preview",htm:"superpowers/html-preview"};
  const button=await screen.findByRole("button",{name:"Make HTML preview the default"});
  expect(set).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain("other/editor");
  set.mockResolvedValue({key,revision:5,value:next});
  fireEvent.click(button);
  expect(await screen.findByText(/Close existing HTML tabs/)).toBeTruthy();
  expect(set).toHaveBeenCalledOnce();
  expect(set).toHaveBeenCalledWith({key,expectedRevision:4,value:next});
  expect(reset).not.toHaveBeenCalled();
  expect(screen.queryByRole("button",{name:"Make HTML preview the default"})).toBeNull();
});

it("refreshes after a conflicting opener choice without retrying the write", async () => {
  const list=vi.fn(async()=>({preferences:{"fileOpener.byExtension":{revision:2,value:{}}}}));
  const {set}=await setup(list);
  set.mockRejectedValue(new Error("stale and private"));
  fireEvent.click(await screen.findByRole("button",{name:"Make HTML preview the default"}));
  expect(await screen.findByText(/Couldn’t confirm the change/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("stale and private");
  expect(list).toHaveBeenCalledTimes(2);
  expect(set).toHaveBeenCalledOnce();
});
