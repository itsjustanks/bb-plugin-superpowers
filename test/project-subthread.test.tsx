// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { toast, type Action } from "sonner";
import { ProjectSubthread } from "../components/project-subthread";
import { thread } from "./fixtures";

const environment={id:"env_plan",name:"Plan",branchName:"main",path:"/example/plan",isWorktree:false,
  providerId:null,workspaceDisplayKind:null};
const parent=thread("thr_lead",{title:"Planning chat",providerId:"provider",environment});
const receipt={action:"subthread-review",projectId:parent.projectId,parentId:parent.id,
  parent:"Planning chat",token:"a".repeat(32),environmentId:environment.id,location:"Plan · main",base:null,
  selection:{providerId:parent.providerId,model:"draft",reasoningLevel:"",serviceTier:"default"}};
const success={action:"subthread-launch",projectId:parent.projectId,parentId:parent.id,childId:"thr_child"};
const respond=(body:unknown)=>({ok:true,json:async()=>body});
const start=()=>screen.getByRole<HTMLButtonElement>("button",{name:"Start subthread"});
function open(fetch:ReturnType<typeof vi.fn>){
  vi.stubGlobal("fetch",fetch);
  const opened=vi.fn(),close=vi.fn();
  const view=renderSlot({component:ProjectSubthread},{projectId:parent.projectId,parent,close,opened});
  return {opened,close,view};
}
async function fill(){
  await screen.findByText(/uses your provider allowance/);
  fireEvent.change(screen.getByRole("textbox",{name:"Instructions"}),{target:{value:"Draft a checklist"}});
}
afterEach(()=>{
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("reviews on opening and dispatches only on explicit Start with editable instructions",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(respond({...receipt,base:"main"})).mockResolvedValueOnce(respond(success));
  const {opened}=open(fetch);
  expect(start().disabled).toBe(true);
  await fill();
  expect(screen.getByText("Planning chat",{selector:"strong"})).toBeTruthy();
  const workspace=screen.getByRole<HTMLSelectElement>("combobox",{name:"Workspace"});
  expect(workspace.value).toBe("worktree");
  fireEvent.change(workspace,{target:{value:"reuse"}});
  fireEvent.change(screen.getByRole("textbox",{name:"Title (optional)"}),{target:{value:"  Checklist  "}});
  fireEvent.submit(screen.getByRole("form",{name:"New subthread"}));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(opened).not.toHaveBeenCalled();
  fireEvent.click(start());
  await waitFor(()=>expect(opened).toHaveBeenCalledExactlyOnceWith("thr_child"));
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({
    action:"subthread-launch",projectId:parent.projectId,parentId:parent.id,token:receipt.token,
    instructions:"Draft a checklist",title:"Checklist",workspace:"reuse",selection:receipt.selection,
  });
});

it("toast-reports verified success after unmount and never calls the stale callback",async()=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockResolvedValueOnce(respond(receipt)).mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  const notify=vi.spyOn(toast,"success").mockImplementation(()=>1);
  const {opened,view}=open(fetch);
  await fill();
  fireEvent.click(start());
  fireEvent.click(start());
  expect(fetch).toHaveBeenCalledTimes(2);
  view.unmount();
  await act(async()=>resolve(respond(success)));
  expect(notify).toHaveBeenCalledWith("Subthread started under Planning chat",{action:{
    label:"Open",onClick:expect.any(Function),
  }});
  expect(opened).not.toHaveBeenCalled();
});

it("keeps a hidden draft in place and opens the new child only through the toast action",async()=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockResolvedValueOnce(respond(receipt)).mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  const notify=vi.spyOn(toast,"success").mockImplementation(()=>1);
  const {opened,close,view}=open(fetch);
  await fill();
  fireEvent.click(start());
  const props={projectId:parent.projectId,parent,close,opened};
  view.rerender(<ProjectSubthread {...props} active={false}/>);
  await act(async()=>resolve(respond(success)));
  expect(opened).not.toHaveBeenCalled();
  expect(view.inspection.navigateCalls).toEqual([]);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox",{name:"Instructions"}).value).toBe("Draft a checklist");
  expect(screen.queryByRole("button",{name:"Start subthread"})).toBeNull();
  const action=notify.mock.calls[0]?.[1]?.action;
  expect(action).toMatchObject({label:"Open",onClick:expect.any(Function)});
  const toastAction=action as Action;
  act(()=>toastAction.onClick({} as Parameters<Action["onClick"]>[0]));
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_child"}]);
});

it("reports a hidden launch error by toast and keeps it visible on return",async()=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockResolvedValueOnce(respond(receipt)).mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  const notify=vi.spyOn(toast,"error").mockImplementation(()=>1);
  const {opened,close,view}=open(fetch);
  await fill();
  fireEvent.click(start());
  const props={projectId:parent.projectId,parent,close,opened};
  view.rerender(<ProjectSubthread {...props} active={false}/>);
  await act(async()=>resolve({ok:false,status:503}));
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("Couldn’t confirm"));
  view.rerender(<ProjectSubthread {...props} active/>);
  expect(screen.getByRole("alert").textContent).toMatch(/Couldn’t confirm/);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox",{name:"Instructions"}).value).toBe("Draft a checklist");
  expect(opened).not.toHaveBeenCalled();
});

it("discards a stale review on changing parent and blocks a mismatched launch receipt",async()=>{
  let resolve:(value:unknown)=>void=()=>{};
  const other=thread("thr_other",{title:"Other chat",providerId:parent.providerId,environment});
  const fetch=vi.fn().mockImplementationOnce(()=>new Promise(done=>{resolve=done;}))
    .mockResolvedValueOnce(respond({...receipt,parent:other.displayTitle,parentId:other.id}))
    .mockResolvedValueOnce(respond(success));
  const {view,close,opened}=open(fetch);
  view.rerender(<ProjectSubthread projectId={other.projectId} parent={other} close={close} opened={opened}/>);
  expect(fetch.mock.calls[0]![1].signal.aborted).toBe(true);
  await act(async()=>resolve(respond(receipt)));
  await fill();
  fireEvent.click(start());
  expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn’t confirm/);
  expect(opened).not.toHaveBeenCalled();
  expect(start().disabled).toBe(true);
});
