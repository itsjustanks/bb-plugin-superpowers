// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { bringChat, moveChat, openProjectDraft, ProjectActionOverlay, startChild, FiledChats } from "../components/project-actions";
import { ProjectStatus } from "../components/project-status";
import { project, thread } from "./fixtures";

const alpha=project("proj_a","Alpha"),beta=project("proj_b","Beta");
const chat=thread("thr_parent",{title:"Roadmap"});
const nested=thread("thr_child",{parentThreadId:chat.id,title:"Design"});
const hidden=thread("thr_secret",{isHidden:true,title:"Invisible"});
const projects=[alpha,beta],threads=[chat,nested,hidden];
const list={status:"ready" as const,threads,projects,sections:[]};
function setup(text="",attachmentCount=0,ok=true) {
  const put=vi.fn((_value:unknown)=>({ok}));
  const leads=()=>({revision:1,picks:[],replacements:[],filings:{revision:2,rows:[]}});
  const view=renderSlot({component:ProjectActionOverlay},{},{
    composer:{scope:{kind:"new-thread",projectId:alpha.id},text,attachmentCount},
    sidebarThreads:list,rpc:{project_leads_get:leads,project_place_set:put},
  });
  return {view,put};
}
afterEach(()=>{
  const dismiss=screen.queryByRole("button",{name:"Close"});
  if(dismiss)fireEvent.click(dismiss);
  cleanup();vi.unstubAllGlobals();
});
it("moves only a parent, discloses the workspace and never switches the actual source",async()=>{
  const {put,view}=setup();
  act(()=>bringChat(beta.id));
  const field=await screen.findByLabelText("Parent chat");
  expect(field.textContent).toContain("Roadmap");
  expect(field.textContent).not.toMatch(/Design|Invisible/);
  fireEvent.change(field,{target:{value:chat.id}});
  expect(screen.getByText(/Only your sidebar/)).toBeTruthy();
  expect(put).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Move in sidebar"}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
  expect(put.mock.calls[0]?.[0]).toMatchObject({threadId:chat.id,source:alpha.id,destination:beta.id,
    destinationName:beta.name,previous:null,revision:2});
  expect(view.inspection.navigateCalls).toEqual([]);
});
it("retains the choice after a conflict",async()=>{
  const {put}=setup("",0,false);
  act(()=>moveChat(chat));
  const field=await screen.findByLabelText("Show under") as HTMLSelectElement;
  fireEvent.change(field,{target:{value:beta.id}});
  fireEvent.click(screen.getByRole("button",{name:"Move in sidebar"}));
  expect((await screen.findByRole("alert")).textContent).toContain("list changed");
  expect(field.value).toBe(beta.id);
  expect(put).toHaveBeenCalledOnce();
});
it("uses the original row and project in Filed here, and respects chat search",()=>{
  const open=vi.fn();
  const placements=new Map([[chat.id,{threadId:chat.id,source:alpha.id,destination:beta.id}]]);
  const inputs={...list,open,placements,project:beta,query:"road"};
  renderSlot({component:FiledChats},inputs,{});
  fireEvent.click(screen.getByText("From Alpha"));
  expect(open).toHaveBeenCalledWith(chat);
  cleanup();
  renderSlot({component:FiledChats},{...inputs,query:"other"},{});
  expect(screen.queryByText("Roadmap")).toBeNull();
});
it("reviews the exact nested parent and never starts an agent on open or dismissal",async()=>{
  const fetch=vi.fn(async()=>new Response(null,{status:404}));
  vi.stubGlobal("fetch",fetch);
  const {view}=setup();
  act(()=>startChild(nested));
  expect(await screen.findByText("Design")).toBeTruthy();
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
  expect(fetch).toHaveBeenCalledOnce();
  expect(JSON.parse(String((fetch.mock.calls as unknown as [string,RequestInit][])[0]![1].body)))
    .toEqual({action:"subthread-review",projectId:alpha.id,parentId:nested.id});
  expect(view.inspection.navigateCalls).toEqual([]);
});
it.each([["unrelated",0],["",1],["",0]] as const)("retargets only an empty New chat surface (%s, %s)",async(text,count)=>{
  const {view}=setup(text,count);
  const toCompose=vi.fn();
  act(()=>openProjectDraft({toCompose},beta.id));
  expect(toCompose).toHaveBeenCalledExactlyOnceWith({focusPrompt:false});
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,120));});
  expect(view.inspection.navigateCalls).toEqual(text||count?[]:[{method:"toCompose",options:{projectId:beta.id,focusPrompt:true}}]);
  expect(view.composer.submits).toEqual([]);
});

it("keeps a status draft through a conflict and requires a fresh save",async()=>{
  const empty={projectId:alpha.id,revision:0,entries:[]};
  const existing={stage:"on_track",message:"On schedule",at:1000,id:"a".repeat(32)};
  const mock=vi.fn().mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(new Response(null,{status:409}))
    .mockResolvedValueOnce(Response.json({...empty,revision:1,entries:[existing]}))
    .mockResolvedValueOnce(Response.json({...empty,revision:2,entries:[{...existing,stage:"at_risk",message:"Check date"}]}));
  vi.stubGlobal("fetch",mock);
  renderSlot({component:ProjectStatus},{projectId:alpha.id,active:true,onWriting:vi.fn()},{});
  fireEvent.click(await screen.findByText("Set status"));
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"at_risk"}});
  const note=screen.getByRole("textbox") as HTMLTextAreaElement;
  fireEvent.change(note,{target:{value:"Check date"}});
  fireEvent.click(screen.getByText("Save update"));
  expect((await screen.findByRole("alert")).textContent).toContain("status changed");
  fireEvent.click(screen.getByText("Refresh"));
  await screen.findByText("On schedule");
  expect(note.value).toBe("Check date");
  fireEvent.click(screen.getByText("Save update"));
  await waitFor(()=>expect(screen.queryByRole("textbox")).toBeNull());
  expect(screen.getByText("Check date")).toBeTruthy();
  expect(JSON.parse(mock.mock.calls[3]![1].body)).toEqual({projectId:alpha.id,revision:1,action:"update",stage:"at_risk",message:"Check date"});
});

it("uses a recent recap as an editable project status only on request",async()=>{
  const log={projectId:alpha.id,revision:4,entries:[]};
  const text="The checkout is ready for a phone test.";
  const item={id:nested.id,at:nested.updatedAt};
  const fetch=vi.fn().mockResolvedValueOnce(Response.json(log))
    .mockResolvedValueOnce(Response.json({projectId:alpha.id,rows:[{...item,source:"recap",text}]}))
    .mockResolvedValueOnce(Response.json({...log,revision:5,entries:[
      {id:"a".repeat(32),stage:"at_risk",message:"Phone test delayed",at:1000},
    ]}));
  vi.stubGlobal("fetch",fetch);
  const view=renderSlot({component:ProjectStatus},{
    projectId:alpha.id,active:true,onWriting:vi.fn(),
    threads:[nested,hidden,{...chat,status:"active"},thread("thr_queued",{queuedWork:"waiting"}),
      thread("thr_pending",{hasPendingInteraction:true}),thread("thr_foreign",{projectId:beta.id}),
      thread("thr_failed",{indicator:"unread-error"}),
      thread("thr_background",{activity:{...chat.activity,backgroundCommands:1}})],
  },{});
  fireEvent.click(await screen.findByText("Set status"));
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"at_risk"}});
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Use a recent update"));
  fireEvent.click(await screen.findByRole("button",{name:/checkout is ready.*Design.*Saved recap/i}));
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({projectId:alpha.id,chats:[item]});
  const note=screen.getByRole("textbox") as HTMLTextAreaElement;
  expect(note.value).toBe(text);
  expect(document.activeElement).toBe(note);
  expect(screen.queryByText("Use a recent update")).toBeNull();
  expect(view.inspection.navigateCalls).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(2);
  fireEvent.change(note,{target:{value:"Phone test delayed"}});
  fireEvent.click(screen.getByText("Save update"));
  await screen.findByText("Phone test delayed");
  expect(JSON.parse(fetch.mock.calls[2]![1].body)).toEqual({projectId:alpha.id,revision:4,action:"update",
    stage:"at_risk",message:"Phone test delayed"});
});

it("drops a late reply if the owner has started typing a status",async()=>{
  let finish!:(value:Response)=>void;
  const fetch=vi.fn().mockResolvedValueOnce(Response.json({projectId:alpha.id,revision:0,entries:[]}))
    .mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:ProjectStatus},{projectId:alpha.id,threads,active:true,onWriting:vi.fn()},{});
  fireEvent.click(await screen.findByText("Set status"));
  fireEvent.click(screen.getByText("Use a recent update"));
  const note=screen.getByRole("textbox") as HTMLTextAreaElement;
  fireEvent.change(note,{target:{value:"My update"}});
  await act(async()=>finish(Response.json({projectId:alpha.id,rows:[
    {id:chat.id,at:chat.updatedAt,source:"reply",text:"Stale reply"},
  ]})));
  expect(note.value).toBe("My update");
  expect(screen.queryByText("Stale reply")).toBeNull();
  fireEvent.click(screen.getByText("Cancel"));
  expect(fetch).toHaveBeenCalledTimes(2);
});
