// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it } from "vitest";
import { ChatProvider } from "../components/chat-context";
import { SidebarRun, sidebarWorker, useDisplayedStep } from "../components/sidebar-run";
import { NOW, thread } from "./fixtures";

const current = thread("active",{title:"Checkout",status:"active",experimental_statusChangedAt:NOW-125000});
const queue = thread("offline",{runtimeStatus:"waiting-for-host"});
const command = thread("test",{activity:{backgroundCommands:2,backgroundAgents:0,planMode:0,workflows:0}});
const input = {thread:current,selected:true,now:NOW,named:false};
afterEach(cleanup);

it("prioritizes running children over queued work, excluding hidden and archived entries",()=>{
  expect(sidebarWorker([queue,current],queue.id)).toBe(current);
  expect(sidebarWorker([current,command],command.id)).toBe(command);
  expect(sidebarWorker([{...current,isHidden:true},{...command,archivedAt:NOW},queue],null)).toBe(queue);
  expect(sidebarWorker([thread("draft",{indicator:"draft"}),thread("idle"),thread("permission",{
    hasPendingInteraction:true,status:"active",
  })],null)).toBeUndefined();
});

it("only mirrors a visible step in the selected thread, project and run",()=>{
  function Producer() { useDisplayedStep(current,"Checking duplicate payments",false); return null; }
  const target=renderSlot({component:()=> <ChatProvider>
    <SidebarRun {...input}/>
    <SidebarRun {...input} selected={false}/>
    <SidebarRun {...input} thread={{...current,id:"peer"}}/>
    <SidebarRun {...input} thread={{...current,projectId:"other"}}/>
    <SidebarRun {...input} thread={{...current,experimental_statusChangedAt:NOW}}/>
  </ChatProvider>},{});
  expect(screen.queryByText("Checking duplicate payments")).toBeNull();
  const pane=renderSlot({component:Producer},{});
  expect(screen.getAllByText("Checking duplicate payments")).toHaveLength(1);
  expect(target.container.querySelector(".sp-elapsed")?.textContent).toBe("2m");
  pane.unmount();
  expect(screen.queryByText("Checking duplicate payments")).toBeNull();
});

it("shows the actual child, distinguishes waiting, and only times a running turn",()=>{
  const view=renderSlot({component:()=> <ChatProvider>
    <SidebarRun {...input} named/>
    <SidebarRun {...input} thread={queue}/>
    <SidebarRun {...input} thread={command}/>
  </ChatProvider>},{});
  expect(screen.getByText("Checkout")).toBeTruthy();
  expect(screen.getByText(/Waiting for the machine/)).toBeTruthy();
  expect(screen.getByText(/2 commands/)).toBeTruthy();
  expect(view.container.querySelectorAll(".sp-elapsed")).toHaveLength(1);
});

it("doesn't treat a blocked step as spinning work",()=>{
  const pane=renderSlot({component:()=> {
    useDisplayedStep(current,"Need sandbox access",true);
    return <ChatProvider><SidebarRun {...input}/></ChatProvider>;
  }},{});
  expect(screen.getByText("Blocked · Need sandbox access")).toBeTruthy();
  expect(pane.container.querySelector(".chat-spinner")).toBeNull();
});

it("keeps the worker name beside the current step on a parent",()=>{
  function Row(){
    useDisplayedStep(current,"Confirm refunds",false);
    return <ChatProvider><SidebarRun {...input} named/></ChatProvider>;
  }
  renderSlot({component:Row},{});
  expect(screen.getByText("Checkout · Confirm refunds")).toBeTruthy();
});
