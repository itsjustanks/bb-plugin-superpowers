// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { TaskReview } from "../components/project-work";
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
