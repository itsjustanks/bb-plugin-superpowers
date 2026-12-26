// @vitest-environment jsdom
import {cleanup, fireEvent, screen, waitFor, within} from "@testing-library/react";
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {loadPluginApp, renderSlot} from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import {defaultProfile, type AssistantState} from "../lib/assistant";
import {initialRules, roles, type RuleState} from "../lib/assistant-rules";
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
const child = thread("thr_nested",{title:"Accessibility",parentThreadId:previous.id,environment:env,hasPendingInteraction:true});
const edge = {from:previous.id,to:current.id,separate:false};
const listProps = {
  activeThreadId:null, activeProjectId:null, isCompactViewport:false, onNavigate:()=>{},
  experimental_scrollElement:document.createElement("div"),
};

async function setup(overrides:Record<string,string|boolean> = {},extra:ReturnType<typeof thread>[] = []) {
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
  const saveRules = vi.fn((value:RuleState) => ({...value, revision:value.revision+1}));
  const loadRules = vi.fn(({threadId}:{threadId:string}) => ({threadId,revision:0,rules:initialRules()}));
  const inbox = vi.fn(({threadId}:{threadId:string}) => ({
    threadId,enabled:true,endpoint:null as string|null,revision:0,events:[] as {type:string;reference:string;receivedAt:number}[],
  }));
  const apps = vi.fn(({threadId}:{threadId:string}) => ({threadId, gateway:true, provider:"ok", truncated:false, apps:[
    {source:"codex-config", name:"Calendar", on:null}, {source:"gateway", name:"Calendar", on:false},
  ]}));
  const recap = vi.fn(({sourceId}:{sourceId:string}) => ({id:sourceId, title:"Review", provider:"codex",
    status:"idle", summary:"Awaiting layout review.", generatedAt:1000}));
  const schedules = vi.fn((input:{threadId:string;projectId:string})=>({...input,total:1,
    rows:[{name:"Daily scan", enabled:true,nextRunAt:null,lastRunStatus:"skipped"}]}));
  const memories = vi.fn((input:{threadId:string;projectId:string})=>({...input,total:1,
    rows:[{name:"Remember this",scope:"project",summary:"Use the shorter report",updatedAt:112}]}));
  const profileFor = (threadId:string) => ({threadId,revision:1,
    profile:{...defaultProfile,name:threadId===previous.id?"Planning desk":"Inbox "+threadId}});
  const options = {
    settings:{language:"English",expandChildren:true,foldChildren:true,compactSearch:true,groupProviderSwitches:true,...overrides},
    sidebarThreads:{status:"ready" as const,threads:[previous,current,child,...extra],projects:[project("proj_a","Studio")],sections:[]},
    rpc:{
      folders_get:()=>({layout:null,revision:0}),
      switches_get:get, switch_set:setSwitch, switch_preview:preview, switch_replace:replace,
      assistant_get:({threadId}:{threadId:string})=>profileFor(threadId),
      assistant_profiles:()=>String(overrides.assistantThreadId).split(",").map(profileFor),
      assistant_set:save,
      assistant_inboxes:()=>[{threadId:"mail",count:2}],
      assistant_roster:()=>[], assistant_rules_get:loadRules, assistant_rules_set:saveRules,
      assistant_recap:recap, assistant_apps:apps, bot_schedules:schedules, bot_memories:memories,
    } as never,
    sdk:{plugins:{list:async()=>({plugins:[{id:"genui",enabled:true,status:"running"}]})} as never,
      threads:{experimental_listPluginMetadata:async()=>({threads:[]}),
      search:async()=>({active:{total:0,results:[]},archived:{total:0,results:[]}})} as never},
  };
  return {
    get,save,setSwitch,preview,replace,saveRules,loadRules,apps,recap,inbox,schedules,memories,
    list:(compact=false, activeThreadId:string|null=null)=>renderSlot(loaded.threadLists[0]!,{...listProps,activeThreadId,isCompactViewport:compact},options),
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

  it("can set up a pinned assistant without moving the main shortcut or changing any other chat",async()=>{
    const h=await setup({groupProviderSwitches:false});
    h.list();
    await waitFor(()=>expect(roots()).toHaveLength(2));
    const menu=(id:string)=>fireEvent.contextMenu(document.querySelector(`[data-chat-row="${id}"] [data-chat-anchor]`)!);
    menu(current.id);
    const ordinary=await screen.findByRole("menu");
    expect(within(ordinary).getByRole("menuitem",{name:"Pin as bot"})).toBeTruthy();
    expect(within(ordinary).queryByRole("menuitem",{name:"Bot settings"})).toBeNull();
    fireEvent.keyDown(ordinary,{key:"Escape"});
    menu(previous.id);
    fireEvent.click(await screen.findByRole("menuitem",{name:"Bot settings"}));
    const dialog=within(screen.getByRole("dialog"));
    expect(dialog.queryByRole("tab",{name:"Profile"})).toBeNull();
    fireEvent.click(await dialog.findByRole("switch"));
    fireEvent.click(dialog.getByRole("button",{name:"Reviewer"}));
    fireEvent.click(dialog.getByRole("button",{name:"Save"}));
    await waitFor(()=>expect(h.saveRules).toHaveBeenCalledWith({threadId:previous.id,revision:0,
      rules:{...initialRules(),enabled:true,role:"review",purpose:roles.review.purpose}}));
    expect(h.save).not.toHaveBeenCalled();
    expect(h.replace).not.toHaveBeenCalled();
    expect(roots()).toHaveLength(2);
  });
});

describe("Desktop bot shelf", () => {
  it.each([false, true])("reserves the sticky area for the active layout (compact = %s)", async compact => {
    const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const height = this.matches(".sp-list-dock") ? 108 : this.matches(".sp-list-head") ? 44 : 0;
      return { ...new DOMRect(), height } as DOMRect;
    });
    try {
      const fixture = await setup({ assistantThreadId: previous.id });
      const view = fixture.list(compact);
      const bot = await screen.findByRole("list", {name: "Bot shortcut"});
      expect(bot.closest(".sp-list-dock")).toBeTruthy();
      expect(bot.closest(".sp-list-head")).toBeNull();
      const root = bot.closest<HTMLElement>(".superpowers")!;
      expect(root.style.getPropertyValue("--chat-top")).toBe(compact ? "44px" : "108px");
      expect(listProps.experimental_scrollElement.style.scrollPaddingTop).toBe(compact ? "47px" : "111px");
      expect(document.querySelectorAll(".sp-assistant")).toHaveLength(1);
      view.unmount();
      expect(listProps.experimental_scrollElement.style.scrollPaddingTop).toBe("");
    } finally { bounds.mockRestore(); }
  });
});

describe("Bot shortcut linked to an earlier session",()=>{
  it("applies a focused draft in one click, checks linked status locally and resets only the open tab",async()=>{
    const h = await setup({assistantThreadId:previous.id});
    h.list(true);
    await grouped();
    fireEvent.click(await screen.findByRole("button",{name:"Bot settings"}));
    const dialog=within(screen.getByRole("dialog"));
    const tab=(name:string)=>fireEvent.click(dialog.getByRole("tab",{name}));
    tab("Rules");
    fireEvent.click(await dialog.findByRole("button",{name:"Use focused setup"}));
    expect(document.activeElement).toBe(dialog.getByRole("button",{name:"Bot"}));
    expect((dialog.getByRole("switch") as HTMLInputElement).checked).toBe(true);
    const checked=(name:RegExp)=>(dialog.getByRole("checkbox",{name}) as HTMLInputElement).checked;
    expect(checked(/Focus mode/)).toBe(true);
    expect(checked(/Visual replies/)).toBe(true);
    expect(h.saveRules).not.toHaveBeenCalled();
    tab("Briefing");
    expect(checked(/Check this chat’s latest/)).toBe(true);
    const match=dialog.getByRole("button",{name:/Link Accessibility/});
    expect(match.textContent).toContain("Needs you");
    fireEvent.click(match);
    expect(dialog.getByText(/Needs you/)).toBeTruthy();
    expect(h.recap).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button",{name:"Reset"}));
    expect(checked(/Check this chat’s latest/)).toBe(false);
    tab("Rules");
    expect(checked(/Visual replies/)).toBe(true);
    fireEvent.click(dialog.getByRole("button",{name:"Reset"}));
    expect(checked(/Visual replies/)).toBe(false);
    expect(checked(/Focus mode/)).toBe(false);
    fireEvent.click(dialog.getByRole("button",{name:"Cancel"}));
    expect(h.saveRules).not.toHaveBeenCalled();
  });
  it("classic layout · keeps one lead row and reveals other bots, inbox activity and actual children in order",async()=>{
    localStorage.setItem("superpowers/focus-tabs","off");
    const extra=["mail","sales","docs","other"].map(id=>thread(id));
    const h=await setup({assistantThreadId:[previous.id,"mail","sales","docs"].join(",")},extra);
    const view=h.list(true);
    const group=await screen.findByRole("list",{name:"Bot shortcuts"});
    await waitFor(()=>expect(roots()).toEqual([current.id,"other"]));
    expect(group.dataset.tiles).toBeUndefined();
    const lead=within(group).getByRole("link");
    expect(lead.title).toBe("Planning desk");
    expect(lead.textContent).not.toContain("inbox events");
    const toggle=within(group).getByRole("button",{name:/Show 3 other bots and 2 threads · Bot activity/});
    expect(toggle.dataset.botActivity).toBe("true");
    fireEvent.keyDown(lead,{key:"ArrowRight"});
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.dataset.botActivity).toBeUndefined();
    expect(roots()).toEqual([current.id,"mail","sales","docs","other"]);
    expect(group.querySelector('[data-chat-id="thr_nested"]')).toBeTruthy();
    const others=within(group).getByRole("list",{name:"Other bots"});
    const links=within(others).getAllByRole("link");
    expect(links.map(e=>e.title)).toEqual(["Inbox mail","Inbox sales","Inbox docs"]);
    const mail=links[0]!;
    expect(mail.textContent).toContain("2 pending inbox events");
    fireEvent.keyDown(mail,{key:"ArrowLeft"});
    expect(document.activeElement).toBe(lead);
    fireEvent.keyDown(mail,{key:"ArrowDown"});
    expect(document.activeElement).toBe(links[1]);
    fireEvent.click(mail);
    expect(view.inspection.navigateCalls).toMatchObject([{threadId:"mail"}]);
    fireEvent.click(within(others).getAllByRole("button",{name:"Bot settings"})[0]!);
    expect(await screen.findByDisplayValue("Inbox mail")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab",{name:"Inbox"}));
    expect(await screen.findByRole("button",{name:"Open rules"})).toBeTruthy();
    expect(h.inbox).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Done"}));
    fireEvent.click(toggle);
    expect(roots()).toEqual([current.id,"other"]);
    fireEvent.click(screen.getByRole("button",{name:"Search chats"}));
    expect(document.querySelector(".sp-assistant")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"Inbox sales"}});
    expect(roots()).toEqual(["sales"]);
  });
  it("classic layout · reveals the selected bot family automatically, allowing a local collapse without changing parentage",async()=>{
    localStorage.setItem("superpowers/focus-tabs","off");
    const extra=[thread("mail"),thread("triage",{parentThreadId:"mail"})];
    const h=await setup({assistantThreadId:previous.id+",mail"},extra);
    h.list(false,"triage");
    const mail=await screen.findByTitle("Inbox mail");
    await waitFor(()=>expect(mail.dataset.chatParent).toBe(current.id));
    expect(mail.getAttribute("aria-current")).toBe("page");
    fireEvent.keyDown(mail,{key:"ArrowRight"});
    const triage=document.querySelector<HTMLElement>('[data-chat-id="triage"]')!;
    expect(triage.dataset.chatDepth).toBe("2");
    expect(triage.dataset.chatParent).toBe("mail");
    expect(triage.getAttribute("aria-current")).toBe("page");
    fireEvent.keyDown(triage,{key:"ArrowLeft"});
    expect(document.activeElement).toBe(mail);
    fireEvent.click(screen.getByRole("button",{name:/Hide 1 other bot/}));
    expect(roots()).toEqual([current.id]);
    fireEvent.click(screen.getByRole("button",{name:/Show 1 other bot/}));
    expect(roots()).toEqual([current.id,"mail"]);
    expect(extra[0]!.parentThreadId).toBeNull();
    expect(h.save).not.toHaveBeenCalled();
  });
  it("classic layout · keeps every shortcut reachable even when native child expansion is switched off",async()=>{
    localStorage.setItem("superpowers/focus-tabs","off");
    const h=await setup({assistantThreadId:previous.id+",mail",expandChildren:false},[thread("mail")]);
    h.list();
    const toggle=await screen.findByRole("button",{name:/Show 1 other bot · Bot activity/});
    fireEvent.click(toggle);
    await waitFor(()=>expect(roots()).toEqual([current.id,"mail"]));
    expect(document.querySelector("[data-chat-id]")).toBeNull();
  });
  it("keeps one shortcut for linked provider sessions and skips archived IDs",async()=>{
    (await setup({assistantThreadId:[previous.id,current.id,"stale"].join(",")},[thread("stale",{isArchived:true})])).list(true);
    await grouped();
    expect(await screen.findByText("Planning desk")).toBeTruthy();
    expect(screen.queryByRole("list",{name:"Bot shortcuts"})).toBeNull();
    expect(screen.getByRole("list",{name:"Bot shortcut"})).toBeTruthy();
  });
  it("classic layout · retains one assistant, finds both names and always opens the current chat",async()=>{
    localStorage.setItem("superpowers/focus-tabs","off");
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
    const gear=await screen.findByRole("button",{name:"Bot settings"});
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
    expect(h.saveRules).not.toHaveBeenCalled();
    expect(h.recap).not.toHaveBeenCalled();
    expect(h.apps).not.toHaveBeenCalled();
  });

  it("requires the matching session and an explicit action to copy a one-time signing key", async()=>{
    const h=await setup({assistantThreadId:"mail"},[thread("mail")]);
    h.loadRules.mockImplementation(({threadId})=>({threadId,revision:1,rules:{...initialRules(),enabled:true}}));
    const endpoint="a".repeat(40), signingKey="whsec_"+"A".repeat(43)+"=";
    const clipboard=vi.fn(async (_value:string)=>{});
    const send=vi.fn(async (body:unknown)=>{
      expect(body).toEqual({action:"create",threadId:"mail",revision:0,endpoint:null});
      h.inbox.mockImplementation(({threadId})=>({threadId,enabled:true,endpoint,revision:1,events:[]}));
      return {ok:true,json:async()=>({ok:true,endpoint,signingKey})};
    });
    const old=Object.getOwnPropertyDescriptor(navigator,"clipboard");
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:clipboard}});
    vi.stubGlobal("fetch",async (url:string,init:RequestInit) => {
      expect(url).toBe("/api/v1/plugins/superpowers/http/assistant-events-control");
      const msg=JSON.parse(String(init.body));
      if (msg.action==="view") return {ok:true,json:async()=>h.inbox({threadId:msg.threadId})};
      return send(msg);
    });
    try {
      h.list();
      fireEvent.click(await screen.findByRole("button",{name:"Bot settings"}));
      const dialog=within(screen.getByRole("dialog"));
      const tab=async (name:string)=>fireEvent.click(await dialog.findByRole("tab",{name}));
      await tab("Inbox");
      fireEvent.click(await dialog.findByRole("button",{name:"Create webhook"}));
      const copy=await dialog.findByRole("button",{name:"Copy signing key"});
      expect(send).toHaveBeenCalledTimes(1);
      expect(clipboard).not.toHaveBeenCalled();
      expect(document.body.innerHTML).not.toContain(signingKey);
      fireEvent.click(copy);
      expect(clipboard).toHaveBeenCalledWith(signingKey);
      fireEvent.click(dialog.getByRole("button",{name:"Copy webhook URL"}));
      expect(clipboard).toHaveBeenLastCalledWith(location.origin+"/api/v1/plugins/superpowers/http/assistant-events?inbox="+endpoint);
      await tab("Apps");
      await tab("Inbox");
      fireEvent.click(await dialog.findByRole("button",{name:"Disconnect"}));
      expect(dialog.queryByRole("button",{name:"Copy signing key"})).toBeNull();
      fireEvent.click(dialog.getByRole("button",{name:"Go back"}));
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      if (old) Object.defineProperty(navigator,"clipboard",old);
      else Reflect.deleteProperty(navigator,"clipboard");
    }
  });

  it("loads rules for this session only, preserves custom purpose and shows the exact prompt", async()=>{
    const h=await setup({assistantThreadId:previous.id});
    h.list();
    await grouped();
    expect(h.loadRules).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button",{name:"Bot settings"}));
    const dialog=within(screen.getByRole("dialog"));
    fireEvent.keyDown(await dialog.findByRole("tab",{name:"Profile"}), {key:"ArrowRight"});
    const tab=dialog.getByRole("tab",{name:"Rules"});
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab);
    const toggle=await dialog.findByRole("switch");
    expect(h.loadRules).toHaveBeenCalledWith({threadId:current.id});
    expect((toggle as HTMLInputElement).checked).toBe(false);
    fireEvent.click(toggle);
    fireEvent.click(dialog.getByRole("button",{name:"Researcher"}));
    const purpose=dialog.getByRole("textbox",{name:"Purpose"}) as HTMLTextAreaElement;
    expect(purpose.value).toBe(roles.research.purpose);
    fireEvent.change(purpose,{target:{value:"Review the launch."}});
    fireEvent.click(dialog.getByRole("button",{name:"Project lead"}));
    expect(purpose.value).toBe("Review the launch.");
    fireEvent.click(dialog.getByRole("checkbox",{name:/Use disk space/}));
    expect(dialog.queryByText(/Generative UI is running/)).toBeNull();
    fireEvent.click(dialog.getByRole("checkbox",{name:/Focus mode/}));
    fireEvent.click(dialog.getByRole("checkbox",{name:/Visual replies/}));
    expect(await dialog.findByText(/Generative UI is running/)).toBeTruthy();
    const preview=dialog.getByText(/Preview instructions/).parentElement!.querySelector("p")!;
    expect(preview.textContent).toContain("one next action");
    expect(preview.textContent).toContain("one inline card");
    expect(preview.textContent).toContain("Review the launch.");
    expect(preview.textContent).not.toContain("reclaim_status");
    fireEvent.click(dialog.getByRole("button",{name:"Save"}));
    await waitFor(()=>expect(h.saveRules).toHaveBeenCalledWith({threadId:current.id,revision:0,
      rules:{...initialRules(), enabled:true, role:"lead", purpose:"Review the launch.", conserveSpace:false,
        focusReplies:true,visualReplies:true}}));
    expect(h.save).not.toHaveBeenCalled();
    expect(h.recap).not.toHaveBeenCalled();
    expect(h.apps).not.toHaveBeenCalled();
  });

  it("only inserts reviewed recaps and keeps a preference specific to its own connector",async()=>{
    const h=await setup({assistantThreadId:previous.id});
    h.list();
    await grouped();
    fireEvent.click(await screen.findByRole("button",{name:"Bot settings"}));
    const dialog=within(screen.getByRole("dialog"));
    fireEvent.click(await dialog.findByRole("tab",{name:"Briefing"}));
    fireEvent.click(await dialog.findByRole("button",{name:/Link Accessibility/}));
    expect(h.recap).not.toHaveBeenCalled();
    const brief=dialog.getByRole("textbox",{name:"Standing brief"}) as HTMLTextAreaElement;
    fireEvent.click(dialog.getByRole("checkbox",{name:/Check this chat’s latest/}));
    expect(h.recap).not.toHaveBeenCalled();
    expect(dialog.getByRole("button",{name:"Preview this chat’s recap"})).toBeTruthy();
    fireEvent.click(dialog.getByRole("button",{name:/Preview linked recap · Accessibility/}));
    const action=await dialog.findByRole("button",{name:/Add to briefing · Accessibility/});
    expect(h.recap).toHaveBeenCalledWith({threadId:current.id, sourceId:child.id});
    expect(brief.value).toBe("");
    fireEvent.click(action);
    expect(brief.value).toBe("Awaiting layout review.");
    expect(h.apps).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("tab",{name:"Apps"}));
    const route=await dialog.findByRole("combobox",{name:"Calendar · Codex"});
    expect((dialog.getByRole("combobox",{name:"Calendar · BB Gateway"}) as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(route,{target:{value:"ask"}});
    fireEvent.click(dialog.getByRole("button",{name:"Save"}));
    await waitFor(()=>expect(h.saveRules).toHaveBeenCalledWith({threadId:current.id,revision:0,
      rules:{...initialRules(),selfRecap:true,notes:"Awaiting layout review.",links:[child.id],apps:[
        {source:"codex-config",name:"Calendar",mode:"ask"}]}}));
    expect(h.save).not.toHaveBeenCalled();
  });

  it("keeps a failed write open for review and makes no automatic retry",async()=>{
    const h=await setup({assistantThreadId:previous.id});
    h.saveRules.mockImplementationOnce(()=>{throw Error("Stale");});
    h.list();
    await grouped();
    fireEvent.click(await screen.findByRole("button",{name:"Bot settings"}));
    const dialog=within(screen.getByRole("dialog"));
    fireEvent.click(await dialog.findByRole("tab",{name:"Rules"}));
    fireEvent.click(await dialog.findByRole("switch"));
    fireEvent.click(dialog.getByRole("button",{name:"Save"}));
    expect((await dialog.findByRole("alert")).textContent).toContain("Couldn’t save");
    expect((dialog.getByRole("switch") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(dialog.getByRole("button",{name:"Cancel"}));
    expect(h.saveRules).toHaveBeenCalledTimes(1);
  });
});

describe("Bot tray", () => {
  it("jumps to the right inbox without borrowing the earlier provider's inbox", async () => {
    const h = await setup({ assistantThreadId: previous.id + ",mail" }, [thread("mail")]);
    h.list(true);
    await waitFor(() => expect(roots()).toEqual([current.id]));
    const button = await screen.findByRole("button", { name: "Bots and inbox · 2 pending" });
    fireEvent.click(button);
    const tray = within(await screen.findByRole("dialog"));
    expect(tray.queryByRole("button", { name: /Inbox for Planning desk/ })).toBeNull();
    fireEvent.click(tray.getByRole("button", { name: "Inbox for Inbox mail · 2 pending" }));
    expect((await screen.findByRole("tab", { name: "Inbox" })).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("dialog").textContent).toContain("Inbox mail");
    expect(await screen.findByText(/Turn on bot rules and save/)).toBeTruthy();
    expect(h.inbox).not.toHaveBeenCalled();
    expect(h.saveRules).not.toHaveBeenCalled();
  });
  it("opens a second bot with no reparenting and can reveal its actual rows", async () => {
    const h = await setup({ assistantThreadId: "mail,sales" }, [thread("mail"),thread("sales")]);
    const view = h.list(true);
    const button = await screen.findByRole("button", { name: "Bots and inbox · 2 pending" });
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: /Show other bots/ }));
    expect(within(screen.getByRole("list", {name: "Other bots"})).getByRole("link").title).toBe("Inbox sales");
    fireEvent.click(button);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", {name: /^Inbox sales/}));
    expect(view.inspection.navigateCalls).toMatchObject([{threadId:"sales"}]);
    expect(h.save).not.toHaveBeenCalled();
  });
});

it("reads exact schedules and shared memory only on request, retaining an unsaved brief", async () => {
  const h=await setup({assistantThreadId:"mail"},[thread("mail")]);
  h.list();
  fireEvent.click(await screen.findByRole("button",{name:"Bot settings"}));
  fireEvent.click(await screen.findByRole("tab",{name:"Memory"}));
  const notes = await screen.findByLabelText("Bot notes");
  expect(h.memories).not.toHaveBeenCalled();
  expect(h.schedules).not.toHaveBeenCalled();
  fireEvent.change(notes,{target:{value:"Save this for later"}});
  fireEvent.click(screen.getByRole("button",{name:"Check BB Memory"}));
  expect(await screen.findByText("Use the shorter report")).toBeTruthy();
  expect(h.memories).toHaveBeenCalledWith({threadId:"mail",projectId:"proj_a"});
  fireEvent.click(screen.getByRole("tab",{name:"Schedules"}));
  expect(await screen.findByText("Daily scan")).toBeTruthy();
  expect(h.schedules).toHaveBeenCalledWith({threadId:"mail",projectId:"proj_a"});
  fireEvent.click(screen.getByRole("tab",{name:"Briefing"}));
  expect(screen.getByDisplayValue("Save this for later")).toBeTruthy();
  expect(h.saveRules).not.toHaveBeenCalled();
});
