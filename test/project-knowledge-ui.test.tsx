// @vitest-environment jsdom
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectKnowledge, ProjectKnowledgeReview } from "../components/project-knowledge";
import { EXCERPT_LIMIT, FILE_BYTES, byteLength, type KnowledgeRequest } from "../lib/project-knowledge";
import { thread } from "./fixtures";

const current=thread("thr_colors"),projectId=current.projectId;
const scope={kind:"thread" as const,threadId:current.id,projectId,environmentId:null};
const props={current,projectId,inChat:true};
const text="Ochre\n<img src=x>\n"+"a".repeat(EXCERPT_LIMIT);
const file={id:"a".repeat(32),digest:"b".repeat(64),name:"Colours.md",bytes:byteLength(text)};
const index={projectId,files:[file]},detail={...file,text,projectId};
const empty={projectId,files:[]};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

function mount(reply:(cmd:KnowledgeRequest)=>Response|Promise<Response>,options=props){
  const calls:KnowledgeRequest[]=[];
  vi.stubGlobal("fetch",async(_url:string,init:RequestInit)=>{
    const cmd=JSON.parse(String(init.body));
    calls.push(cmd);
    return reply(cmd);
  });
  const onWriting=vi.fn();
  const view=renderSlot({component:ProjectKnowledge},{...options,onWriting},{composer:{scope,text:"Draft"}});
  return {view,calls,onWriting};
}
const click=async(name:string|RegExp)=>fireEvent.click(await screen.findByRole("button",{name}));
function choose(data:Uint8Array,name=file.name){
  const local=new File([new Uint8Array(data)],name);
  const read=vi.fn(async()=>data.buffer);
  Object.defineProperty(local,"arrayBuffer",{value:read});
  fireEvent.change(screen.getByLabelText("Choose reference file"),{target:{files:[local]}});
  return read;
}
function select(end:number){
  const field=screen.getByLabelText("Reference text") as HTMLTextAreaElement;
  field.focus();
  field.setSelectionRange(0,end);
  fireEvent.select(field);
}
const respond=(cmd:KnowledgeRequest)=>Response.json(cmd.action==="read"?detail:index);

it("keeps review local until explicit upload, supports cancellation, and requires confirmation to remove",async()=>{
  const {view,calls,onWriting}=mount(cmd=>Response.json(cmd.action==="upload"?index:empty));
  await screen.findByText(/0 \/ 16 files/);
  const data=new TextEncoder().encode(text);
  choose(data);
  const review=await screen.findByLabelText("Review file before upload") as HTMLTextAreaElement;
  expect(review.value).toBe(text);
  expect(review.readOnly).toBe(true);
  expect(view.container.querySelector("img")).toBeNull();
  expect(onWriting).toHaveBeenLastCalledWith(true);
  await click("Cancel");
  expect(onWriting).toHaveBeenLastCalledWith(false);
  choose(data);
  await screen.findByText("Upload file");
  expect(calls).toEqual([{projectId,action:"list"}]);
  await click("Upload file");
  await click("Remove "+file.name);
  await click("Cancel");
  await click("Remove "+file.name);
  expect(calls).toHaveLength(2);
  await click("Confirm removal");
  await screen.findByText("File removed.");
  expect(calls.slice(1)).toEqual([{projectId,action:"upload",name:file.name,text},
    {projectId,action:"remove",id:file.id,digest:file.digest,confirm:true}]);
  expect(view.composer.text).toBe("Draft");
  expect(view.composer.submits).toEqual([]);
});

it("does not read oversized or sensitive files, and rejects malformed UTF-8 locally",async()=>{
  const {calls}=mount(()=>Response.json(empty));
  await screen.findByText(/0 \/ 16 files/);
  expect(choose(new Uint8Array(FILE_BYTES+1))).not.toHaveBeenCalled();
  expect(choose(new Uint8Array([65]),".env.txt")).not.toHaveBeenCalled();
  choose(new Uint8Array([0xc3,0x28]));
  await screen.findByText(/readable UTF-8/);
  expect(screen.queryByText("Upload file")).toBeNull();
  expect(calls).toHaveLength(1);
});

it("only copies or appends a short selection on explicit request and never submits",async()=>{
  const {view,calls}=mount(respond);
  await screen.findByText(file.name);
  expect(calls).toEqual([{projectId,action:"list"}]);
  await click(/^Colours[.]md/);
  await screen.findByLabelText("Reference text");
  expect(screen.queryByRole("button",{name:"Select all"})).toBeNull();
  expect(calls[1]).toEqual({action:"read",projectId,id:file.id,digest:file.digest});
  expect(view.container.querySelector("img")).toBeNull();
  await click("Add to draft");
  select(text.length);
  await click("Add to draft");
  await click("Copy selection");
  expect(view.composer.text).toBe("Draft");
  expect(view.inspection.experimental_clipboardWrites).toEqual([]);
  select(5);
  await click("Copy selection");
  expect(view.inspection.experimental_clipboardWrites).toEqual([{text:"Ochre"}]);
  await click("Add to draft");
  expect(view.composer.text).toBe("Draft\n\nReference from Colours.md\n\n> Ochre");
  expect(view.composer.submits).toEqual([]);
  expect(view.composer.attachmentCount).toBe(0);
  expect(calls).toHaveLength(2);
});

it("offers copy only outside a chat and drops the draft action on an editor switch",async()=>{
  const {view}=mount(respond,{...props,inChat:false});
  await click(/^Colours[.]md/);
  await screen.findByLabelText("Reference text");
  expect(screen.queryByText("Add to draft")).toBeNull();
  view.rerender(<ProjectKnowledge {...props}/>);
  await click(/^Colours[.]md/);
  await screen.findByLabelText("Reference text");
  select(5);
  expect(screen.getByText("Add to draft")).toBeTruthy();
  await view.setComposerScope({...scope,environmentId:"env_other"});
  expect(screen.queryByText("Add to draft")).toBeNull();
  expect(view.composer.submits).toEqual([]);
});

it("clears a late read on project changes and refuses a mismatched detail",async()=>{
  let finish!:(response:Response)=>void;
  const pending=new Promise<Response>(resolve=>{finish=resolve;});
  const {view}=mount(cmd=>cmd.action==="read"?pending:Response.json(cmd.projectId===projectId?index:{...empty,projectId:cmd.projectId}));
  await click(/^Colours[.]md/);
  view.rerender(<ProjectKnowledge projectId="proj_other" inChat={false}/>);
  await act(async()=>finish(Response.json(detail)));
  await screen.findByText(/0 \/ 16 files/);
  expect(screen.queryByLabelText("Reference text")).toBeNull();
  expect(screen.queryByText(file.name)).toBeNull();
  view.unmount();
  mount(cmd=>Response.json(cmd.action==="read"?{...detail,digest:"c".repeat(64)}:index));
  await click(/^Colours[.]md/);
  await screen.findByRole("alert");
  expect(screen.queryByLabelText("Reference text")).toBeNull();
});

it("withholds the library for hidden, archived or foreign chat panels",()=>{
  const {view,calls}=mount(respond,{...props,current:{...current,isHidden:true}});
  for(const change of [{archivedAt:10},{isArchived:true},{projectId:"proj_other"}])
    view.rerender(<ProjectKnowledge {...props} current={{...current,...change}}/>);
  expect(calls).toEqual([]);
});

it("discards a local review on a chat switch without uploading or retaining writing state",async()=>{
  const {view,calls,onWriting}=mount(()=>Response.json(empty));
  await screen.findByText(/0 \/ 16 files/);
  choose(new TextEncoder().encode(text));
  await screen.findByLabelText("Review file before upload");
  expect(onWriting).toHaveBeenLastCalledWith(true);
  view.rerender(<ProjectKnowledge {...props} current={thread("thr_paper")} onWriting={onWriting}/>);
  expect(screen.queryByLabelText("Review file before upload")).toBeNull();
  expect(screen.queryByText("Upload file")).toBeNull();
  expect(onWriting).toHaveBeenLastCalledWith(false);
  await screen.findByText(/0 \/ 16 files/);
  expect(calls.every(cmd=>cmd.action==="list")).toBe(true);
});

it("selects a short reference without copying or inserting, then respects manual reselection",async()=>{
  const short="Blue\n"+"x".repeat(EXCERPT_LIMIT-5);
  const meta={...file,bytes:byteLength(short)};
  const {view}=mount(cmd=>Response.json(cmd.action==="read"?{projectId,...meta,text:short}:{projectId,files:[meta]}));
  await click(/^Colours[.]md/);
  await click("Select all");
  const area=screen.getByLabelText("Reference text") as HTMLTextAreaElement;
  expect([area.selectionStart,area.selectionEnd]).toEqual([0,short.length]);
  expect(view.composer.text).toBe("Draft");
  expect(view.inspection.experimental_clipboardWrites).toEqual([]);
  await click("Copy selection");
  expect(view.inspection.experimental_clipboardWrites).toEqual([{text:short}]);
  select(4);
  await click("Add to draft");
  expect(view.composer.text).toBe("Draft\n\nReference from Colours.md\n\n> Blue");
  expect(view.composer.submits).toEqual([]);
});

it("reviews only on demand and confirms a single removal with the displayed project, id and digest",async()=>{
  const calls:unknown[]=[];
  vi.stubGlobal("fetch",async(_url:string,init:RequestInit)=>{
    const cmd=JSON.parse(String(init.body));
    calls.push(cmd);
    return Response.json(cmd.action==="review"?{index,more:false}:empty);
  });
  const view=renderSlot({component:ProjectKnowledgeReview},{});
  const review="Review files from unlisted projects";
  expect(calls).toEqual([]);
  await click(review);
  await screen.findByText(projectId);
  await click("Remove "+file.name);
  await click("Cancel");
  await click("Remove "+file.name);
  expect(calls).toEqual([{action:"review"}]);
  await click("Confirm removal");
  await screen.findByText("Last file removed.");
  expect(calls[1]).toEqual({action:"remove-unlisted",projectId,id:file.id,digest:file.digest,confirm:true});
  expect(screen.queryByText(file.name)).toBeNull();
  expect(view.composer.submits).toEqual([]);
});

it("discards a pending inventory on close and does not reuse it on reopening",async()=>{
  let finish!:(response:Response)=>void;
  const pending=new Promise<Response>(resolve=>{finish=resolve;});
  const fetch=vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(Response.json({index:null,more:false}));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:ProjectKnowledgeReview},{});
  const review="Review files from unlisted projects";
  await click(review);
  await click(review);
  expect(fetch.mock.calls[0]![1].signal.aborted).toBe(true);
  await click(review);
  await act(async()=>finish(Response.json({index,more:false})));
  await screen.findByText("No files outside the current project list.");
  expect(screen.queryByText(file.name)).toBeNull();
});
