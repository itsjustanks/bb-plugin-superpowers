// @vitest-environment jsdom
import {cleanup, fireEvent, screen, waitFor, within} from "@testing-library/react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {loadPluginApp, renderSlot} from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import {defaultProfile} from "../lib/assistant";
import {initialRules, roles, type RuleState} from "../lib/assistant-rules";
import {project, thread} from "./fixtures";

beforeEach(()=>vi.stubGlobal("IntersectionObserver", class {
  observe() {}
  disconnect() {}
  unobserve() {}
}));
afterEach(()=>{cleanup(); localStorage.clear(); vi.unstubAllGlobals();});

async function mount(leadId="boss", pins?: string[]){
  const loaded=await loadPluginApp(app);
  const ids=["desk","ops","growth","private","old","child"];
  const save=vi.fn((item:RuleState)=>({...item,revision:item.revision+1}));
  const load=vi.fn(({threadId}:{threadId:string})=>({threadId,revision:0,rules:initialRules()}));
  const navigate=vi.fn();
  const view=renderSlot(loaded.threadLists[0]!,{
    activeThreadId:null,activeProjectId:null,isCompactViewport:true,onNavigate:navigate,
    experimental_scrollElement:document.createElement("div"),
  },{
    settings:{language:"English",assistantThreadId:(pins ?? ids).join(",")},
    sidebarThreads:{status:"ready",threads:[
      thread("desk",{projectId:"proj_personal",title:"My desk"}),
      thread("boss",{title:"Release owner"}),thread("ops",{title:"Operations"}),
      thread("growth",{title:"Growth"}),thread("private",{isHidden:true}),
      thread("old",{isArchived:true,archivedAt:10}),thread("child",{parentThreadId:"growth"}),
    ],projects:[project("proj_a","Studio"),{...project("proj_personal","Personal"),isPersonal:true}],sections:[]},
    rpc:{
      assistant_profiles:()=>ids.map(threadId=>({threadId,revision:0,profile:defaultProfile})),
      assistant_inboxes:()=>[],folders_get:()=>({layout:null,revision:0}),
      assistant_roster:()=>[{threadId:"ops",role:"operations"}],
      assistant_rules_get:load, assistant_rules_set:save,
      project_leads_get:()=>({revision:1,replacements:[],picks:[{projectId:"proj_a",threadId:leadId}]}),
    } as never,
  });
  const toggle = await screen.findByRole("button", {name:/Bots and inbox/});
  const menu = () => fireEvent.click(toggle);
  const chart = () => {
    menu();
    fireEvent.click(screen.getByRole("button", {name:"Org chart"}));
  };
  return {view, save, load, navigate, menu, chart, toggle};
}

it("keeps a single idle bot's tasks, inbox and settings available through Tools", async () => {
  const h = await mount("boss", ["desk"]);
  expect(h.toggle.textContent).toBe("Tools");
  h.menu();
  const menu = within(screen.getByRole("dialog"));
  expect(menu.getByRole("button", {name:"Tasks for BB Bot"})).toBeTruthy();
  expect(menu.getByRole("button", {name:/Inbox for BB Bot/})).toBeTruthy();
  expect(menu.getByRole("button", {name:"Settings for BB Bot"})).toBeTruthy();
  expect(menu.queryByRole("button", {name:"Reorder bots"})).toBeNull();
  expect(menu.queryByRole("switch")).toBeNull();
});

it("keeps idle bots to one row and opens a specialist from Team without loading rules", async () => {
  const h = await mount();
  expect(h.toggle.textContent).toBe("Team");
  const primary = screen.getByRole("list", { name:"Bot shortcuts" });
  expect(primary.children).toHaveLength(1);
  expect(screen.queryByText("Upcoming")).toBeNull();
  expect(screen.queryByRole("group", {name:"Pinned assistants"})).toBeNull();
  h.menu();
  const menu = within(screen.getByRole("dialog"));
  expect(menu.getByText(/Ops Manager/)).toBeTruthy();
  expect(menu.queryByText(/private|old|child/)).toBeNull();
  fireEvent.click(menu.getByRole("button", {name:/^Operations/}));
  expect(h.view.inspection.navigateCalls).toMatchObject([{threadId:"ops"}]);
  expect(h.navigate).toHaveBeenCalledOnce();
  expect(h.load).not.toHaveBeenCalled();
  expect(h.save).not.toHaveBeenCalled();
});

it("lets this device keep direct shortcuts without registering duplicate BB rows", async () => {
  const h = await mount();
  h.menu();
  fireEvent.click(screen.getByRole("switch", {name:/shortcuts/}));
  expect(localStorage.getItem("superpowers/team-pins")).toBe("on");
  fireEvent.keyDown(screen.getByRole("dialog"), {key:"Escape"});
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const list = within(screen.getByRole("group", {name:"Pinned assistants"}));
  expect(list.getByRole("button", {name:"Open assistant Operations · Ops Manager"})).toBeTruthy();
  expect(document.querySelectorAll('[data-chat-row="growth"]')).toHaveLength(1);
  fireEvent.click(list.getByRole("button", {name:"Open assistant Growth"}));
  expect(h.view.inspection.navigateCalls).toMatchObject([{threadId:"growth"}]);
  expect(h.navigate).toHaveBeenCalledOnce();
  expect(h.save).not.toHaveBeenCalled();
});

it("respects an existing per-device choice and lets the owner hide extra shortcuts", async () => {
  localStorage.setItem("superpowers/team-pins", "on");
  const h = await mount();
  expect(await screen.findByRole("button", {name:"Open assistant Growth"})).toBeTruthy();
  h.menu();
  fireEvent.click(screen.getByRole("switch", {name:/shortcuts/}));
  expect(document.querySelector(".sp-team-pins")).toBeNull();
  expect(localStorage.getItem("superpowers/team-pins")).toBe("off");
  expect(h.navigate).not.toHaveBeenCalled();
});

it("groups real projects separately from Personal without reading private rules",async()=>{
  const h=await mount();
  h.chart();
  const independent=within(screen.getByRole("region",{name:"Independent · Personal"}));
  expect(independent.getByText("BB Bot")).toBeTruthy();
  expect(independent.queryByText(/Orchestrator/)).toBeNull();
  const team=within(screen.getByRole("region",{name:"Studio"}));
  expect(team.getByText(/Ops Manager/)).toBeTruthy();
  expect(team.queryByText(/private|old|child/)).toBeNull();
  expect(h.load).not.toHaveBeenCalled();
  fireEvent.click(await team.findByRole("button",{name:/Orchestrator.*Release owner/}));
  expect(h.view.inspection.navigateCalls).toMatchObject([{threadId:"boss"}]);
  expect(h.save).not.toHaveBeenCalled();
});

it("shows a pinned orchestrator once, with its separate role",async()=>{
  const h=await mount("ops");
  h.chart();
  const team=within(screen.getByRole("region",{name:"Studio"}));
  expect(await team.findByText(/Orchestrator · Ops Manager/)).toBeTruthy();
  expect(team.getAllByText("Operations")).toHaveLength(1);
  expect(h.load).not.toHaveBeenCalled();
});

it("choosing a specialist role preserves a custom brief and requires an explicit save",async()=>{
  const h=await mount();
  h.chart();
  fireEvent.click(screen.getByRole("button",{name:"Edit role for Growth"}));
  const purpose=await screen.findByLabelText("Purpose") as HTMLTextAreaElement;
  fireEvent.click(screen.getByRole("button",{name:"Marketing Manager"}));
  expect(purpose.value).toEqual(roles.marketing.purpose);
  fireEvent.change(purpose,{target:{value:"Draft the week’s campaign."}});
  fireEvent.click(screen.getByRole("button",{name:"Ops Manager"}));
  expect(purpose.value).toEqual("Draft the week’s campaign.");
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Save"}));
  await waitFor(()=>expect(h.save).toHaveBeenCalledOnce());
  expect(h.save.mock.calls[0]![0]).toMatchObject({threadId:"growth", rules:{
    enabled:false,role:"operations",directory:"selected",apps:[],links:[],purpose:"Draft the week’s campaign.",
  }});
});

it("filters by orchestrator and links only the selected native chat",async()=>{
  const h=await mount();
  h.chart();
  fireEvent.click(screen.getByRole("button",{name:"Briefing for Growth"}));
  fireEvent.click(await screen.findByLabelText("Project orchestrators only"));
  const choices=screen.getAllByRole("button",{name:/^Link /});
  expect(choices).toHaveLength(1);
  expect(choices[0]!.getAttribute("aria-label")).toContain("Release owner");
  fireEvent.click(choices[0]!);
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Save"}));
  await waitFor(()=>expect(h.save).toHaveBeenCalledOnce());
  expect(h.save.mock.calls[0]![0]).toMatchObject({threadId:"growth",rules:{links:["boss"],directory:"selected",enabled:false}});
});

it("opens a bot’s actual workers separately from its recap links",async()=>{
  const h=await mount();
  h.chart();
  const team=within(screen.getByRole("region",{name:"Studio"}));
  expect(team.queryByRole("button",{name:"Delegated work for Operations"})).toBeNull();
  fireEvent.click(team.getByRole("button",{name:"Delegated work for Growth"}));
  fireEvent.click(team.getByRole("button",{name:"child Idle"}));
  expect(h.view.inspection.navigateCalls).toMatchObject([{threadId:"child"}]);
  expect(h.load).not.toHaveBeenCalled();
  expect(h.save).not.toHaveBeenCalled();
});
