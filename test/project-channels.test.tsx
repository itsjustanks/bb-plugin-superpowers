// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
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

async function setup(touch = false, options: Record<string, boolean | string> = {}, active: string | null = "thr_leaf", pick?:string) {
  const registration = (await loadPluginApp(app)).threadLists[0]!;
  const onNavigate = vi.fn();
  const threads = [
    thread("thr_beta", {title: "Prototype", projectId:"proj_b", isPinned:true}),
    thread("thr_new", {title:"Planning", updatedAt: 9e12}),
    thread("thr_pin", {title:"Rollout", isPinned:true}),
    thread("thr_leaf", {parentThreadId:"thr_pin",title:"Test build",hasPendingInteraction:true}),
  ];
  const view = renderSlot(registration, {
    activeThreadId:active, activeProjectId:null, onNavigate, isCompactViewport:touch,
    experimental_scrollElement:document.createElement("div"),
  },{
    settings:{ language:"English", projects:"Project channels", ...options },
    sidebarThreads:{ status:"ready",threads,projects:[project("proj_b","Studio"),project("proj_a","Launch")],sections:[] },
    rpc:{project_leads_get:()=>({revision:0,replacements:[],picks:pick?[{projectId:"proj_a",threadId:pick}]:[]}),folders_get:()=>({layout:null,revision:0})},
  });
  await waitFor(()=>expect(view.container.querySelector('[data-sp-channel="proj_a"] [data-channel-name]')?.getAttribute("title"))
    .toContain(pick==="thr_new"?"Planning":"Rollout"));
  return { view, onNavigate };
}
const button=(name:string)=>screen.getByRole("button",{name});
const ids=(el:Element)=>[...el.querySelectorAll("[data-chat-row]")].map(v=>v.getAttribute("data-chat-row"));
it.each([false,true])("keeps pins in their projects, opens the active branch and separates navigation from disclosure (touch %s)",async touch=>{
  const {view,onNavigate}=await setup(touch);
  const groups=view.container.querySelectorAll("[data-sp-channel]");
  expect([...groups].map(g=>g.getAttribute("data-sp-channel"))).toEqual(["proj_a","proj_b"]);
  const root = button("Open Launch project");
  expect(root.dataset.chatId).toBe("thr_pin");
  expect(root.title).toContain("Project orchestrator (Rollout) · 2 threads");
  expect(root.querySelector(".sp-channel-meta")?.textContent).toContain("Rollout");
  expect(button("Launch · 2 threads").textContent).toContain("2");
  expect(ids(groups[0]!)).toEqual(["thr_new"]);
  expect(groups[0]!.querySelector('[data-chat-id="thr_leaf"]')).toBeTruthy();
  expect(groups[0]!.querySelectorAll('[data-chat-id="thr_pin"]')).toHaveLength(1);
  expect(screen.queryByRole("button",{name:"Collapse Pinned"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Expand Studio"})).toBeNull();
  expect(groups[1]!.querySelector(".sp-channel-count,.sp-channel-caret")).toBeNull();
  expect(ids(groups[1]!)).toEqual([]);
  expect(view.inspection.navigateCalls).toEqual([]);
  expect(onNavigate).not.toHaveBeenCalled();
  fireEvent.click(button("Collapse Launch"));
  expect(ids(groups[0]!)).toEqual([]);
  expect(root.getAttribute("aria-current")).toBe("page");
  expect(root.textContent).not.toContain("Lead ·");
  expect(groups[0]!.querySelector('[data-chat-id="thr_leaf"]')).toBeNull();
  fireEvent.click(root);
  expect(ids(groups[0]!)).toEqual(["thr_new"]);
  expect(onNavigate).toHaveBeenCalledOnce();
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_pin"}]);
});
it("keeps pins outside when asked and still lets a pins-only project open its home",async()=>{
  const {view}=await setup(false,{pinsOutsideProjects:true});
  expect(button("Collapse Pinned")).toBeTruthy();
  expect(ids(view.container.querySelector('[data-sp-channel="pinned"]')!).sort()).toEqual(["thr_beta","thr_pin"]);
  fireEvent.click(button("Open Studio project"));
  expect(view.container.querySelectorAll('[data-chat-row="thr_beta"]')).toHaveLength(1);
  expect(view.inspection.navigateCalls).toHaveLength(1);
});
it("moves by keyboard between channel names and their chats, remembering explicit expansion",async()=>{
  const {view}=await setup(false,{},null);
  const launch=button("Open Launch project");
  const studio=button("Open Studio project");
  launch.focus();
  fireEvent.keyDown(launch,{key:"ArrowDown"});
  expect(document.activeElement).toBe(studio);
  fireEvent.keyDown(studio,{key:"ArrowRight"});
  expect(document.activeElement).toBe(studio);
  fireEvent.keyDown(studio,{key:"ArrowUp"});
  fireEvent.keyDown(launch,{key:"ArrowRight"});
  fireEvent.keyDown(launch,{key:"ArrowRight"});
  const link=within(view.container.querySelector<HTMLElement>('[data-sp-channel="proj_a"]')!).getByRole("link",{name:/Test build/});
  expect(document.activeElement).toBe(link);
  fireEvent.keyDown(link,{key:"ArrowLeft"});
  expect(document.activeElement).toBe(launch);
  view.unmount();
  await setup(false,{},null);
  expect(button("Collapse Launch")).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Expand Studio"})).toBeNull();
});
it("keeps a project home reachable when its only chat is already in the bot strip",async()=>{
  const {view,onNavigate}=await setup(false,{assistantThreadId:"thr_beta"});
  expect(view.container.querySelectorAll('[data-chat-row="thr_beta"]')).toHaveLength(1);
  const launch=button("Open Studio project");
  expect(screen.queryByRole("button",{name:"Expand Studio"})).toBeNull();
  fireEvent.click(launch);
  expect(onNavigate).toHaveBeenCalledOnce();
  expect(view.inspection.navigateCalls.at(-1)).toMatchObject({method:"toThread",threadId:"thr_beta"});
});

it("keeps the chosen lead independent of the active child, pins, filters and a separate group",async()=>{
  const {view}=await setup(false,{pinsOutsideProjects:true},"thr_leaf","thr_new");
  fireEvent.click(button("Open Launch project"));
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_new"}]);
});
it("starts only an unsent native draft in an empty project and can still reach its archive",async()=>{
  const registration=(await loadPluginApp(app)).threadLists[0]!;
  const view=renderSlot(registration,{activeThreadId:null,activeProjectId:null,onNavigate:vi.fn(),isCompactViewport:true,
    experimental_scrollElement:document.createElement("div")},{
    settings:{language:"English",projects:"Project channels"},sidebarThreads:{status:"ready",threads:[thread("thr_old",{isArchived:true,archivedAt:1})],
      projects:[project("proj_a","Launch")],sections:[]},
    rpc:{folders_get:()=>({layout:null,revision:0}),project_leads_get:()=>({revision:0,picks:[],replacements:[]})},
  });
  expect(view.inspection.navigateCalls).toEqual([]);
  fireEvent.click(screen.getByText("Projects without chats"));
  fireEvent.click(screen.getByTitle("Start a chat in Launch"));
  fireEvent.click(button("Open Launch project"));
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toCompose",options:{focusPrompt:false}},
    {method:"toPluginPanel",path:"project",options:{subPath:"proj_a"}}]);
});

it("keeps a surviving child browsable and offers an unsent lead draft if its parent was archived",async()=>{
  const registration=(await loadPluginApp(app)).threadLists[0]!;
  const view=renderSlot(registration,{activeThreadId:null,activeProjectId:null,onNavigate:vi.fn(),isCompactViewport:false,
    experimental_scrollElement:document.createElement("div")},{
    settings:{language:"English",projects:"Project channels"},sidebarThreads:{status:"ready",
      threads:[thread("thr_leaf",{parentThreadId:"thr_old",title:"Keep reviewing"})],
      projects:[project("proj_a","Launch")],sections:[]},
    rpc:{folders_get:()=>({layout:null,revision:0}),project_leads_get:()=>({revision:0,picks:[],replacements:[]})},
  });
  await screen.findByText("Start a chat");
  expect(view.inspection.navigateCalls).toEqual([]);
  // A single project is expanded automatically.
  fireEvent.click(button("Collapse Launch"));
  expect(ids(view.container)).toEqual([]);
  fireEvent.click(button("Expand Launch"));
  expect(ids(view.container)).toEqual(["thr_leaf"]);
  expect(view.inspection.navigateCalls).toEqual([]);
  fireEvent.click(button("Open Launch project"));
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toCompose",options:{focusPrompt:false}}]);
  expect(ids(view.container)).toEqual(["thr_leaf"]);
});

it("opens a single chat directly without a disclosure or duplicating it as a child", async()=>{
  const {view}=await setup(false,{},"thr_beta");
  const studio=button("Open Studio project");
  expect(studio.getAttribute("aria-current")).toBe("page");
  expect(studio.getAttribute("title")).toContain("Prototype");
  expect(studio.closest("[data-sp-channel]")?.querySelector("ul, .sp-channel-toggle, .sp-channel-count")).toBeNull();
  fireEvent.click(studio);
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_beta"}]);
});
it("keeps sibling parents and their own branches separate after a project orchestrator change",async()=>{
  const {view}=await setup(false,{},"thr_new","thr_new");
  const group=view.container.querySelector('[data-sp-channel="proj_a"]')!;
  expect(button("Open Launch project").getAttribute("data-chat-id")).toBe("thr_new");
  expect(button("Open Launch project").title).toContain("Project orchestrator (Planning)");
  expect(ids(group)).toEqual(["thr_pin"]);
  expect(group.querySelector('[data-chat-id="thr_leaf"]')).toBeNull();
  fireEvent.click(group.querySelector<HTMLButtonElement>("[data-chat-row] .sp-disclosure")!);
  expect(group.querySelector('[data-chat-id="thr_leaf"]')?.getAttribute("data-chat-parent")).toBe("thr_pin");
});

it("keeps the activity count separate from the disclosure and jumps to the exact child",async()=>{
  const {view}=await setup();
  fireEvent.click(button("Collapse Launch"));
  fireEvent.click(button("Launch · 2 threads"));
  const sheet=within(screen.getByRole("dialog"));
  expect(sheet.getByText("Test build")).toBeTruthy();
  expect(sheet.getByText("Planning")).toBeTruthy();
  expect(sheet.queryByText("Prototype")).toBeNull();
  expect(sheet.queryByText("Rollout")).toBeNull();
  fireEvent.change(sheet.getByRole("searchbox"),{target:{value:"build"}});
  expect(sheet.queryByText("Planning")).toBeNull();
  expect(view.inspection.navigateCalls).toHaveLength(0);
  fireEvent.click(sheet.getByText("Test build"));
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_leaf"}]);
});
