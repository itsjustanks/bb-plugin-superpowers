// @vitest-environment jsdom
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { ExperimentalComposerActionContext, PluginComposerApi } from "@get-bb/plugin-sdk/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";
import { briefRequest, shortcutKey, visualBriefs } from "../lib/visual-briefs";

afterEach(() => { cleanup(); localStorage.clear(); });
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
  expect(host.plusMenu?.map(i => i.id)).toEqual(["inline-brief","artefacts","agent-swarm"]);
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
  ["Compare screenshots","original first"],["Make a cut list","Timeline"],
  ["Check a release","Provenance"],
  ["Review email","Label unsaved suggestions"],["Explore results","filterable list"],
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
  const review=["Catch me up","Review the work","Refresh the brief","Explore results"].includes(label!);
  expect(draft.text.includes("Skip login and unrelated draft links")).toBe(review);
  expect(draft.text.includes("open_in_slashy")).toBe(label==="Review email");
  if(label==="Review email") {
    expect(draft.text).toContain("Flag missing text");
    expect(draft.text).toContain("Open in Slashy for a verified matching open_in_slashy");
    expect(draft.text).toContain("Copy draft");
    expect(draft.text).not.toMatch(/https?:|SHOW_DRAFTS/);
  }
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
  expect(buttons).toHaveLength(9);
  const last=buttons.length-1;
  for (const [key,index] of [["ArrowUp",last],["ArrowDown",0],["End",last],["Home",0]] as const){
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
it("offers rebindable GenUI commands, each scoped to a draft in an existing chat",async()=>{
  const commands = (await loadPluginApp(app)).composerCommands.filter(c=>c.id.startsWith("genui-"));
  expect(commands.map(c=>c.title)).toEqual(visualBriefs.map(b=>"GenUI · "+b.name));
  for (const [i,command] of commands.entries()) {
    expect(command.defaultShortcut).toBeUndefined();
    expect(command.scopes).toEqual(["thread"]);
    const insert = vi.fn();
    const composer = { scope, key:"one", text, insert, submit:vi.fn(), isSubmitting:false };
    const ctx = {composer} as unknown as ExperimentalComposerActionContext;
    expect(command.isAvailable!(ctx)).toBe(true);
    await command.run(ctx);
    const request = briefRequest(visualBriefs[i]!.prompt);
    expect(insert).toHaveBeenCalledWith("\n"+request,{at:"end"});
    composer.text += "\n"+request;
    await command.run(ctx);
    for(const change of [{scope:{kind:"queued-message"}},{scope:{kind:"new-thread"}},{isSubmitting:true}]) {
      const other={composer:{...composer,text,...change}} as unknown as ExperimentalComposerActionContext;
      expect(command.isAvailable!(other)).toBe(false);
      await command.run(other);
    }
    expect(insert).toHaveBeenCalledOnce();
    expect(composer.submit).not.toHaveBeenCalled();
  }
});
it("loads browser shortcuts when opened, preserves mentions, and stays bound to the exact draft", async () => {
  const key = shortcutKey("test-plugin");
  const prompt = "Build a board with the work so far.";
  localStorage.setItem(key, JSON.stringify([{name:"Work board",prompt}]));
  const {view,q} = await setup();
  const button = q.getByRole("button",{name:/Work board/});
  localStorage.setItem(key, JSON.stringify([{name:"Work board",prompt:"Changed elsewhere"}]));
  fireEvent.click(button);
  expect(view.composer.draft.text).toEqual(text+"\n"+briefRequest(prompt));
  expect(view.composer.draft.mentions).toEqual([mention]);
  expect(view.composer.draft.attachments).toEqual([file]);
  expect(view.composer.submits).toEqual([]);
  cleanup();
  const second=await setup();
  await second.view.setComposerScope({...scope,environmentId:"env_other"});
  expect(second.q.queryAllByRole("button")).toHaveLength(0);
  expect(second.view.composer.draft.text).not.toContain("Changed elsewhere");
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
it("renews a mounted compact drawer only on a successful reopen for its composer", async () => {
  const {view,q,command} = await setup();
  fireEvent.click(q.getByRole("button",{name:/Catch me up/}));
  const prompt = "Use a board for this week.";
  localStorage.setItem(shortcutKey("test-plugin"), JSON.stringify([{name:"Weekly",prompt}]));
  async function open(key: string, ok: boolean) {
    const composer = { scope, key, experimental_openPopup: () => ok };
    await act(async () => { await command.run({composer} as unknown as ExperimentalComposerActionContext); });
  }
  await open("other-pane",true);
  await open(view.composer.key,false);
  expect(q.queryByText("Weekly")).toBeNull();
  await open(view.composer.key,true);
  expect(document.activeElement).toBe(q.getByRole("button",{name:/Catch me up/}));
  fireEvent.click(q.getByRole("button",{name:/Weekly/}));
  expect(view.composer.draft.text).toContain(prompt);
  expect(view.composer.draft.text.match(/BB Gen UI/g)).toHaveLength(2);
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
