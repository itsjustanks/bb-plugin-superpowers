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

async function mount(leadId="boss"){
  const loaded=await loadPluginApp(app);
  const ids=["desk","ops","growth","private","old","child"];
  const save=vi.fn((item:RuleState)=>({...item,revision:item.revision+1}));
  const load=vi.fn(({threadId}:{threadId:string})=>({threadId,revision:0,rules:initialRules()}));
  const navigate=vi.fn();
  const view=renderSlot(loaded.threadLists[0]!,{
    activeThreadId:null,activeProjectId:null,isCompactViewport:true,onNavigate:navigate,
    experimental_scrollElement:document.createElement("div"),
  },{
    settings:{language:"English",assistantThreadId:ids.join(",")},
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
  await screen.findByRole("button",{name:"Open assistant Operations · Ops Manager"});
  const chart=()=>fireEvent.click(screen.getByRole("button",{name:"Open team org chart"}));
  return {view,save,load,navigate,chart};
}

it("opens a specialist through a compact shortcut and preserves native navigation",async()=>{
  const h=await mount();
  const toggle=screen.getByRole("button",{name:"Show team shortcuts"});
  fireEvent.click(toggle);
  expect(screen.queryByRole("button",{name:/Open assistant/})).toBeNull();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("button",{name:"Open assistant Growth"}));
  expect(h.view.inspection.navigateCalls).toMatchObject([{threadId:"growth"}]);
  expect(h.navigate).toHaveBeenCalledOnce();
  expect(h.save).not.toHaveBeenCalled();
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
