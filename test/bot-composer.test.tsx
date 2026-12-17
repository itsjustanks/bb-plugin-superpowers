// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { botComposer } from "../lib/device-toggle";
import { defaultProfile } from "../lib/assistant";
import type { CallbackCommand } from "../lib/callback-contract";
import { thread } from "./fixtures";

const id = "thr_bot";
const scope = { kind:"thread", threadId:id, projectId:"proj_a", environmentId:null } as const;
const text = "Keep my draft and its files";
async function setup(overrides: Parameters<typeof thread>[1] = {}, pin = id) {
  const loaded = await loadPluginApp(app);
  const banner = loaded.composerCustomizations[0]!.banners!.find(item => item.id === "pinned-bot")!;
  const profile = vi.fn(() => ({threadId:id, revision:1, profile:{...defaultProfile,name:"Studio"}}));
  const bot = thread(id, {isPinned:true, ...overrides});
  const view = renderSlot({component:banner.component}, {}, {
    settings:{assistantThreadId:pin}, composer:{text, scope, attachmentCount:2},
    threads:{[id]:{status:"ready", thread:{
      ...bot, archivedAt:bot.isArchived ? 1 : null, deletedAt:null, visibility:bot.isHidden ? "hidden" : "visible",
      environmentId:null, workEnvironmentIds:[], runtime:{displayStatus:bot.status,failure:null},
    }}},
    rpc:{assistant_get:profile},
  });
  return {view,profile};
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage",{key:null}));
});
it("binds the bot's own controls to the current draft and leaves the editor intact",async()=>{
  const {view}=await setup({}, "thr_other,"+id);
  expect(await screen.findByRole("button",{name:"Call · Studio"})).toBeTruthy();
  expect(screen.getByRole("button",{name:"Inline brief"})).toBeTruthy();
  expect(view.composer.text).toBe(text);
  expect(view.composer.submits).toEqual([]);
  await view.setComposerScope({...scope, threadId:"thr_new"});
  expect(view.container.childElementCount).toBe(0);
});
it("offers a callback for active bots and respects the device preference immediately",async()=>{
  await setup({status:"active"});
  expect(await screen.findByRole("button",{name:"Call back · Studio"})).toBeTruthy();
  act(()=>botComposer.set(false));
  expect(screen.queryByRole("group")).toBeNull();
  act(()=>botComposer.set(true));
  expect(await screen.findByRole("button",{name:"Call back · Studio"})).toBeTruthy();
});
it.each([
  {parentThreadId:"thr_parent"}, {lifecycleOwnerThreadId:"thr_parent"}, {isArchived:true},
  {isHidden:true}, {sourceThreadId:"thr_parent"}, {projectId:"proj_other"},
])("skips ineligible rows before fetching any profile (%j)",async value=>{
  const {view,profile}=await setup(value);
  expect(view.container.querySelector(".sp-bot-composer")).toBeNull();
  expect(profile).not.toHaveBeenCalled();
});
it("ordinary pinned chats get no bot controls and no profile requests",async()=>{
  const {view,profile}=await setup({},"thr_different");
  expect(view.container.querySelector(".sp-bot-composer")).toBeNull();
  expect(profile).not.toHaveBeenCalled();
});
it("drops controls when only the environment changes",async()=>{
  const {view}=await setup();
  await screen.findByRole("button",{name:"Call · Studio"});
  await view.setComposerScope({...scope, environmentId:"env_other"});
  expect(screen.queryByRole("group")).toBeNull();
});
it("does not bring the bot's call into a queued message editor",async()=>{
  const {view}=await setup();
  await screen.findByRole("button",{name:"Call · Studio"});
  await view.setComposerScope({...scope,kind:"queued-message",queuedMessageId:"queued"});
  expect(screen.queryByRole("group")).toBeNull();
  expect(view.composer.submits).toEqual([]);
});

it("requests only the bot's current turn with an explicit device opt-in, even without a microphone",async()=>{
  const calls: CallbackCommand[]=[];
  vi.stubGlobal("fetch",async(_: string, init: RequestInit)=>{
    const input: CallbackCommand=JSON.parse(String(init.body));
    calls.push(input);
    if(input.action==="phone-status")return Response.json({state:"enabled",ios:1,android:0});
    if(input.action==="current")return Response.json({turnId:"run",startSeq:35});
    if(input.action==="arm")return Response.json({id:"a".repeat(32)});
    throw new Error("Unexpected request");
  });
  const {view}=await setup({status:"active"});
  fireEvent.click(await screen.findByRole("button",{name:"Call back · Studio"}));
  const request=await screen.findByRole("button",{name:"Call me when done"});
  await screen.findByText("1 iOS registered");
  const notify=screen.getByRole<HTMLInputElement>("checkbox",{name:/Also notify my devices/});
  expect(notify.checked).toBe(false);
  expect(calls.map(c=>c.action).sort()).toEqual(["current","phone-status"]);
  fireEvent.click(notify);
  fireEvent.click(request);
  await waitFor(()=>expect(screen.queryByRole("button",{name:"Call me when done"})).toBeNull());
  expect(calls.filter(c=>c.action==="arm")).toEqual([{
    action:"arm",target:{id,projectId:scope.projectId,providerId:"claude-code",environmentId:null},
    sentSeq:null,turnId:"run",startSeq:35,notify:true,
  }]);
  expect(view.composer.text).toBe(text);
  expect(view.composer.submits).toEqual([]);
});
