// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { TaskForm, TaskReview } from "../components/project-work";
import { thread } from "./fixtures";

const parent=thread("thr_review",{title:"Planning chat"});
const task={id:"task_one",title:"Update checklist",key:"PLAN-1",status:"todo" as const,board:"board"};
const target={projectId:parent.projectId,parentId:parent.id,board:task.board,taskId:task.id};
const receipt={...target,action:"review",parent:parent.displayTitle,token:"a".repeat(32),task,
  environmentId:null,location:"BB project default",base:null,prompt:"Draft a checklist",
  selection:{providerId:parent.providerId,model:"sample",reasoningLevel:"",serviceTier:"default"}};
const respond=(body:unknown)=>({ok:true,json:async()=>body});
const props={workspace:{name:"Plans",parents:[parent],initial:parent.id},projectId:parent.projectId,task,close:vi.fn()};

afterEach(()=>{
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("offers an explicit link to a verified existing child instead of starting another",async()=>{
  const fetch=vi.fn().mockResolvedValue(respond({...target,action:"review",existing:"thr_child"}));
  vi.stubGlobal("fetch",fetch);
  const view=renderSlot({component:TaskReview},props);
  const open=await screen.findByRole("button",{name:"Open existing subthread"});
  expect(screen.queryByRole("button",{name:"Start subthread"})).toBeNull();
  fireEvent.click(open);
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_child"}]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("avoids focusing the task panel for a hidden success and offers the new child in a toast",async()=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockResolvedValueOnce(respond(receipt)).mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  vi.stubGlobal("fetch",fetch);
  const notify=vi.spyOn(toast,"success").mockImplementation(()=>1);
  const view=renderSlot({component:TaskReview},props);
  fireEvent.click(await screen.findByRole("button",{name:"Start subthread"}));
  view.rerender(<TaskReview {...props} active={false}/>);
  const other=document.createElement("button");
  document.body.append(other);
  other.focus();
  try {
    await act(async()=>resolve(respond({...target,action:"launch",childId:"thr_child",linked:false})));
    expect(document.activeElement).toBe(other);
    expect(notify).toHaveBeenCalledWith("Subthread started. Check the task link.",{
      action:{label:"Open",onClick:expect.any(Function)},
    });
    expect(screen.queryByRole("button",{name:"Start subthread"})).toBeNull();
    expect(screen.getByRole("button",{name:"Open subthread"})).toBeTruthy();
    expect(view.inspection.navigateCalls).toEqual([]);
  } finally {other.remove();}
});

it("requires acknowledgement, release, and a fresh explicit review before offering Start",async()=>{
  const releaseToken="b".repeat(32);
  const fetch=vi.fn()
    .mockResolvedValueOnce(respond({...target,action:"review",existing:null,releaseToken}))
    .mockResolvedValueOnce(respond({...target,action:"release"}))
    .mockResolvedValueOnce(respond(receipt));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:TaskReview},props);
  const release=await screen.findByRole<HTMLButtonElement>("button",{name:"Release launch claim"});
  expect(release.disabled).toBe(true);
  fireEvent.click(release);
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("checkbox",{name:"I checked and found no worker for this task."}));
  fireEvent.click(release);
  const reviewAgain=await screen.findByRole("button",{name:"Review subthread again"});
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({...target,action:"release",token:releaseToken,confirmed:true});
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button",{name:"Start subthread"})).toBeNull();
  fireEvent.click(reviewAgain);
  await screen.findByRole("button",{name:"Start subthread"});
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(JSON.parse(fetch.mock.calls[2]![1].body)).toEqual({...target,action:"review"});
});

it.each([true,false])("reports a hidden save and applies its receipt once (board-only: %s)",async boardOnly=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  vi.stubGlobal("fetch",fetch);
  const notify=vi.spyOn(toast,"success").mockImplementation(()=>1);
  const created=vi.fn();
  const form={workspace:props.workspace,projectId:parent.projectId,close:vi.fn(),created,
    boards:boardOnly?[]:[{id:task.board,name:"Plans"}]};
  const view=renderSlot({component:TaskForm},form);
  if(!boardOnly)fireEvent.change(screen.getByRole("textbox",{name:"Task title"}),{target:{value:task.title}});
  fireEvent.submit(screen.getByRole("form"));
  view.rerender(<TaskForm {...form} active={false}/>);
  const reply=boardOnly?{action:"board"}:{action:"create",task};
  await act(async()=>resolve(respond({...reply,projectId:parent.projectId,board:task.board})));
  expect(notify).toHaveBeenCalledWith(boardOnly?"Board created":"Task saved in BB Tasks",
    {description:expect.anything()});
  expect(created).toHaveBeenCalledExactlyOnceWith(...(boardOnly?[undefined,task.board]:[task]));
  fireEvent.submit(screen.getByRole("form"));
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps a hidden failing save visible on return and handles errors after unmount",async()=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockImplementation(()=>new Promise(done=>{resolve=done;}));
  vi.stubGlobal("fetch",fetch);
  const notify=vi.spyOn(toast,"error").mockImplementation(()=>1);
  const created=vi.fn();
  const form={workspace:props.workspace,projectId:parent.projectId,close:vi.fn(),created,boards:[]};
  const view=renderSlot({component:TaskForm},form);
  fireEvent.submit(screen.getByRole("form"));
  view.rerender(<TaskForm {...form} active={false}/>);
  await act(async()=>resolve({ok:false,status:422}));
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("couldn’t accept"));
  view.rerender(<TaskForm {...form} active/>);
  expect(screen.getByRole("alert").textContent).toMatch(/couldn’t accept/);
  expect(screen.getByRole<HTMLInputElement>("textbox",{name:"Board name"}).value).toBe("Plans");
  fireEvent.submit(screen.getByRole("form"));
  view.unmount();
  await act(async()=>resolve({ok:false,status:503}));
  expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("Couldn’t confirm the board"));
  expect(created).not.toHaveBeenCalled();
});
