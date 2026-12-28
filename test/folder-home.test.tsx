// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { customEntry, defaultLayout, type FolderLayout } from "../lib/folders";
import { project, thread } from "./fixtures";

beforeAll(() => {
  globalThis.IntersectionObserver ??= class {
    observe() {} disconnect() {} unobserve() {}
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage", {key:null}));
});

async function setup({phone=false, shared=false, conflict=false, hasProject=false, refuse=false, channels=false}={}) {
  const layout = defaultLayout({projects:"tabs",sectionFolders:true,archiveFolder:true});
  layout.entries.push(
    {...customEntry("Launch","Folder",{chats:["thr_intro"], projects:hasProject ? ["proj_a"] : []}),id:"launch"},
    {...customEntry("Hidden","Folder",{}),id:"hidden",hidden:true},
  );
  const note = {revision:shared ? "v1" : null, text:shared ? "Short clips" : "", projects:[],
    members:shared ? ["thr_intro"] : [], enabled:shared,canShare:true};
  const actions:Record<string,unknown>[]=[];
  vi.stubGlobal("fetch",vi.fn(async (url:string, init:RequestInit) => {
    expect(url).toMatch(/\/folder-brief$/);
    const cmd=JSON.parse(String(init.body));
    actions.push(cmd);
    if (refuse) return new Response(null,{status:403});
    if (cmd.action==="save") {
      if (conflict) return new Response(null,{status:409});
      Object.assign(note, {text:cmd.text,enabled:cmd.enabled,projects:cmd.projects, revision:"v2"});
    }
    if (cmd.action==="add") return new Response(null,{status:204});
    return Response.json(note);
  }));
  const loaded=await loadPluginApp(app);
  const save=vi.fn(({layout}: {layout:FolderLayout}) =>
    ({ok:true,layout,revision:5,sharing:shared ? {launch:"v1"} : {}}));
  renderSlot(loaded.threadLists[0]!, {activeThreadId:"thr_intro",activeProjectId:null,onNavigate:vi.fn(),
    isCompactViewport:phone,experimental_scrollElement:document.createElement("div")}, {
    settings:{language:"English",foldChildren:true,...(channels ? {projects:"Project channels"} : {})},
    sidebarThreads:{status:"ready",projects:[project("proj_a","Studio"),project("proj_b","Design")],
      threads:[thread("thr_intro",{title:"Intro"}),thread("thr_cut",{title:"Rough cut",projectId:"proj_b"}),
        thread("thr_clip",{title:"Trailer"}),thread("thr_child",{title:"Subtask",parentThreadId:"thr_intro"})],sections:[]},
    rpc:{folders_get:()=>({layout,revision:4}),folders_set:input=>save(input as {layout:FolderLayout}),
      project_leads_get:()=>({revision:1,replacements:[],picks:[{projectId:"proj_a",threadId:"thr_intro"}]})},
  });
  const nav=await screen.findByRole("navigation",{name:"Custom folders"});
  const open=async () => {
    fireEvent.click(within(nav).getByRole("button",{name:/Launch/}));
    const home=await screen.findByRole("region",{name:"Launch folder home"});
    await waitFor(()=>expect(home.querySelector(".sp-home-summary")?.getAttribute("aria-disabled")).toBe("false"));
    return home;
  };
  return {actions,nav,open,save};
}

describe("Folder home", () => {
  it("groups inside a custom folder without including other chats", async () => {
    const {open}=await setup({hasProject:true,channels:true});
    await open();
    const group=screen.getByRole("button",{name:"Collapse Studio"});
    expect(screen.queryByRole("button",{name:"Open Design project"})).toBeNull();
    const studio=screen.getByRole("button",{name:"Open Studio project"});
    await waitFor(()=>expect(studio.dataset.chatId).toBe("thr_intro"));
    expect(document.querySelector('[data-chat-row="thr_clip"]')).toBeTruthy();
    fireEvent.click(group);
    expect(studio.isConnected).toBe(true);
    expect(document.querySelector('[data-chat-row="thr_clip"]')).toBeNull();
    expect(screen.getByRole("region",{name:"Launch folder home"})).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Expand Studio"}));
    expect(document.querySelector('[data-chat-row="thr_clip"]')).toBeTruthy();
  });
  it.each([false,true])("keeps custom folders visible, with no brief reads until opening (phone %s)",async phone=>{
    const {nav,open,actions}=await setup({phone});
    expect(within(nav).queryByText("Hidden")).toBeNull();
    expect(actions).toEqual([]);
    fireEvent.click(screen.getByRole("button",{name:/Needs you/}));
    const home=await open();
    expect(actions).toEqual([{action:"read",folderId:"launch"}]);
    expect(home.querySelector("h3")?.textContent).toBe("Launch");
    expect(document.querySelector('[data-chat-row="thr_intro"]')).toBeTruthy();
    expect(document.querySelector('[data-chat-row="thr_cut"]')).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"All"}));
    expect(home.isConnected).toBe(false);
    expect(screen.queryByRole("button",{name:"Expand Design"})).toBeNull();
    expect(document.querySelector('[data-chat-row="thr_cut"]')).toBeTruthy();
  });
  it.each([false,true])("files only selected chats across searches and confirms sharing separately (shared %s)",async shared=>{
    const {open,actions,save}=await setup({shared,phone:true});
    const home=await open();
    fireEvent.click(within(home).getByRole("button",{name:"Add chats"}));
    const panel=within(await screen.findByRole("dialog"));
    expect(panel.getByRole("checkbox",{name:/Intro/}).hasAttribute("disabled")).toBe(true);
    expect(panel.queryByText("Subtask")).toBeNull();
    fireEvent.click(panel.getByRole("checkbox",{name:/Trailer/}));
    fireEvent.change(panel.getByRole("searchbox"),{target:{value:"design"}});
    expect(panel.queryByText("Trailer")).toBeNull();
    fireEvent.click(panel.getByRole("checkbox",{name:/Rough cut/}));
    fireEvent.click(panel.getByRole("button",{name:"Add (2)"}));
    await waitFor(()=>expect(save).toHaveBeenCalledOnce());
    const update=save.mock.calls[0]![0];
    expect(update).toMatchObject({baseRevision:4});
    expect(update.layout.entries.find(e=>e.id==="launch")?.rule?.chats.sort()).toEqual(["thr_clip","thr_cut","thr_intro"]);
    expect(JSON.stringify(update)).not.toContain("Short clips");
    const added=actions.filter(a=>a.action==="add");
    expect(added).toHaveLength(shared?1:0);
    if(shared) expect(added[0]).toMatchObject({folderId:"launch",expected:"v1",layoutRevision:5,threadIds:expect.arrayContaining(["thr_clip","thr_cut"])});
  });
  it("files just the current rule matches as members after explicit selection and submission", async () => {
    const {open,actions,save}=await setup({shared:true,hasProject:true});
    fireEvent.click(within(await open()).getByRole("button",{name:"Add chats"}));
    const panel=within(await screen.findByRole("dialog"));
    fireEvent.click(panel.getByRole("button",{name:"Select current filter matches (1)"}));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(panel.getByRole("button",{name:"Add (1)"}));
    await waitFor(()=>expect(actions).toContainEqual(expect.objectContaining({action:"add",threadIds:["thr_clip"]})));
    expect(save.mock.calls[0]![0].layout.entries.find(e=>e.id==="launch")?.rule).toMatchObject({
      projects:["proj_a"],chats:["thr_intro","thr_clip"],
    });
  });
  it("requires separate consent for project members and preserves a draft when the save conflicts",async()=>{
    const {open,actions}=await setup({conflict:true,hasProject:true});
    fireEvent.click(within(await open()).getByRole("button",{name:/Folder brief/}));
    const panel=within(await screen.findByRole("dialog"));
    fireEvent.change(panel.getByRole("textbox"),{target:{value:"Keep it short."}});
    expect(panel.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.click(panel.getByRole("checkbox"));
    const projects=panel.getByRole("checkbox",{name:/future chats/}) as HTMLInputElement;
    expect(projects.checked).toBe(false);
    fireEvent.click(projects);
    fireEvent.click(panel.getByRole("button",{name:"Save brief"}));
    expect((await panel.findByRole("alert")).textContent).toContain("changed");
    expect(actions[1]).toMatchObject({action:"save",layoutRevision:4,expected:null,enabled:true,projects:["proj_a"]});
    expect((panel.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Keep it short.");
  });
  it("can keep a private brief without adding anything to a thread or the layout",async()=>{
    const {open,actions,save}=await setup();
    const home=await open();
    fireEvent.click(within(home).getByRole("button",{name:/Folder brief/}));
    const panel=within(await screen.findByRole("dialog"));
    fireEvent.change(panel.getByRole("textbox"),{target:{value:"Use a cool palette."}});
    fireEvent.click(panel.getByRole("button",{name:"Save brief"}));
    await within(home).findByText("Private");
    expect(actions[1]).toMatchObject({enabled:false,projects:[],text:"Use a cool palette."});
    expect(save).not.toHaveBeenCalled();
  });
});
