// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { ExperimentalThreadContextSegmentProps as Props } from "@get-bb/plugin-sdk/app";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";
import { threadActivity } from "../components/thread-activity";
import { composerActivity } from "../lib/device-toggle";
import { activityOrder, projectActivity } from "../lib/thread-activity";
import { project, thread } from "./fixtures";

const rows = [
  thread("lead",{title:"Orchestrator",runtimeStatus:"active"}),
  thread("ux",{title:"UX and UI",parentThreadId:"lead"}),
  thread("mobile",{title:"Mobile apps",parentThreadId:"lead",status:"pending"}),
  thread("worker",{title:"Layout",lifecycleOwnerThreadId:"ux",activity:{
    workflows:1,backgroundAgents:2,backgroundCommands:0,planMode:0,
  }}),
  thread("choice",{title:"Decision",runtimeStatus:"active",hasPendingInteraction:true}),
  thread("queued",{title:"Launch",queuedWork:"waiting"}),
  thread("other",{title:"Other team",projectId:"proj_b",runtimeStatus:"active"}),
];
function props(): Props {
  return {threadId:"lead",projectId:"proj_a",environment:null,segments:[],isExpanded:true,
    onToggle:vi.fn(),toggleRef:vi.fn(),collapseRef:vi.fn()};
}
function options(threads=rows) {
  return {sidebarThreads:{status:"ready" as const,threads,projects:[project("proj_a","Commerce"),
    project("proj_b","Studio")],sections:[]}};
}

afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals();});

it("registers a compact segment in the native composer context row",async()=>{
  const p=props();
  const plugin=await loadPluginApp(app);
  const segment=plugin.threadContextSegments.find(s=>s.id==="thread-activity")!;
  renderSlot({component:segment.summary}, {...p,isExpanded:false}, options());
  const btn=screen.getByRole("button",{name:"Project threads · 6 threads · 2 working · 1 needs attention · 1 waiting · Layout"});
  expect(btn.getAttribute("aria-expanded")).toBe("false");
  expect(btn.textContent).toContain("2 working");
  expect(btn.textContent).toContain("Layout");
  fireEvent.click(btn);
  expect(p.onToggle).toHaveBeenCalledOnce();
});

it("includes visible peers, forks and nested agents exactly once without attributing hidden work",()=>{
  const snapshot=projectActivity("proj_a",[...rows, ...rows,
    thread("archive",{archivedAt:10}),thread("hidden",{isHidden:true}),
    thread("child",{parentThreadId:"hidden",status:"active"}),
    thread("orphan",{parentThreadId:"other"}),thread("cycle",{parentThreadId:"cycle"}),
    thread("fork",{originKind:"fork",sourceThreadId:"lead",status:"active"}),
  ],new Set(["proj_a"]));
  expect(snapshot).toMatchObject({working:3,attention:1,waiting:1});
  expect(snapshot.rows.sort(activityOrder).map(r=>r.thread.id)).toEqual([
    "choice","fork","lead","worker","queued","mobile","ux",
  ]);
  expect(snapshot.rows.find(r=>r.thread.id==="worker")?.parent?.id).toBe("ux");
  expect(projectActivity("proj_b",rows,new Set(["proj_b"])).runningRows.map(r=>r.thread.id)).toEqual(["other"]);
});

it("keeps cross-project workers and their descendants, without pulling in unrelated peers",()=>{
  const data=projectActivity("proj_a",[
    ...rows, thread("external",{projectId:"proj_b",parentThreadId:"lead"}),
    thread("deep",{projectId:"proj_b",parentThreadId:"external",status:"active"}),
    thread("secret",{projectId:"proj_secret",parentThreadId:"external",status:"active"}),
  ],new Set(["proj_a","proj_b"]));
  expect(data.rows.map(r=>r.thread.id)).toEqual(["lead","ux","mobile","worker","choice","queued","external","deep"]);
  expect(data.runningRows.map(r=>r.thread.id)).toEqual(["lead","worker","other","deep"]);
  expect(data.working).toBe(3);
});

it("keeps waiting, failed, unread, draft and unstarted threads out of the working count",()=>{
  const snapshot=projectActivity("proj_a",[
    thread("a",{runtimeStatus:"waiting-for-host"}),thread("b",{queuedWork:"failed"}),
    thread("c",{isUnread:true}),thread("d",{indicator:"draft"}),
    thread("e",{status:"pending"}),thread("f",{status:"error"}),
  ],new Set(["proj_a"]));
  expect(snapshot).toMatchObject({working:0,attention:2,waiting:1});
  expect(snapshot.rows.map(r=>r.status)).toEqual(["Waiting for host","Queue failed","Unread","Draft","Not started","Error"]);
});

it("keeps the expanded view scoped until All working is selected, then navigates to the exact thread",()=>{
  const p=props();
  const fetch=vi.fn();vi.stubGlobal("fetch",fetch);
  const slot=renderSlot({component:threadActivity.details!},p,options());
  expect(screen.getByText("Not started")).toBeTruthy();
  expect(screen.getByText("Under UX and UI · 2 background agents")).toBeTruthy();
  expect(screen.getByText("This thread")).toBeTruthy();
  expect(screen.queryByText("Other team")).toBeNull();
  fireEvent.click(screen.getByText("All working"));
  expect(screen.queryByText("Mobile apps")).toBeNull();
  expect(screen.queryByText("Decision")).toBeNull();
  expect(screen.getByText("Studio")).toBeTruthy();
  fireEvent.click(screen.getByText("Other team"));
  expect(slot.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"other"}]);
  expect(p.onToggle).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});

it("searches beyond the first page and returns focus to the collapse control for BB on Escape",()=>{
  const p=props();
  const extra=Array.from({length:20},(_,i)=>thread("workspace-"+String(i).padStart(2,"0")));
  renderSlot({component:threadActivity.details!},p,options([...rows,...extra]));
  expect(screen.queryByText("workspace-19")).toBeNull();
  fireEvent.click(screen.getByText("Show more threads"));
  expect(screen.getByText("workspace-10")).toBeTruthy();
  const field=screen.getByRole("searchbox");
  fireEvent.change(field,{target:{value:"UX/UI"}});
  expect(screen.getByText("UX and UI")).toBeTruthy();
  expect(screen.getByText("Layout")).toBeTruthy();
  fireEvent.change(field,{target:{value:"WORKSPACE-19"}});
  expect(screen.getByText("workspace-19")).toBeTruthy();
  fireEvent.keyDown(field,{key:"Escape"});
  expect(document.activeElement).toBe(screen.getByRole("button",{name:"Close thread activity"}));
  expect(p.onToggle).toHaveBeenCalledOnce();
});

it("collapses the current thread without navigating or sending another turn",()=>{
  const p=props();
  const slot=renderSlot({component:threadActivity.details!},p,options());
  fireEvent.click(screen.getByText("Orchestrator"));
  expect(p.onToggle).toHaveBeenCalledOnce();
  expect(slot.inspection.navigateCalls).toEqual([]);
});

it("hides an unneeded segment and respects the per-device setting immediately",()=>{
  function Visible(input:Props){return <span>{String(threadActivity.useVisible?.(input))}</span>}
  const p=props();
  const one=renderSlot({component:Visible},p,options(rows.slice(0,1)));
  expect(screen.getByText("false")).toBeTruthy();
  one.unmount();
  renderSlot({component:Visible},p,options());
  expect(screen.getByText("true")).toBeTruthy();
  act(()=>composerActivity.set(false));
  expect(screen.getByText("false")).toBeTruthy();
});

it("shows no activity for a hidden, switched or missing active thread",()=>{
  renderSlot({component:threadActivity.details!},{...props(),threadId:"other"},options());
  expect(screen.queryByRole("region")).toBeNull();
});

it("labels linked children from a second project, even if idle, and never lists unrelated idle peers",()=>{
  const slot=renderSlot({component:threadActivity.details!},props(),options([
    ...rows, thread("outside",{parentThreadId:"lead",title:"Tablet UX",projectId:"proj_b"}),
    thread("unrelated",{projectId:"proj_b"}),
  ]));
  expect(screen.getByText("Studio · Under Orchestrator")).toBeTruthy();
  expect(screen.queryByText("unrelated")).toBeNull();
  fireEvent.click(screen.getByText("Tablet UX"));
  expect(slot.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"outside"}]);
});
