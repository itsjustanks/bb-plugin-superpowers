// @vitest-environment jsdom
import {installTestPluginRuntime} from "@get-bb/plugin-sdk/testing/app";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import type { PluginPendingInteractionProps } from "@get-bb/plugin-sdk/app";
import {afterEach,expect,it,vi} from "vitest";
import {BotPreferences} from "../components/bot-preferences";
import {mountComposerGlow} from "../components/composer-glow";

installTestPluginRuntime();
afterEach(()=>{cleanup();vi.useRealTimers();});
const payload={id:"a".repeat(32),subject:"Phone checkout",questions:[
  {field:"priority",options:["Layout","Reading order"]},{field:"format",options:["Checklist","Tour"]},
]};
function props(value=payload) {
  return {interaction:{id:"prompt",title:"Task preferences",threadId:"thr_demo",createdAt:Date.now(),
    expiresAt:Date.now()+20000,payload:value},submit:vi.fn().mockResolvedValue(undefined),
    cancel:vi.fn().mockResolvedValue(undefined)};
}
function show(value=payload) {
  const view=props(value);
  const screen=render(<BotPreferences {...view as PluginPendingInteractionProps}/>);
  return {...view,...screen};
}
const choice=(name:string)=>fireEvent.click(screen.getByRole("radio",{name}));
const send=()=>screen.getByRole("button",{name:"Send answers"});

it("requires every answer, in any order, then submits indices once",()=>{
  const view=show();
  expect(screen.getAllByRole("radio",{checked:false})).toHaveLength(4);
  expect(send().hasAttribute("disabled")).toBe(true);
  choice("Checklist");
  expect(send().hasAttribute("disabled")).toBe(true);
  choice("Reading order");
  expect(view.submit).not.toHaveBeenCalled();
  fireEvent.click(send());fireEvent.click(send());
  expect(view.submit).toHaveBeenCalledExactlyOnceWith({id:payload.id,indices:[1,0]});
  expect(view.cancel).not.toHaveBeenCalled();
});
it("does not leak choices into the next question",()=>{
  const v=show();
  choice("Layout"); choice("Tour");
  const next={submit:v.submit,cancel:v.cancel,interaction:{...v.interaction,id:"next"}};
  v.rerender(<BotPreferences {...next as PluginPendingInteractionProps}/>);
  expect(send().hasAttribute("disabled")).toBe(true);
  expect(screen.queryAllByRole("radio",{checked:true})).toHaveLength(0);
  fireEvent.click(screen.getByText("Skip"));
  expect(v.cancel).toHaveBeenCalledOnce();
  expect(v.submit).not.toHaveBeenCalled();
});
it("offers only dismissal when expired or malformed",()=>{
  vi.useFakeTimers();
  const v=show();
  choice("Layout");choice("Tour");
  act(()=>vi.advanceTimersByTime(20000));
  expect(screen.getByRole("alert").textContent).toContain("expired");
  expect(screen.queryByText("Send answers")).toBeNull();
  expect(v.submit).not.toHaveBeenCalled();
  v.unmount();
  const bad=show({...payload,subject:"Authorization"});
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  fireEvent.click(screen.getByText("Dismiss"));
  expect(bad.cancel).toHaveBeenCalledOnce();
});
it("honors BB content script cleanup and narrows the glow to actual composer surfaces",()=>{
  const ctl=new AbortController();
  const read=()=>document.head.querySelector("style[data-superpowers='composer-glow']");
  const dispose=mountComposerGlow({signal:ctl.signal});
  expect(read()?.textContent).toContain("[data-inline-message-editor-frame]");
  expect(read()?.textContent).toContain(":not([data-promptbox-voice-active])");
  expect(read()?.textContent).toContain("@media (forced-colors: none)");
  expect(read()?.textContent).not.toMatch(/font-size|zoom|transform|animation/);
  ctl.abort();
  dispose?.();
  mountComposerGlow({signal:ctl.signal});
  expect(read()).toBeNull();
});
