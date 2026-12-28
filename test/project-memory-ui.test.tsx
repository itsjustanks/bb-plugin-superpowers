// @vitest-environment jsdom
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectMemory } from "../components/project-memory";
import type { MemoryRequest } from "../lib/project-memory";

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const projectId="proj_violet";
const local={projectId,source:"private",canShare:true,enabled:false,revision:0,rows:[],dos:"",donts:""};
const row={id:"mem_sample",version:1,summary:"Label samples"};
function open(respond:(cmd:MemoryRequest)=>Response|Promise<Response>,onWriting?:(editing:boolean)=>void){
  const calls:MemoryRequest[]=[];
  vi.stubGlobal("fetch",async (_:string,init:RequestInit)=>{
    const cmd=JSON.parse(String(init.body));
    calls.push(cmd);
    return respond(cmd);
  });
  const view=renderSlot({component:ProjectMemory},{projectId,onWriting});
  return {view,calls};
}
const click=async(name:string|RegExp)=>fireEvent.click(await screen.findByRole("button",{name}));
const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});

it("keeps new entries and editable agreements private when BB Memory is unavailable",async()=>{
  const {calls}=open(cmd=>{
    if(cmd.source==="bb")return new Response(null,{status:503});
    if(cmd.action==="add")return Response.json({...local,revision:1,rows:[row]});
    if(cmd.action==="agreements")return Response.json({...local,rows:[row],dos:cmd.dos,donts:cmd.donts,revision:2});
    return Response.json(local);
  });
  await click("Add memory");
  change("Summary",row.summary);
  await click("Save");
  await screen.findByText(row.summary);
  await click("Edit agreements");
  change("Do rule 1","Record the batch");
  change("Don’t rule 1","Mix batches");
  await click("Save");
  expect(await screen.findByText("Record the batch")).toBeTruthy();
  expect(calls.map(c=>c.action)).toEqual(["list","add","agreements"]);
  expect(calls[2]).toMatchObject({revision:1,source:"private",donts:"Mix batches",enabled:false});
  await click("Show BB memories");
  expect((await screen.findByRole("alert")).textContent).toContain("BB Memory is unavailable");
  expect(screen.getByText(row.summary)).toBeTruthy();
});

it("only inspects after selection, edits at the reviewed version and confirms forgetting",async()=>{
  let current={...row,name:"labels"};
  const {calls}=open(cmd=>{
    if(cmd.source==="private")return Response.json(local);
    const base={source:"bb",projectId};
    if(cmd.action==="inspect")return Response.json({...base,...row,version:current.version,summary:current.summary,details:"Batch 42"});
    if(cmd.action==="edit")current={...current,version:2,summary:cmd.summary};
    return Response.json({...base,rows:cmd.action==="forget"?[]:[current]});
  });
  await click("Show BB memories");
  await click(/Label samples/);
  expect(await screen.findByText("Batch 42")).toBeTruthy();
  await click("Edit");
  change("Summary","Label each batch");
  await click("Save");
  await click(/Label each batch/);
  await click("Forget");
  await click("Cancel");
  expect(calls.some(c=>c.action==="forget")).toBe(false);
  await click("Forget");
  await click("Confirm forget");
  expect(await screen.findByText("Memory forgotten.")).toBeTruthy();
  expect(calls.filter(c=>c.source==="bb").map(c=>c.action)).toEqual(["list","inspect","edit","inspect","forget"]);
  expect(calls.at(-1)).toMatchObject({version:2,id:row.id,confirm:true,source:"bb"});
});

it("drops the previous inventory and ignores an outstanding detail after a project switch",async()=>{
  let finish!:(r:Response)=>void;
  const pending=new Promise<Response>(resolve=>{finish=resolve;});
  const {view}=open(cmd=>cmd.action==="inspect"?pending:Response.json(cmd.projectId===projectId?
    {...local,rows:[row],revision:1,dos:"Seal the bag"}:{...local,projectId:cmd.projectId}));
  await click(row.summary);
  view.rerender(<ProjectMemory projectId="proj_cedar"/>);
  expect(screen.queryByText("Seal the bag")).toBeNull();
  await act(async()=>finish(Response.json({...row,projectId,source:"private",details:"Earlier details"})));
  expect(await screen.findByText("No private memories yet.")).toBeTruthy();
  expect(screen.queryByText("Earlier details")).toBeNull();
  expect(screen.queryByText(row.summary)).toBeNull();
});

it("keeps a stale draft for copying and blocks another save until refresh",async()=>{
  const {calls}=open(cmd=>cmd.action==="list"?Response.json(local):new Response(null,{status:409}));
  await click("Add memory");
  change("Summary","Keep the sample log");
  await click("Save");
  expect((await screen.findByRole("alert")).textContent).toContain("Refresh");
  expect((screen.getByLabelText("Summary") as HTMLInputElement).value).toBe("Keep the sample log");
  expect((screen.getByRole("button",{name:"Save"}) as HTMLButtonElement).disabled).toBe(true);
  expect(calls).toHaveLength(2);
});

it("rejects an inventory returned for a different project",async()=>{
  open(()=>Response.json({...local,projectId:"proj_hill",dos:"Never render this"}));
  await screen.findByRole("alert");
  expect(screen.queryByText("Never render this")).toBeNull();
});

it("preserves long private drafts and checks credentials before enabling sharing",async()=>{
  const writing=vi.fn();
  const {calls}=open(cmd=>Response.json(cmd.action==="agreements"?
    {...local,dos:cmd.dos,donts:cmd.donts,enabled:cmd.enabled,revision:cmd.revision+1}:local),writing);
  await click("Edit agreements");
  expect(writing).toHaveBeenLastCalledWith(true);
  const share=screen.getByRole("checkbox",{name:"Share agreements with all project chats"}) as HTMLInputElement;
  expect(share.checked).toBe(false);
  const long="a".repeat(401);
  change("Do rule 1",long);
  fireEvent.click(share);
  await click("Save");
  expect((await screen.findByRole("alert")).textContent).toContain("400");
  expect((screen.getByLabelText("Do rule 1") as HTMLTextAreaElement).value).toBe(long);
  change("Do rule 1","api_key=synthetic");
  await click("Save");
  expect(screen.getByRole("alert").textContent).toContain("credentials");
  expect(calls).toHaveLength(1);
  change("Do rule 1","Record weights");
  await click("Save");
  await screen.findByText("Shared with agents in all project chats.");
  expect(calls.at(-1)).toMatchObject({enabled:true,dos:"Record weights"});
  expect(writing).toHaveBeenLastCalledWith(false);
  await click("Edit agreements");
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  await click("Save");
  await screen.findByText("Private to you.");
  expect(calls.at(-1)).toMatchObject({enabled:false});
});

it("indicates unsupported rows and tracks both drafts through cancel and unmount",async()=>{
  const writing=vi.fn();
  const summary="First line\nSecond line";
  const {view,calls}=open(cmd=>{
    if(cmd.source==="private")return Response.json(local);
    if(cmd.action==="inspect")return Response.json({...row,summary,details:"Details",projectId,source:"bb"});
    return Response.json({projectId,source:"bb",unsupported:2,rows:[{...row,summary,name:"label"}]});
  },writing);
  await click("Show BB memories");
  await screen.findByText(/Some memories need review/);
  await click(/First line/);
  await click("Edit");
  expect(writing).toHaveBeenLastCalledWith(true);
  await click("Add memory");
  const fields=screen.getAllByLabelText("Summary") as HTMLTextAreaElement[];
  expect(fields[1]!.value).toBe(summary);
  fireEvent.keyDown(fields[0]!,{key:"Escape"});
  expect(writing).toHaveBeenLastCalledWith(true);
  await click("Save");
  await screen.findByText("Memory saved.");
  expect(calls.at(-1)).toMatchObject({action:"edit",summary});
  expect(writing).toHaveBeenLastCalledWith(false);
  await click("Add memory");
  expect(writing).toHaveBeenLastCalledWith(true);
  view.unmount();
  expect(writing).toHaveBeenLastCalledWith(false);
});

it("keeps oversized edits intact for correction instead of silently clipping them",async()=>{
  const {calls}=open(cmd=>Response.json(cmd.action==="inspect"?
    {projectId,source:"private",...row,details:"Notes"}:{...local,revision:1,rows:[row]}));
  await click(row.summary);
  await click("Edit");
  const text="a".repeat(401);
  change("Summary",text);
  await click("Save");
  expect(screen.getByRole("alert").textContent).toContain("400");
  const field=screen.getByLabelText("Summary") as HTMLTextAreaElement;
  expect(field.hasAttribute("maxlength")).toBe(false);
  expect(field.value).toBe(text);
  expect(calls.map(c=>c.action)).toEqual(["list","inspect"]);
});

it("edits persistent rules with keyboard focus and preserves existing separators and duplicates",async()=>{
  const dos="Mark trays\r\n\r\n  Keep labels\nMark trays";
  const donts="Move labels\nSkip checks";
  const {calls}=open(cmd=>Response.json(cmd.action==="agreements"?
    {...local,dos:cmd.dos,donts:cmd.donts,revision:8}:{...local,dos,donts,revision:7}));
  await screen.findByRole("list",{name:"Do’s"});
  expect(screen.getAllByText("Mark trays")).toHaveLength(2);
  expect(screen.queryByRole("checkbox")).toBeNull();
  await click("Edit agreements");
  expect(document.activeElement).toBe(screen.getByLabelText("Do rule 1"));
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  change("Do rule 2","  Keep tags");
  await click("Add Do rule");
  expect(document.activeElement).toBe(screen.getByLabelText("Do rule 4"));
  change("Do rule 4","Log weights");
  await click("Remove Don’t rule 1");
  expect(document.activeElement).toBe(screen.getByLabelText("Don’t rule 1"));
  await click("Remove Don’t rule 1");
  expect(document.activeElement).toBe(screen.getByRole("button",{name:"Add Don’t rule"}));
  await click("Add Don’t rule");
  change("Don’t rule 1","Lose tags");
  fireEvent.keyDown(screen.getByLabelText("Don’t rule 1"),{key:"Enter"});
  expect(document.activeElement).toBe(screen.getByLabelText("Don’t rule 2"));
  change("Don’t rule 2","Skip checks");
  expect(calls).toHaveLength(1);
  await click("Save");
  await screen.findByText("Working agreements saved.");
  expect(calls[1]).toEqual({action:"agreements",source:"private",projectId,revision:7,
    dos:"Mark trays\r\n\r\n  Keep tags\nMark trays\nLog weights",donts:"Lose tags\nSkip checks",enabled:false});
});

it("does not enable unavailable sharing or drop oversize drafts on validation and conflicts",async()=>{
  const writing=vi.fn();
  const {calls}=open(cmd=>cmd.action==="list"?Response.json({...local,canShare:false,dos:"Earlier"}):
    new Response(null,{status:409}),writing);
  await click("Edit agreements");
  expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
  await click("Add Do rule");
  change("Do rule 2","x".repeat(4000));
  await click("Save");
  expect(screen.getByRole("alert").textContent).toContain("4000");
  expect(calls).toHaveLength(1);
  change("Do rule 2","Later");
  await click("Save");
  await screen.findByText(/Memory changed/);
  expect(calls.at(-1)).toMatchObject({enabled:false,dos:"Earlier\nLater"});
  expect(screen.getByDisplayValue("Later")).toBeTruthy();
  expect(writing).toHaveBeenLastCalledWith(true);
  await click("Save");
  expect(calls).toHaveLength(2);
  await click("Refresh");
  await screen.findByText("Earlier");
  expect(writing).toHaveBeenLastCalledWith(false);
});

it("cancels list edits without saving and discards a late agreement response after a switch",async()=>{
  let finish!:(r:Response)=>void;
  const pending=new Promise<Response>(resolve=>{finish=resolve;});
  const writing=vi.fn();
  const {view,calls}=open(cmd=>cmd.action==="agreements"?pending:
    Response.json({...local,projectId:cmd.projectId,dos:cmd.projectId===projectId?"First":"Other"}),writing);
  await click("Edit agreements");
  change("Do rule 1","Updated");
  fireEvent.keyDown(screen.getByLabelText("Do rule 1"),{key:"Escape"});
  await screen.findByText("First");
  expect(calls).toHaveLength(1);
  await click("Edit agreements");
  change("Do rule 1","Updated");
  await click("Save");
  view.rerender(<ProjectMemory projectId="proj_ash" onWriting={writing}/>);
  await screen.findByText("Other");
  await act(async()=>finish(Response.json({...local,revision:1,dos:"Updated"})));
  expect(screen.queryByText("Updated")).toBeNull();
  expect(screen.queryByText("Working agreements saved.")).toBeNull();
  expect(writing).toHaveBeenLastCalledWith(false);
});

it("counts separators in the shared limit and rejects a stale success without losing the draft",async()=>{
  const {calls}=open(()=>Response.json(local));
  await click("Edit agreements");
  const first="a".repeat(200);
  change("Do rule 1",first);
  await click("Add Do rule");
  change("Do rule 2",first);
  fireEvent.click(screen.getByRole("checkbox"));
  await click("Save");
  expect(screen.getByRole("alert").textContent).toContain("400");
  expect(calls).toHaveLength(1);
  change("Do rule 2","b".repeat(199));
  await click("Save");
  await screen.findByText(/Couldn’t confirm/);
  expect(calls[1]).toMatchObject({enabled:true,dos:first+"\n"+"b".repeat(199)});
  expect(screen.getByDisplayValue(first)).toBeTruthy();
  expect(screen.queryByText("Working agreements saved.")).toBeNull();
  expect((screen.getByRole("button",{name:"Save"}) as HTMLButtonElement).disabled).toBe(true);
});
