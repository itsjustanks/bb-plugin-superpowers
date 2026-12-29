// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectBlockers } from "../components/project-activity";
import { ProjectStatus } from "../components/project-status";
import { projectActivity } from "../lib/project-activity";
import { thread } from "./fixtures";

const now=Date.now();
const parent=thread("thr_parent",{title:"Checkout"});
const child=thread("thr_retry",{title:"Retry check",parentThreadId:parent.id,
  createdAt:now-30000,experimental_statusChangedAt:now-1000});
const sibling=thread("thr_cart",{parentThreadId:child.id,createdAt:now-30000,experimental_statusChangedAt:now-2000});
const projectId=child.projectId;
const status={projectId,active:true,onWriting:vi.fn(),threads:[parent,child],lastChild:child};
const log={projectId,revision:1,entries:[{id:"a".repeat(32),stage:"at_risk",message:"Check retry",at:now-10000}]};
const finished={id:child.id,at:child.experimental_statusChangedAt};
const response={projectId,finished,rows:[{...finished,source:"recap",text:"Confirmed one charge."}]};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it("uses completion clocks across nested children, never renames, foreign or archived rows",()=>{
  const ignored=[
    thread("thr_hidden",{isHidden:true,status:"active",parentThreadId:parent.id}),
    thread("thr_old",{isArchived:true,hasPendingInteraction:true,parentThreadId:parent.id}),
    thread("thr_other",{projectId:"proj_other",status:"error",parentThreadId:parent.id}),
  ];
  expect(projectActivity(projectId,[parent,child,{...sibling,updatedAt:now+1},...ignored]))
    .toEqual({blockers:[],lastChild:child});
  expect(projectActivity(projectId,[parent,{...child,experimental_statusChangedAt:child.createdAt}]).lastChild).toBeUndefined();
  expect(projectActivity(projectId,[child]).lastChild).toBeUndefined();
  expect(projectActivity(projectId,[parent,{...child,parentThreadId:null,lifecycleOwnerThreadId:parent.id}]).lastChild?.id).toBe(child.id);
});

it.each([
  {status:"active"},{queuedWork:"waiting"},{hasPendingInteraction:true},{indicator:"waiting-for-input"},
  {indicator:"background-command"},{runtimeStatus:"waiting-for-host"},{status:"error"},
  {activity:{...child.activity,workflows:1}},{activity:{...child.activity,backgroundAgents:1}},
] as const)("suppresses suggestions with outstanding child activity %j",change=>{
  expect(projectActivity(projectId,[parent,child,{...sibling,...change}]).lastChild).toBeUndefined();
});

it("groups all blockers, including nested threads beyond the activity preview and opens the exact one",()=>{
  const children=Array.from({length:7},(_,i)=>thread("thr_"+i,{title:"Help "+i,parentThreadId:child.id,
    hasPendingInteraction:i<4,queuedWork:i===4?"failed":"none",status:i===5?"error":"idle",
    runtimeStatus:i===6?"waiting-for-host":"idle"}));
  const {blockers}=projectActivity(projectId,[parent,child,...children,thread("thr_hold",{queuedWork:"waiting"})]);
  const close=vi.fn();
  const view=renderSlot({component:ProjectBlockers},{rows:blockers,close});
  const button=screen.getByRole("button",{name:/Needs attention · 7/});
  expect(button.textContent).toMatch(/4 waiting for input.*1 failed send.*1 error.*1 waiting for host/);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("button",{name:/Help 6.*Waiting for host.*Retry check/}));
  expect(close).toHaveBeenCalledOnce();
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_6"}]);
});

it("offers a saved recap, keeps the stage on review and only saves explicitly",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(Response.json(log)).mockResolvedValueOnce(Response.json(response))
    .mockResolvedValueOnce(Response.json({...log,revision:2,entries:[{...log.entries[0],at:now,message:"Verified."}]}));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:ProjectStatus},status);
  fireEvent.click(await screen.findByText("Review"));
  expect(fetch).toHaveBeenCalledTimes(2);
  const note=screen.getByRole("textbox") as HTMLTextAreaElement;
  expect(note.value).toBe("Confirmed one charge.");
  expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("at_risk");
  fireEvent.change(note,{target:{value:"Verified."}});
  fireEvent.click(screen.getByText("Save update"));
  await screen.findByText("Verified.");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(JSON.parse(fetch.mock.calls[2]![1].body)).toMatchObject({stage:"at_risk",message:"Verified.",action:"update"});
  expect(screen.queryByText("Review")).toBeNull();
});

it("never interrupts a manual edit when a delayed suggestion resolves",async()=>{
  let deliver!:(response:Response)=>void;
  const fetch=vi.fn().mockResolvedValueOnce(Response.json(log)).mockImplementationOnce(()=>new Promise(r=>deliver=r));
  vi.stubGlobal("fetch",fetch);
  const view=renderSlot({component:ProjectStatus},status);
  await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByText("Update"));
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"Mine"}});
  expect(fetch.mock.calls[1]![1].signal.aborted).toBe(true);
  await act(async()=>deliver(Response.json(response)));
  expect(screen.queryByText("Review")).toBeNull();
  view.rerender(<ProjectStatus {...status} lastChild={undefined}/>);
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Mine");
});

it("dismisses just this transition without modifying a project or its chat",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(Response.json(log)).mockResolvedValueOnce(Response.json({...response,rows:[]}));
  vi.stubGlobal("fetch",fetch);
  const view=renderSlot({component:ProjectStatus},status);
  await screen.findByText(/finished its latest run/);
  fireEvent.click(screen.getByLabelText("Dismiss suggestion"));
  view.rerender(<ProjectStatus {...status} lastChild={undefined}/>);
  view.rerender(<ProjectStatus {...status}/>);
  expect(screen.queryByText("Review")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});
