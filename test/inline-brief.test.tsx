// @vitest-environment jsdom
import { cleanup, fireEvent, within } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { ExperimentalComposerActionContext, PluginComposerApi } from "@get-bb/plugin-sdk/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";

afterEach(cleanup);
const scope = {kind:"thread",threadId:"thr_first",projectId:"proj_a",environmentId:null} as const;
const text = "@thread:thr_other   \n";
const mention = {from:0,to:17,label:"Other",kind:"thread",threadId:"thr_other"} as const;
const file = {type:"localImage",name:"before.png",path:"uploads/before.png"} as const;

async function setup(extra = {}) {
  const all = await loadPluginApp(app);
  const host = all.composerCustomizations[0]!;
  const popup = host.experimental_popups!.find(p=>p.id==="inline-brief")!;
  const view = renderSlot(popup, {}, {
    composer:{text,mentions:[mention],attachments:[file],scope,...extra},
  });
  return {view, q:within(view.container),host,command:all.composerCommands.find(c=>c.id==="inline-brief")!};
}
it("registers a user-invoked composer item and a pane-bound palette command with no keyboard override",async()=>{
  const {view,host,command}=await setup();
  expect(host.scopes).toEqual(["thread"]);
  expect(host.plusMenu).toHaveLength(1);
  expect(command.scopes).toEqual(["thread"]);
  expect(command.defaultShortcut).toBeUndefined();
  const open=vi.fn(()=>true);
  const ctx={composer:{scope,experimental_openPopup:open}} as unknown as ExperimentalComposerActionContext;
  const menu=host.plusMenu![0]!;
  expect(menu.label).toBe("Inline brief");
  expect(command.isAvailable!(ctx)).toBe(true);
  await command.run(ctx);
  await menu.run(ctx);
  expect(open.mock.calls).toEqual([["inline-brief"],["inline-brief"]]);
  expect(view.composer.text).toBe(text);
  expect(view.composer.submits).toEqual([]);
  for(const change of [{scope:{kind:"queued-message"}},{scope:{kind:"new-thread"}},{isSubmitting:true}]){
    const target={...ctx,composer:{...ctx.composer,...change} as PluginComposerApi};
    expect(command.isAvailable!(target)).toBe(false);
    expect(typeof menu.disabled === "function" && menu.disabled(target.composer)).toBe(true);
    await menu.run(target);
  }
  expect(open).toHaveBeenCalledTimes(2);
});
it.each([
  ["Catch me up","what’s blocked"],["Help me decide","buttons or a short form"],
  ["Review the work","before and after"],["Refresh the brief","subsequent work"],
])("adds %s as a single, unsent request after the original text, mentions and image",async(label,detail)=>{
  const {view,q} = await setup({isRunning:true});
  const option=q.getByRole("button",{name:new RegExp(label!)});
  expect(view.composer.text).toBe(text);
  fireEvent.click(option);
  fireEvent.click(option);
  const draft=view.composer.draft;
  expect(draft.text.startsWith(text+"\n")).toBe(true);
  expect(draft.text).toContain(detail);
  expect(draft.text.match(/BB Gen UI/g)).toHaveLength(1);
  expect(draft.text).toContain("otherwise concise text");
  expect(draft.text).toContain("without creating a page");
  expect(draft.text.length).toBeLessThan(365);
  expect(draft.mentions).toEqual([mention]);
  expect(draft.attachments).toEqual([file]);
  expect(view.composer.submits).toEqual([]);
  expect(view.composer.inputLockCalls).toEqual([]);
});
it("handles keyboard traversal without changing the draft and disables stale pickers",async()=>{
  const {view,q}=await setup();
  const buttons=q.getAllByRole("button");
  expect(document.activeElement).toBe(buttons[0]);
  for (const [key,index] of [["ArrowUp",3],["ArrowDown",0],["End",3],["Home",0]] as const){
    fireEvent.keyDown(document.activeElement!,{key});
    expect(document.activeElement).toBe(buttons[index]);
  }
  expect(view.composer.text).toBe(text);
  await view.setComposerScope({...scope,threadId:"thr_new"});
  expect(q.queryAllByRole("button")).toHaveLength(0);
  expect(q.getByText(/Chat changed/)).toBeTruthy();
  expect(view.composer.text).not.toContain("BB Gen UI");
  expect(view.composer.submits).toEqual([]);
});
it("leaves a submitting composer alone",async()=>{
  const {view,q}=await setup({isSubmitting:true});
  for(const option of q.getAllByRole("button")) {
    expect((option as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(option);
  }
  expect(view.composer.text).toBe(text);
  expect(view.composer.submits).toEqual([]);
});
it("does not append a second identical brief after the picker reopens",async()=>{
  const one=await setup({text:"",mentions:[],attachments:[]});
  fireEvent.click(one.q.getAllByRole("button")[0]!);
  const saved=one.view.composer.text;
  expect(saved.startsWith("Catch me up")).toBe(true);
  cleanup();
  const two=await setup({text:saved+"\n",mentions:[],attachments:[]});
  fireEvent.click(two.q.getAllByRole("button")[0]!);
  expect(two.view.composer.text).toEqual(saved+"\n");
  expect(two.view.composer.submits).toEqual([]);
});
