// @vitest-environment jsdom
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { ExperimentalComposerActionContext } from "@get-bb/plugin-sdk/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";
import { thread } from "./fixtures";
import { delegateHeading, planHeading, swarmRequest } from "../lib/agent-swarm";

afterEach(cleanup);
const scope = {kind:"thread",threadId:"thr_first",projectId:"proj_a",environmentId:null} as const;
const text = "@thread:thr_other   \n";
const mention = {from:0,to:17,label:"Other",kind:"thread",threadId:"thr_other"} as const;
const file = {type:"localImage",name:"before.png",path:"uploads/before.png"} as const;

async function setup(extra = {}, changes = {}) {
  const all = await loadPluginApp(app);
  const host = all.composerCustomizations[0]!;
  const popup = host.experimental_popups!.find(p=>p.id==="agent-swarm")!;
  const view = renderSlot(popup, {}, {
    composer:{text,mentions:[mention],attachments:[file],scope,
      selection:{providerId:"claude-code",model:"selected",reasoningLevel:"medium"}, ...extra},
    threads:{[scope.threadId]:{status:"ready", thread:{
      ...thread(scope.threadId),archivedAt:null,deletedAt:null,visibility:"visible",environmentId:null,
      workEnvironmentIds:[],runtime:{displayStatus:"idle",failure:null},...changes,
    }}},
  });
  return {view, q:within(view.container),menu:host.plusMenu!.find(m=>m.id==="agent-swarm")!,
    command:all.composerCommands.find(c=>c.id==="agent-swarm")!};
}

it("opens a thread-bound popup from the native plus menu or command without sending",async()=>{
  const {view,q,menu,command}=await setup();
  const open=vi.fn(()=>true);
  const ctx={composer:{scope,key:view.composer.key,experimental_openPopup:open}} as unknown as ExperimentalComposerActionContext;
  expect(command.isAvailable!(ctx)).toBe(true);
  expect(command.defaultShortcut).toBeUndefined();
  await act(async()=>{await menu.run(ctx);await command.run(ctx);});
  expect(open.mock.calls).toEqual([["agent-swarm"],["agent-swarm"]]);
  expect((q.getByRole("radio",{name:/Plan only/}) as HTMLInputElement).checked).toBe(true);
  for (const s of [{kind:"threads"},{kind:"new-thread"},{kind:"queued-message"}]) {
    const request={composer:{...ctx.composer,scope:s}} as ExperimentalComposerActionContext;
    expect(command.isAvailable!(request)).toBe(false);
    expect(typeof menu.disabled==="function" && menu.disabled(request.composer)).toBe(true);
  }
  expect(view.composer.submits).toEqual([]);
});

it("defaults to an editable plan without delegation, preserving the complete existing draft",async()=>{
  const {view,q}=await setup();
  const btn=q.getByRole("button",{name:"Add plan to draft"});
  fireEvent.click(btn); fireEvent.click(btn);
  expect(view.composer.text).toBe(text+"\n"+swarmRequest("",null));
  expect(view.composer.text).toContain("Do not start workers");
  expect(view.composer.text).not.toContain("I authorize");
  expect(view.composer.draft.mentions).toEqual([mention]);
  expect(view.composer.draft.attachments).toEqual([file]);
  expect(view.composer.submits).toEqual([]);
});

it.each([2,3,4] as const)("requests up to %i native subthreads inclusive of review, only after a goal",async limit=>{
  const {view,q}=await setup({text:"",mentions:[]});
  fireEvent.click(q.getByRole("radio",{name:/Plan and delegate/}));
  const button=q.getByRole("button",{name:"Add delegation to draft"});
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(q.getByRole("textbox"),{target:{value:"Check contrast"}});
  fireEvent.click(q.getByRole("button",{name:String(limit)}));
  fireEvent.click(button);
  expect(view.composer.text).toBe(swarmRequest("Check contrast",limit));
  expect(view.composer.text).toContain("up to "+limit+" BB child threads total");
  expect(view.composer.text).toContain("Reserve one slot for independent review");
  expect(view.composer.text).toContain("separate BB-managed worktrees");
  expect(view.composer.text).not.toMatch(/claude|codex|fable|ultracode|gpt-\d|--force/i);
  expect(view.composer.submits).toEqual([]);
});

it.each([{parentThreadId:"thr_parent"}, {lifecycleOwnerThreadId:"thr_parent"}, {sourceThreadId:"thr_prior"},
  {originKind:"fork"},{visibility:"hidden"},{deletedAt:1},{archivedAt:1},{projectId:"proj_b"},
  {environmentId:"env_next"},{providerId:"other"}])("withholds delegation outside the original active root %o",async row=>{
  const {q,view}=await setup({},row);
  expect(q.queryAllByRole("button")).toHaveLength(0);
  expect(view.composer.text).toBe(text);
  expect(view.composer.submits).toEqual([]);
});

it.each([delegateHeading,planHeading])("does not append a second request after reopening %s",async heading=>{
  const {q,view}=await setup({text:text+heading+"\nReview"});
  expect(q.getByRole("status").textContent).toMatch(/already/);
  expect(q.queryByRole("button")).toBeNull();
  expect(view.composer.submits).toEqual([]);
});
it("retains a typed goal after a simultaneous change and requires a deliberate rebase",async()=>{
  const {view,q}=await setup({text:"",mentions:[]});
  fireEvent.change(q.getByRole("textbox"),{target:{value:"Check contrast"}});
  await view.setComposerText("Current draft");
  fireEvent.click(q.getByRole("button",{name:"Add plan to draft"}));
  expect(view.composer.text).toBe("Current draft");
  fireEvent.click(q.getByRole("button",{name:"Use updated draft"}));
  fireEvent.click(q.getByRole("button",{name:"Add plan to draft"}));
  expect(view.composer.text).toBe("Current draft\n\n"+swarmRequest("Check contrast",null));
});
it("does not follow a composer to a changed workspace",async()=>{
  const {view,q}=await setup();
  await view.setComposerScope({...scope,environmentId:"env_changed"});
  expect(q.queryByRole("button")).toBeNull();
  expect(view.composer.text).not.toContain(planHeading);
  expect(view.composer.submits).toEqual([]);
});
