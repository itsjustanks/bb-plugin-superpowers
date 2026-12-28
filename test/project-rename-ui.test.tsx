// @vitest-environment jsdom
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectRename } from "../components/project-rename";
import { PROJECT_RENAME } from "../lib/project-rename";

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const projectId="proj_pearl";
const original="Pearl";
const name="Pearl archive";
const button=(name:string)=>screen.getByRole("button",{name}) as HTMLButtonElement;
const input=()=>screen.getByRole("textbox",{name:"Project name"}) as HTMLInputElement;
const type=(value:string)=>fireEvent.change(input(),{target:{value}});
function open(reply:()=>Promise<Response>,id=projectId){
  const request=vi.fn(async (_url:string,_options:RequestInit)=>reply());
  vi.stubGlobal("fetch",request);
  const onWriting=vi.fn();
  const view=renderSlot({component:ProjectRename},{projectId:id,name:original,onWriting});
  const show=(value:string,key=id)=>view.rerender(<ProjectRename projectId={key} name={value} onWriting={onWriting}/>);
  return {show,request,onWriting};
}

it("keeps Personal read-only, never saves on blur, and cancels edits with Escape",()=>{
  const {show,request,onWriting}=open(async()=>Response.json({}),"proj_personal");
  expect(screen.queryByRole("button")).toBeNull();
  show(original,projectId);
  fireEvent.click(button("Rename project"));
  expect(input().value).toBe(original);
  expect(button("Save").disabled).toBe(true);
  expect(onWriting).toHaveBeenLastCalledWith(true);
  type("  ");
  expect(button("Save").disabled).toBe(true);
  type(name);
  fireEvent.blur(input());
  fireEvent.keyDown(input(),{key:"Escape"});
  expect(onWriting).toHaveBeenLastCalledWith(false);
  expect(screen.getByText(original)).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
});

it("submits once on explicit save and follows later BB project changes",async()=>{
  let finish!:(r:Response)=>void;
  const pending=new Promise<Response>(resolve=>{finish=resolve;});
  const {show,request,onWriting}=open(()=>pending);
  fireEvent.click(button("Rename project"));
  type(" "+name+" ");
  fireEvent.click(button("Save"));
  expect(button("Saving…").disabled).toBe(true);
  expect(button("Cancel").disabled).toBe(true);
  fireEvent.submit(screen.getByRole("form",{name:"Rename project"}));
  expect(request).toHaveBeenCalledTimes(1);
  const [url,init]=request.mock.calls[0]!;
  expect(url).toBe("/api/v1/plugins/superpowers/http"+PROJECT_RENAME);
  expect(init).toMatchObject({method:"POST",cache:"no-store",credentials:"same-origin",redirect:"error"});
  expect(JSON.parse(String(init.body))).toEqual({projectId,expectedName:original,name});
  await act(async()=>finish(Response.json({projectId,name})));
  expect(screen.getByText(name)).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("renamed");
  expect(onWriting).toHaveBeenLastCalledWith(false);
  show(name);
  show(original);
  expect(screen.getByText(original)).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
});

it("keeps drafts visible but prevents saving when the previous name is stale",()=>{
  const {show,request}=open(async()=>Response.json({}));
  fireEvent.click(button("Rename project"));
  type(name);
  show("Other label");
  expect(screen.getByRole("alert").textContent).toContain("changed");
  expect(input().value).toBe(name);
  expect(button("Save").disabled).toBe(true);
  fireEvent.click(button("Cancel"));
  fireEvent.click(button("Rename project"));
  expect(input().value).toBe("Other label");
  expect(request).not.toHaveBeenCalled();
});

it.each([409,503,200])("blocks duplicate submissions after conflict or unconfirmed receipt (%i)",async status=>{
  const {request}=open(async()=>Response.json({projectId:"proj_other",name},{status}));
  fireEvent.click(button("Rename project"));
  type(name);
  fireEvent.click(button("Save"));
  await screen.findByRole("alert");
  expect(input().value).toBe(name);
  expect(button("Save").disabled).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
});

it("discards late receipts after changing project",async()=>{
  let finish!:(r:Response)=>void;
  const pending=new Promise<Response>(resolve=>{finish=resolve;});
  const {show,request,onWriting}=open(()=>pending);
  fireEvent.click(button("Rename project"));
  type(name);
  fireEvent.click(button("Save"));
  show("Ledger","proj_ledger");
  expect(request.mock.calls[0]![1].signal?.aborted).toBe(true);
  await act(async()=>finish(Response.json({projectId,name})));
  expect(screen.getByText("Ledger")).toBeTruthy();
  expect(screen.queryByText(name)).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(onWriting).toHaveBeenLastCalledWith(false);
});

it("allows correcting a rejected label without losing the draft",async()=>{
  const {request}=open(async()=>new Response(null,{status:400}));
  fireEvent.click(button("Rename project"));
  type(name);
  fireEvent.click(button("Save"));
  await screen.findByRole("alert");
  expect(input().value).toBe(name);
  expect(button("Save").disabled).toBe(true);
  type("Cabinet");
  expect(button("Save").disabled).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
});
