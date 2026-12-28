// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot, type PluginSdkTestFakes } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { botComposer } from "../lib/device-toggle";
import { defaultProfile } from "../lib/assistant";
import type { CallbackCommand } from "../lib/callback-contract";
import { thread } from "./fixtures";

const id = "thr_bot";
const scope = { kind:"thread", threadId:id, projectId:"proj_a", environmentId:null } as const;
const text = "Keep my draft and its files";
async function setup(overrides: Parameters<typeof thread>[1] = {}, pin = id, sdk?: PluginSdkTestFakes) {
  const loaded = await loadPluginApp(app);
  const banner = loaded.composerCustomizations[0]!.banners!.find(item => item.id === "pinned-bot")!;
  const profile = vi.fn(() => ({threadId:id, revision:1, profile:{...defaultProfile,name:"Studio"}}));
  const bot = thread(id, {isPinned:true, ...overrides});
  const view = renderSlot({component:banner.component}, {}, {
    settings:{assistantThreadId:pin}, composer:{text, scope, attachmentCount:2,
      selection:{providerId:"claude-code",model:"start",reasoningLevel:"medium",serviceTier:"default"}},
    threads:{[id]:{status:"ready", thread:{
      ...bot, archivedAt:bot.isArchived ? 1 : null, deletedAt:null, visibility:bot.isHidden ? "hidden" : "visible",
      environmentId:null, workEnvironmentIds:[], runtime:{displayStatus:bot.status,failure:null},
    }}},
    rpc:{assistant_get:profile,thread_apps:()=>({
      threadId:id,projectId:scope.projectId,gateway:true,provider:"ok",truncated:false,
      apps:[{name:"Calendar",source:"gateway",on:true}],
    })},sdk,
  });
  return {view,profile};
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage",{key:null}));
});
async function botActions() {
  const {view}=await setup();
  fireEvent.click(await screen.findByRole("button",{name:"Bot actions · Studio"}));
  return view;
}
it("prepares a bounded check-in in the pinned bot's existing draft",async()=>{
  const view=await botActions();
  fireEvent.click(screen.getByRole("button",{name:/What needs me/}));
  expect(view.composer.text).toMatch(/^Keep my draft and its files\n\nCheck my current priorities/);
  expect(view.composer.text).toContain("permitted BB project");
  expect(view.composer.submits).toEqual([]);
});
it("shows this bot's connections and stages an app request without calling a tool",async()=>{
  const view=await botActions();
  fireEvent.click(screen.getByRole("button",{name:/MCP Apps/}));
  expect(await screen.findByText("Calendar")).toBeTruthy();
  expect(screen.getByText("On for this chat")).toBeTruthy();
  expect(view.composer.text).toBe(text);
  fireEvent.click(screen.getByRole("button",{name:/Connect an app/}));
  expect(view.composer.text).toContain(text+"\n\nHelp me connect an app");
  expect(view.composer.submits).toEqual([]);
});
it.each([["claude-code","Use model"],["codex","Prepare handoff"]])(
  "reviews the %s picker change before applying and never sends",async(providerId,action)=>{
    const view=await botActions();
    fireEvent.click(screen.getByRole("button",{name:/Model and provider/}));
    const provider=screen.getByLabelText("Provider ID");
    expect((provider as HTMLInputElement).disabled).toBe(false);
    fireEvent.change(provider,{target:{value:providerId}});
    fireEvent.change(screen.getByLabelText("Model"),{target:{value:"next"}});
    fireEvent.click(screen.getByText("Apply execution selection"));
    expect(view.composer.selections).toHaveLength(0);
    if(providerId==="codex")expect(screen.getByText(/original bot keeps/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:action}));
    await waitFor(()=>expect(view.composer.selections).toEqual([expect.objectContaining({providerId,model:"next"})]));
    expect(view.composer.text).toBe(text);
    expect(view.composer.submits).toEqual([]);
  });
it("dismisses the picker on a chat change before it can transfer any action",async()=>{
  const view=await botActions();
  fireEvent.click(screen.getByRole("button",{name:/Model and provider/}));
  await view.setComposerScope({...scope,threadId:"thr_other"});
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(view.composer.selections).toHaveLength(0);
  expect(view.composer.submits).toEqual([]);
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

it.each(["discard","background","denied"])("keeps an idle bot's draft private through a voice check (%s)",async exit=>{
  const stop=vi.fn(), track={stop};
  const getUserMedia=vi.fn(async()=>{
    if(exit==="denied")throw new DOMException("Denied","NotAllowedError");
    return {getAudioTracks:()=>[track],getTracks:()=>[track]};
  });
  // Model the final MP4 chunk arriving after Finish, without using a device.
  let flush!:()=>void;
  vi.stubGlobal("navigator",{mediaDevices:{getUserMedia}});
  vi.stubGlobal("MediaRecorder",class {
    mimeType="audio/mp4";
    state="inactive";
    ondataavailable?: (event:{data:Blob})=>void;
    onstop?: ()=>void;
    start(){this.state="recording";}
    stop(){
      this.state="inactive";
      flush=()=>{
        this.ondataavailable?.({data:new Blob(["test"])});
        this.onstop?.();
      };
    }
  });
  const actions:string[]=[];
  vi.stubGlobal("fetch",async(_:string, init:RequestInit)=>{
    const {action}=JSON.parse(String(init.body));
    actions.push(action);
    if(action!=="phone-status")throw Error("Unexpected action");
    return Response.json({state:"enabled",ios:1,android:0});
  });
  const send=vi.fn(), transcribeVoice=vi.fn().mockResolvedValue({text:"Test transcript"});
  const {view}=await setup({},id,{
    system:{config:vi.fn().mockResolvedValue({voiceTranscriptionEnabled:true}),transcribeVoice},
    threads:{send,interactions:{list:async()=>[]},get:vi.fn().mockResolvedValue({
      ...thread(id),visibility:"visible",deletedAt:null,environmentId:null,queuedMessageCount:0,
    })},
  });
  const click=async(name:string)=>fireEvent.click(await screen.findByRole("button",{name}));
  await click("Call · Studio");
  const start=await screen.findByRole("button",{name:"Start call"});
  expect(getUserMedia).not.toHaveBeenCalled();
  fireEvent.click(start);
  if(exit==="denied"){
    await screen.findByText(/Allow microphone access/);
    expect(stop).not.toHaveBeenCalled();
  }else{
    await click("Finish");
    expect(stop).not.toHaveBeenCalled();
    expect(transcribeVoice).not.toHaveBeenCalled();
    if(exit==="background")act(()=>{window.dispatchEvent(new Event("pagehide"));});
    await act(async()=>flush());
    if(exit==="discard"){
      expect(await screen.findByDisplayValue("Test transcript")).toBeTruthy();
      expect(transcribeVoice.mock.calls[0]![0].file.name).toBe("voice.m4a");
      await click("Discard");
    }
    await screen.findByText("Mic off");
    expect(stop).toHaveBeenCalledOnce();
  }
  expect(transcribeVoice).toHaveBeenCalledTimes(exit==="discard" ? 1 : 0);
  expect(getUserMedia).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button",{name:"Send"})).toBeNull();
  expect(screen.queryByDisplayValue("Test transcript")).toBeNull();
  expect(send).not.toHaveBeenCalled();
  expect(actions).toEqual(["phone-status"]);
  expect(view.composer.text).toBe(text);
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
