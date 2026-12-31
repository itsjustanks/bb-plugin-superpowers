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
  const btn=screen.getByRole("button",{name:"Project threads · 6 threads · 2 working · 1 needs attention · 1 waiting · 2 agents on Layout"});
  expect(btn.getAttribute("aria-expanded")).toBe("false");
  expect(btn.textContent).toContain("2 working");
  expect(btn.textContent).toContain("Layout");
  fireEvent.click(btn);
  expect(p.onToggle).toHaveBeenCalledOnce();
});

it.each([false, true])("marks only a standalone activity row for joining the composer (expanded: %s)",isExpanded=>{
  const self={pluginId:"superpowers",key:"superpowers/thread-activity"};
  const p={...props(),isExpanded,segments:[self]};
  const view=renderSlot({component:threadActivity.summary},p,options());
  expect(screen.getByRole("button").hasAttribute("data-sp-activity-solo")).toBe(true);
  view.unmount();
  renderSlot({component:threadActivity.summary},{...p,segments:[self,{pluginId:"bb--core",key:"bb--core/example"}]},options());
  expect(screen.getByRole("button").hasAttribute("data-sp-activity-solo")).toBe(false);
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
  expect(screen.getByText("2 background agents · 1 workflow · Under UX and UI · Claude Code")).toBeTruthy();
  expect(screen.getByText("This thread · Claude Code")).toBeTruthy();
  expect(screen.queryByText("Other team")).toBeNull();
  fireEvent.click(screen.getByText("All working"));
  expect(screen.queryByText("Mobile apps")).toBeNull();
  expect(screen.queryByText("Decision")).toBeNull();
  expect(screen.getByText("Studio · Claude Code")).toBeTruthy();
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
  expect(screen.getByText("Studio · Under Orchestrator · Claude Code")).toBeTruthy();
  expect(screen.queryByText("unrelated")).toBeNull();
  fireEvent.click(screen.getByText("Tablet UX"));
  expect(slot.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"outside"}]);
});

it("names the open thread when it is the only one working, then shows its current step",async()=>{
  let resolve!: (value:unknown)=>void;
  const read=vi.fn((_input:unknown)=>new Promise(r=>{resolve=r;}));
  const target={threadId:"lead",projectId:"proj_a"};
  const active=thread("lead",{status:"active",title:"Purchase flow"});
  renderSlot({component:threadActivity.summary},{...props(),isExpanded:false},{
    ...options([active,thread("idle")]),rpc:{chat_plan:read},
  });
  expect(screen.getByText("Purchase flow")).toBeTruthy();
  expect(screen.getByText("Working on")).toBeTruthy();
  expect(read).toHaveBeenCalledOnce();
  expect(read.mock.calls[0]?.[0]).toEqual(target);
  await act(async()=>resolve({...target,source:"reported",live:true,completed:1,total:3,
    steps:[{status:"active",text:"**Check** payment retries https://example.com"}]}));
  expect(screen.getByText("Check payment retries")).toBeTruthy();
  expect(screen.getByTitle("1 of 3 steps complete")).toBeTruthy();
  expect(screen.queryByText("Purchase flow")).toBeNull();
});

it("labels a blocked step and never reads another chat's plan",async()=>{
  const read=vi.fn(async (input:unknown)=>({...(input as object),source:"provider",live:true,completed:0,total:1,
    steps:[{status:"blocked",text:"Waiting for access"}]}));
  renderSlot({component:threadActivity.summary},props(),{
    ...options([thread("lead",{status:"active"}),...rows.slice(1)]),rpc:{chat_plan:read},
  });
  expect(await screen.findByText("Blocked")).toBeTruthy();
  expect(screen.getByText("Waiting for access")).toBeTruthy();
  expect(read.mock.calls).toEqual([[{threadId:"lead",projectId:"proj_a"}]]);
});

it.each([
  {live:false}, {threadId:"other"}, {projectId:"proj_b"},
  {steps:[{status:"active",text:"Authorization: Bearer private"}]},
  {steps:[{status:"pending",text:"private"}]},
])("falls back to the thread name on stale, sensitive or unavailable steps %o",async patch=>{
  const read=vi.fn(async()=>({threadId:"lead",projectId:"proj_a",live:true,source:"reported",total:1,
    completed:0, steps:[{status:"active",text:"private"}],...patch}));
  const view=renderSlot({component:threadActivity.summary},props(),{
    ...options([thread("lead",{title:"Review",status:"active"}),thread("idle")]),rpc:{chat_plan:read},
  });
  await act(async()=>{await Promise.resolve();});
  expect(read).toHaveBeenCalledOnce();
  expect(view.container.textContent).not.toContain("private");
  expect(screen.getByText("Review")).toBeTruthy();
});

it("keeps the featured child stable across renames and reports the actual wait state",()=>{
  const read=vi.fn();
  const threads=[
    thread("lead"),thread("peer",{title:"Other work",status:"active",updatedAt:600}),
    thread("child",{parentThreadId:"lead",title:"Design audit",status:"active",experimental_statusChangedAt:150}),
    thread("old",{parentThreadId:"lead",status:"active",updatedAt:500,experimental_statusChangedAt:100}),
  ];
  const view=renderSlot({component:threadActivity.summary},props(),{...options(threads),rpc:{chat_plan:read}});
  expect(screen.getByText("Design audit")).toBeTruthy();
  expect(screen.getByText("+2")).toBeTruthy();
  view.unmount();
  renderSlot({component:threadActivity.summary},props(),{...options([
    thread("lead"),thread("offline",{runtimeStatus:"waiting-for-host",title:"Device QA"}),
    thread("elsewhere",{projectId:"proj_b",status:"active",title:"Private work"}),
  ]),rpc:{chat_plan:read}});
  expect(screen.getByText("Waiting for host")).toBeTruthy();
  expect(screen.getByText("Device QA")).toBeTruthy();
  expect(screen.queryByText("Working on")).toBeNull();
  expect(screen.queryByText("Private work")).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("times only the durable running status and searches providers",()=>{
  const at=Date.now()-125_000;
  const more=Array.from({length:8},(_,i)=>thread("test"+i));
  renderSlot({component:threadActivity.details!},props(),options([thread("lead"),...more,
    thread("detail",{title:"Validate retries",providerId:"codex",status:"active",queuedWork:"waiting",
      experimental_statusChangedAt:at, updatedAt:Date.now(),
      activity:{workflows:0,backgroundAgents:0,backgroundCommands:1,planMode:0}}),
  ]));
  expect(screen.getByText("2m")).toBeTruthy();
  expect(screen.getByText("1 command · Message queued · Codex")).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"retries codex"}});
  expect(screen.getByText("Validate retries")).toBeTruthy();
  expect(screen.queryByText("lead")).toBeNull();
});

it("uses the native plan counter for provider steps and pauses when hidden",async()=>{
  let setVisible!: (value:boolean)=>void;
  vi.stubGlobal("IntersectionObserver",class {
    observe() {}
    disconnect() {}
    constructor(send:(entries:{isIntersecting:boolean}[])=>void) {
      setVisible=isIntersecting=>send([{isIntersecting}]);
    }
  });
  const read=vi.fn(async()=>({threadId:"lead",projectId:"proj_a",live:true,source:"provider",
    completed:1,total:3,steps:[{status:"active",text:"Testing checkout"}]}));
  const view=renderSlot({component:threadActivity.summary},props(),{
    ...options([thread("lead",{status:"active"}),thread("idle")]),rpc:{chat_plan:read},
  });
  expect(read).not.toHaveBeenCalled();
  await act(async()=>setVisible(true));
  expect(read).toHaveBeenCalledOnce();
  expect(screen.getByText("Now")).toBeTruthy();
  expect(screen.getByText("Testing checkout")).toBeTruthy();
  expect(view.container.textContent).not.toContain("1/3");
  await act(async()=>setVisible(false));
  expect(screen.queryByText("Testing checkout")).toBeNull();
});

it("uses counts when collapsed alongside BB's other controls, without a plan request",()=>{
  const read=vi.fn();
  const p={...props(),isExpanded:false,segments:[
    {pluginId:"bb--core",key:"bb--core/example"},{pluginId:"superpowers",key:"superpowers/thread-activity"},
  ]};
  renderSlot({component:threadActivity.summary},p,{
    ...options([thread("lead",{title:"Checkout",status:"active"}),thread("idle")]),rpc:{chat_plan:read},
  });
  expect(screen.getByText("1 working")).toBeTruthy();
  expect(screen.queryByText("Checkout")).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("opens a real delegation tree, preserves nested folds, and navigates without a turn",()=>{
  const p=props();
  const ext=thread("external",{projectId:"proj_b",title:"Dependency check",parentThreadId:"lead",queuedWork:"waiting"});
  const fork=thread("fork",{title:"Earlier session",parentThreadId:"lead",sourceThreadId:"lead",originKind:"fork"});
  const slot=renderSlot({component:threadActivity.details!},p,options([...rows,ext,fork]));
  fireEvent.click(screen.getByRole("button",{name:"Run 4"}));
  expect(screen.getByText("4 child chats · 1 working · 1 waiting")).toBeTruthy();
  expect(screen.queryByText("Earlier session")).toBeNull();
  expect(screen.queryByText("Decision")).toBeNull();
  expect(screen.getByText("Dependency check")).toBeTruthy();
  expect(screen.getByText("Studio")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Collapse UX and UI workers"}));
  expect(screen.queryByText("Layout")).toBeNull();
  expect(screen.getByText("1 working")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Expand UX and UI workers"}));
  fireEvent.click(screen.getByText("Layout"));
  expect(slot.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"worker"}]);
  expect(p.onToggle).toHaveBeenCalledOnce();
});

it("offers no run for unrelated peers and starts at the real parent from a nested chat",()=>{
  const view=renderSlot({component:threadActivity.details!},{...props(),threadId:"worker"},options());
  fireEvent.click(screen.getByText("Run"));
  expect(screen.getByRole("group",{name:"Subthreads of Orchestrator"})).toBeTruthy();
  expect(screen.getByRole("button",{name:"Layout Background agent"}).getAttribute("aria-current")).toBe("page");
  const Expanded=threadActivity.details!;
  view.rerender(<Expanded {...props()} threadId="choice"/>);
  expect(screen.queryByText("Run")).toBeNull();
});
