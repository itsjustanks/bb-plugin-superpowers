// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { ActivityRows } from "../components/activity-sheet";
import { ChatProvider } from "../components/chat-context";
import { decisionKind } from "../components/decision-label";
import { longRun } from "../components/thread-health";
import { finished, recentTargets } from "../hooks/use-finished-threads";
import { reasonFor } from "../lib/chat-activity";
import { thread, NOW } from "./fixtures";

afterEach(()=>{cleanup();vi.restoreAllMocks();});

const turn={kind:"turn",turnId:"run"};
const start={threadId:"test",scope:turn,seq:1,type:"turn/started",data:{}};
const end={threadId:"test",scope:turn,seq:3,type:"turn/completed",data:{status:"completed"},createdAt:NOW};
const idle=thread("test",{experimental_statusChangedAt:NOW});
const busy=thread("work",{status:"active",title:"Fix receipts",experimental_statusChangedAt:NOW-1800000});

it("counts only the latest top-level successful completion at the observed transition",async()=>{
  const list=vi.fn();
  const controller=new AbortController();
  const check=(events:unknown[])=>{
    list.mockResolvedValueOnce(events);
    return finished({threads:{events:{list}}} as never,["test","proj_a",NOW],controller.signal);
  };
  expect(await check([end,start])).toBe(true);
  expect(list).toHaveBeenCalledWith({threadId:"test",types:["turn/started","turn/completed"],limit:16,order:"desc",signal:controller.signal});
  for(const rows of [
    [],[start,end],[end],[end,{...start,data:{parentToolCallId:"nested"}}],
    [{...end,threadId:"foreign"},start],[{...end,createdAt:NOW-60_001},start],
    [{...end,scope:{...turn,turnId:"newer"}},start],
    [{...end,data:{status:"interrupted"}},start],[{...end,data:{status:"failed"}},start],
  ])expect(await check(rows)).toBeFalsy();
  controller.abort();
  expect(await check([end,start])).toBe(false);
});

it("bounds discovery by real transition time, excluding hidden, busy and archived work",()=>{
  const old=thread("old",{experimental_statusChangedAt:NOW-86400000,createdAt:NOW-90000000,updatedAt:NOW});
  expect(recentTargets([old,busy,idle,{...idle,isHidden:true},{...idle,archivedAt:NOW},
    {...idle,experimental_statusChangedAt:NOW+1},{...idle,runtimeStatus:"waiting-for-host"}],NOW))
    .toEqual([["test","proj_a",NOW]]);
  const many=Array.from({length:32},(_,i)=>({...idle,id:"t"+i,experimental_statusChangedAt:NOW-i}));
  expect(recentTargets(many.reverse(),NOW).map(t=>t[0])).toEqual(Array.from({length:12},(_,i)=>"t"+i));
});

it("keeps blocked, unavailable and long-running states distinct",()=>{
  expect(reasonFor({...idle,runtimeStatus:"waiting-for-host",indicator:"runtime"})).toBe("queued");
  expect(reasonFor({...idle,runtimeStatus:"error"})).toBe("failed");
  expect(longRun(busy,NOW)).toBe(true);
  expect(longRun(busy,NOW-1)).toBe(false);
  expect(longRun({...busy,hasPendingInteraction:true},NOW)).toBe(false);
  expect(longRun({...busy,status:"idle",activity:{...busy.activity,backgroundAgents:1}},NOW)).toBe(false);
});
it("labels only matching live requests and never returns the contents",()=>{
  const q={threadId:"test",status:"pending",payload:{kind:"user_question",question:"PRIVATE"}};
  const p={...q,payload:{kind:"approval",command:"PRIVATE"}};
  expect(decisionKind([q,p] as never,"test",NOW)).toBe("pulse.approval");
  expect(decisionKind([q,{...p,expiresAt:NOW}] as never,"test",NOW)).toBe("pulse.question");
  expect(decisionKind([{...q,threadId:"other"},{...p,status:"answered"}] as never,"test",NOW)).toBe("status.waitingReply");
});

it("reads a saved recap and one health snapshot only on expansion, with a safe refresh and a direct link",async()=>{
  const onOpen=vi.fn();
  const context=vi.fn().mockResolvedValueOnce({usage:{usedTokens:803,modelContextWindow:1000,estimated:true}})
    .mockRejectedValueOnce(new Error("offline"));
  const recap=vi.fn(async()=>({threadId:"work",projectId:"proj_a",summary:"Retry fixed.",generatedAt:NOW}));
  const step=vi.fn(async()=>({threadId:"work",projectId:"proj_a",live:true,steps:[{status:"active",text:"Test retries"}]}));
  renderSlot({component:()=> <ChatProvider><ActivityRows onOpen={onOpen}
    threads={[busy,busy,idle,thread("hidden",{isHidden:true})]}/></ChatProvider>},{},{
      sdk:{threads:{context}} as never,rpc:{visit_recap:recap,chat_plan:step}});
  expect(context).not.toHaveBeenCalled();
  expect(recap).not.toHaveBeenCalled();
  expect(step).not.toHaveBeenCalled();
  expect(screen.queryByText("hidden")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"receipts"}});
  expect(screen.queryByText("test")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Preview Fix receipts"}));
  expect(await screen.findByText(/Estimated 80%/)).toBeTruthy();
  expect(screen.getByText("Retry fixed.")).toBeTruthy();
  expect(screen.getByText(/Test retries/)).toBeTruthy();
  expect(screen.getByRole("meter").getAttribute("value")).toBe("803");
  fireEvent.click(screen.getByRole("button",{name:"Refresh context reading"}));
  expect(await screen.findByText(/Context usage unavailable/)).toBeTruthy();
  expect(screen.queryByRole("meter")).toBeNull();
  expect(step).toHaveBeenCalledTimes(1);
  expect(recap).toHaveBeenCalledTimes(1);
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Fix receipts"),{ctrlKey:true});
  expect(onOpen).toHaveBeenCalledWith("work",true);
});

it("drops late and foreign replies when expanding a different thread",async()=>{
  let release!:(x:unknown)=>void;
  const context=vi.fn().mockReturnValueOnce(new Promise(r=>{release=r;})).mockResolvedValue({usage:null});
  const recap=vi.fn(()=>({threadId:"other",projectId:"proj_a",summary:"Wrong person"}));
  renderSlot({component:()=> <ChatProvider><ActivityRows onOpen={vi.fn()} threads={[busy,idle]}/></ChatProvider>},{},{
    sdk:{threads:{context}} as never,rpc:{visit_recap:recap,chat_plan:()=>null}});
  fireEvent.click(screen.getByRole("button",{name:"Preview Fix receipts"}));
  fireEvent.click(screen.getByRole("button",{name:"Preview test"}));
  release({usage:{usedTokens:95,modelContextWindow:100}});
  await screen.findByText(/Context usage unavailable/);
  expect(context.mock.calls[0]![0].signal.aborted).toBe(true);
  expect(screen.queryByText("Wrong person")).toBeNull();
  expect(screen.queryByRole("meter")).toBeNull();
});

it("reuses completed results across reads and drops them on a status change",async()=>{
  const now=Date.now()-100;
  const list=vi.fn(async()=>[{...end,createdAt:now},start]);
  const initial={...idle,createdAt:now-2000,experimental_statusChangedAt:now};
  const List=({row}:{row:typeof idle})=>
    <ChatProvider><ActivityRows centre threads={[row,busy]} onOpen={vi.fn()}/></ChatProvider>;
  const view=renderSlot({component:List},{row:initial},{sdk:{threads:{events:{list}}} as never});
  await screen.findByText("test");
  view.rerender(<List row={{...initial,updatedAt:now+1}}/>);
  fireEvent.click(screen.getByRole("button",{name:/^Done/}));
  await waitFor(()=>expect(screen.queryByText("Fix receipts")).toBeNull());
  expect(screen.getByText("test")).toBeTruthy();
  view.rerender(<List row={{...initial,status:"active"}}/>);
  expect(screen.queryByText("test")).toBeNull();
  expect(list).toHaveBeenCalledTimes(1);
});

it("shows measured active lanes, preserves filters and links back only to visible parents",()=>{
  vi.spyOn(Date,"now").mockReturnValue(NOW);
  const lead=thread("lead",{title:"Release review",runtimeStatus:"active"});
  const worker=thread("worker",{title:"Check receipts",status:"active",parentThreadId:"lead",experimental_statusChangedAt:NOW-900000});
  const denied=thread("hidden",{title:"Restricted title",isHidden:true});
  const wait=thread("wait",{title:"Send reminder",hasPendingInteraction:true,parentThreadId:"hidden"});
  const onOpen=vi.fn();
  renderSlot({component:()=> <ChatProvider><ActivityRows centre threads={[lead,worker,denied,wait]} onOpen={onOpen}/></ChatProvider>},{},{
    sdk:{threads:{context:async()=>({usage:null})}} as never,rpc:{visit_recap:()=>null,chat_plan:()=>null}});
  expect(screen.getByText("Review")).toBeTruthy();
  expect(screen.queryByText(/Restricted title/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Lanes"}));
  expect(document.querySelectorAll(".sp-lane-track")).toHaveLength(3);
  const bars=document.querySelectorAll<HTMLElement>(".sp-lane-track > span");
  expect(bars).toHaveLength(1);
  expect(bars[0]!.style.width).toBe("50%");
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"Release"}});
  fireEvent.click(screen.getByRole("button",{name:"Inbox"}));
  expect(screen.queryByText("Send reminder")).toBeNull();
  expect(screen.getByText("Check receipts")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Preview Check receipts"}));
  fireEvent.click(screen.getByRole("button",{name:"Parent Release review"}),{ctrlKey:true});
  expect(onOpen).toHaveBeenCalledWith("lead",true);
});
