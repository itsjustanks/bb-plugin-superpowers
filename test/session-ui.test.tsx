// @vitest-environment jsdom
import {cleanup, fireEvent, screen, waitFor, within} from "@testing-library/react";
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {loadPluginApp, renderSlot} from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import {defaultProfile, type AssistantState} from "../lib/assistant";
import type {Switch} from "../lib/provider-sessions";
import {project, thread} from "./fixtures";

beforeAll(() => {
  globalThis.IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => {cleanup(); localStorage.clear();});

const env = {id:"env_demo",name:"Demo",path:null,branchName:null,isWorktree:false,providerId:null,workspaceDisplayKind:null};
const previous = thread("thr_first",{title:"Existing review",createdAt:10,environment:env,isPinned:true,pinnedAt:6,pinSortKey:"a"});
const current = thread("thr_next",{title:"Current review",createdAt:20,environment:env,providerId:"codex"});
const child = thread("thr_nested",{title:"Accessibility",parentThreadId:previous.id,environment:env});
const edge = {from:previous.id,to:current.id,separate:false};
const listProps = {
  activeThreadId:null, activeProjectId:null, isCompactViewport:false, onNavigate:()=>{},
  experimental_scrollElement:document.createElement("div"),
};

async function setup(overrides:Record<string,string|boolean> = {}) {
  const loaded = await loadPluginApp(app);
  const state = {revision:1,links:[edge]};
  const setSwitch = vi.fn((link:Switch) => ({revision:2,links:[link]}));
  const preview = vi.fn(async () => ({
    key: "a".repeat(64), title: previous.title, earlierTitle: previous.title + " · Claude Code",
    pinned: true, currentTitle: current.title, currentPinned: false,
  }));
  const replace = vi.fn(async () => ({ revision: 2, links: [{ ...edge, replaced: true }] }));
  const get = vi.fn(() => state);
  const save = vi.fn(({threadId,profile,revision}:AssistantState) => ({threadId,profile,revision:revision + 1}));
  const options = {
    settings:{language:"English",expandChildren:true,foldChildren:true,compactSearch:true,groupProviderSwitches:true,...overrides},
    sidebarThreads:{status:"ready" as const,threads:[previous,current,child],projects:[project("proj_a","Studio")],sections:[]},
    rpc:{
      folders_get:()=>({layout:null,revision:0}),
      switches_get:get, switch_set:setSwitch, switch_preview:preview, switch_replace:replace,
      assistant_get:()=>({threadId:previous.id,revision:1,profile:{...defaultProfile, name:"Planning desk"}}),
      assistant_set:save,
    } as never,
    sdk:{threads:{experimental_listPluginMetadata:async()=>({threads:[]}),
      search:async()=>({active:{total:0,results:[]},archived:{total:0,results:[]}})} as never},
  };
  return {
    get,save,setSwitch,preview,replace,
    list:(compact=false)=>renderSlot(loaded.threadLists[0]!,{...listProps,isCompactViewport:compact},options),
    header:()=>renderSlot(loaded.threadHeaderRows[0]!,{threadId:current.id,projectId:current.projectId,environment:null},options),
  };
}

const roots = () => Array.from(document.querySelectorAll("[data-chat-row]"),n=>n.getAttribute("data-chat-row"));
const grouped = () => waitFor(()=>expect(roots()).toEqual([current.id]));
const tap = (selector:string) => fireEvent.click(document.querySelector(selector)!);

describe("Navigating provider switches",()=>{
  it("opens a preview for a previous switch and requires an explicit confirmation", async () => {
    const h = await setup();
    h.header();
    fireEvent.click(await screen.findByRole("button", { name: "Provider sessions · 2" }));
    const open = () => fireEvent.click(screen.getByRole("button", { name: /^Replace .*…$/ }));
    open();
    expect(await screen.findByText("Existing review · Claude Code")).toBeTruthy();
    expect(h.preview).toHaveBeenCalledWith({ from: previous.id, to: current.id });
    expect(screen.getByText("Takes the earlier chat’s pinned position.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(document.activeElement?.getAttribute("data-replace-id")).toBe(current.id);
    expect(h.replace).not.toHaveBeenCalled();
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Replace" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.replace).toHaveBeenCalledExactlyOnceWith({
      mode: "confirmed", from: previous.id, to: current.id, key: "a".repeat(64),
    });
    expect(h.setSwitch).not.toHaveBeenCalled();
  });
  it("returns to the list after a stale preview without retrying a change", async () => {
    const h = await setup();
    h.replace.mockRejectedValueOnce(new Error("denied"));
    h.header();
    fireEvent.click(await screen.findByRole("button", { name: "Provider sessions · 2" }));
    fireEvent.click(screen.getByRole("button", { name: /^Replace .*…$/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Replace" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Check both names/);
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /^Replace .*…$/ })).toBe(document.activeElement);
  });
  it("leaves one root, the earlier session and its own children independently addressable",async()=>{
    const view=(await setup()).list(true);
    await grouped();
    tap("[data-chat-row] .sp-disclosure");
    const earlier = document.querySelector('[data-chat-id="thr_first"]')!;
    expect(earlier.textContent).toContain("Earlier");
    expect(earlier.closest(".sp-child-row")!.querySelector(".sp-archive-one")).toBeNull();
    fireEvent.click(earlier);
    tap('[data-chat-id="thr_nested"]');
    tap('[data-chat-row] [data-chat-anchor]');
    expect(view.inspection.navigateCalls.map(c=>c.method === "toThread" ? c.threadId : undefined)).toEqual([previous.id, child.id, current.id]);
  });
  it("keeps the native roots available when grouping is off",async()=>{
    const h=await setup({groupProviderSwitches:false});
    h.list();
    await waitFor(()=>expect(roots()).toHaveLength(2));
    expect(h.get).not.toHaveBeenCalled();
  });
  it("keeps the session picker available for separating and regrouping without an archive action",async()=>{
    const h=await setup();
    h.header();
    const open=await screen.findByRole("button",{name:"Provider sessions · 2"});
    fireEvent.click(open);
    expect(screen.getAllByRole("link").map(a=>a.getAttribute("href"))).toEqual([current.href,previous.href]);
    expect(screen.queryByRole("button",{name:/archive/i})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:/Show separately from/}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.setSwitch).toHaveBeenCalledWith({...edge,separate:true});
    fireEvent.click(open);
    fireEvent.click(screen.getByRole("button",{name:/Group with/}));
    await waitFor(()=>expect(h.setSwitch).toHaveBeenLastCalledWith(edge));
  });
});

describe("Assistant shortcut linked to an earlier session",()=>{
  it("retains one assistant, finds both names and always opens the current chat",async()=>{
    const view=(await setup({assistantThreadId:previous.id})).list(true);
    await grouped();
    expect(await screen.findByText("Planning desk")).toBeTruthy();
    expect(document.querySelectorAll(".sp-assistant")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button",{name:"Search chats"}));
    const input=screen.getByRole("searchbox");
    for(const name of ["Planning desk","Current review"]) {
      fireEvent.change(input,{target:{value:name}});
      expect(roots()).toEqual([current.id]);
      expect(document.querySelector("[data-chat-anchor]")!.textContent).toContain(name);
      tap("[data-chat-anchor]");
    }
    expect(view.inspection.navigateCalls.map(c=>c.method === "toThread" ? c.threadId : undefined)).toEqual([current.id,current.id]);
  });
  it("changes the tagged shortcut only, supports cancelling, and opens a desktop split",async()=>{
    const h=await setup({assistantThreadId:previous.id});
    const view=h.list();
    await grouped();
    const gear=await screen.findByRole("button",{name:"Assistant settings"});
    fireEvent.click(gear);
    fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.click(gear);
    const dialog=within(screen.getByRole("dialog"));
    const field=await dialog.findByRole("textbox",{name:"Sidebar name"});
    fireEvent.change(field,{target:{value:"  My desk  "}});
    fireEvent.click(dialog.getByRole("checkbox",{name:"Open in a split on desktop"}));
    fireEvent.click(dialog.getByRole("button",{name:"Save"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.save).toHaveBeenCalledWith({threadId:previous.id,revision:1,profile:{...defaultProfile,name:"My desk",split:true}});
    expect(screen.getByText("My desk")).toBeTruthy();
    tap(".sp-assistant [data-chat-anchor]");
    expect(view.inspection.navigateCalls).toMatchObject([{threadId:current.id,options:{split:true}}]);
  });
});
