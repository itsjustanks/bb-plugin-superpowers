// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { project, thread } from "./fixtures";
import { HANDOFF_LIMIT, confirmContinuation, contextLevel, continuationDraft, eligibleOrigin, handoffText } from "../lib/project-handoff";
import { HandoffOverlay, continueAction, reviewHandoff } from "../components/project-handoff";

const source=thread("thr_handover",{displayTitle:"Pricing cleanup",projectId:"proj_personal"});
const projects=[project("proj_personal","Personal",true),project("proj_docs","Docs")];
const visible={...source,visibility:"visible",deletedAt:null};
const signal=()=>new AbortController().signal;
const projectRow={id:"proj_docs",kind:"standard",name:"Docs"};

afterEach(()=>{
  const close=screen.queryByRole("button",{name:"Close handoff"});
  if(close)fireEvent.click(close);
  cleanup();
});

it("keeps the source untouched and never copies attachments, pin state or the source checkout to a new project",()=>{
  const text="Verify the invoice path";
  const contact={...source, isPinned:true, environment:{id:"env_a",name:"Secret folder"}};
  const draft=continuationDraft(contact,projectRow.id,text,false);
  expect(draft).toEqual({initialPrompt:[text],projectId:projectRow.id,focusPrompt:true,placement:{pinned:false,sectionId:null}});
  expect(continuationDraft(contact,source.projectId,text,true)?.initialPrompt.at(-1)).toMatchObject({
    kind:"thread",projectId:source.projectId,threadId:source.id,
  });
  expect(continuationDraft(source,"other",text,true)).toBeNull();
  expect(continuationDraft(source,"proj_a","  ",true)).toBeNull();
  expect(continuationDraft(source,"proj_a","x".repeat(HANDOFF_LIMIT+1),true)).toBeNull();
  expect(eligibleOrigin({...source,isHidden:true})).toBe(false);
  expect(eligibleOrigin({...source,archivedAt:111})).toBe(false);
  expect(continueAction.item({thread:source} as never)).not.toBeNull();
  expect(continueAction.item({thread:{...source,isHidden:true}} as never)).toBeNull();
});

it("never hides extra thread links behind an editable summary",()=>{
  const initial=handoffText(source,{text:"raw @thread:thr_foreign",bounded:true,
    points:[{seq:2,label:"Latest update",text:"Confirmed on mobile."}]});
  expect(initial).toContain("Confirmed on mobile.");
  expect(initial).not.toMatch(/@thread:|#msg/);
  expect(handoffText({...source,displayTitle:"password=xyz"},null)).not.toContain("xyz");
});

it.each([
  ["hidden", {...visible,visibility:"hidden"},projectRow],
  ["moved", {...visible,projectId:"proj_b"},projectRow],
  ["archived",{...visible,archivedAt:1000},projectRow],
  ["deleted",{...visible,deletedAt:1000},projectRow],
  ["new project",visible,{...projectRow,id:"proj_replacement"}],
  ["renamed project",visible,{...projectRow,name:"Accounts"}],
])("fails closed if the project or source changed (%s)",async(_,row,target)=>{
  const sdk={threads:{list:async()=>[row]},projects:{get:async()=>target}};
  expect(await confirmContinuation(sdk as never,source,projects[1]!,signal())).toBe(false);
});

it("treats inaccessible or bogus context measurements as unknown and uses the actual provider window",()=>{
  const sample={usedTokens:8000,modelContextWindow:10000,estimated:true};
  expect(contextLevel(sample)).toMatchObject({high:true,percent:80,estimated:true});
  expect(contextLevel({...sample,usedTokens:7999})?.high).toBe(false);
  expect(contextLevel(null)).toBeNull();
  expect(contextLevel({...sample,modelContextWindow:0})).toBeNull();
  expect(contextLevel({...sample,usedTokens:NaN})).toBeNull();
});

function open(list=async()=>[visible],text="",attachmentCount=0) {
  const timeline=vi.fn(async()=>({rows:[
    {threadId:source.id,kind:"conversation",role:"user",messageSeq:20,createdAt:200,text:"Check the annual total."},
    {threadId:"thr_wrong",kind:"conversation",role:"assistant",messageSeq:21,createdAt:202,text:"Must never show."},
    {threadId:source.id,kind:"conversation",role:"assistant",messageSeq:22,createdAt:203,text:"Updated the invoice."},
  ],timelinePage:{olderCursor:null}}));
  const sdk={threads:{list,timeline},projects:{get:async()=>projectRow}};
  const view=renderSlot({component:HandoffOverlay},{},{
    composer:{scope:{kind:"new-thread",projectId:source.projectId},text,attachmentCount},
    sidebarThreads:{status:"ready",threads:[source],projects,sections:[]},
    rpc:{visit_recap:()=>null},sdk:sdk as never,
  });
  expect(timeline).not.toHaveBeenCalled();
  act(()=>reviewHandoff(source));
  return {view,timeline};
}

it("previews a bounded handoff, switches off cross-project mentions, respects edits and opens only the reviewed draft",async()=>{
  const {view,timeline}=open();
  const field=await screen.findByRole("textbox",{name:"Handoff"}) as HTMLTextAreaElement;
  await waitFor(()=>expect(field.value).toContain("Updated the invoice."));
  expect(field.value).not.toContain("Must never show");
  expect(timeline).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    threadId:source.id,includeNestedRows:false,segmentLimit:8,deferContent:true,
  }));
  const linked=screen.getByRole("checkbox") as HTMLInputElement;
  expect(linked.checked).toBe(true);
  fireEvent.change(screen.getByLabelText("Destination project"),{target:{value:"proj_docs"}});
  expect(linked.checked).toBe(false);
  fireEvent.change(field,{target:{value:"Continue by checking taxes."}});
  expect(view.inspection.navigateCalls).toEqual([]);
  fireEvent.click(screen.getByRole("button",{name:"Open draft"}));
  await waitFor(()=>expect(view.inspection.navigateCalls).toEqual([{method:"toCompose",options:{focusPrompt:false}},{
    method:"toCompose",options:continuationDraft(source,"proj_docs","Continue by checking taxes.",false),
  }]));
  expect(view.composer.submits).toEqual([]);
});

it("does nothing on a late verification after dismissal",async()=>{
  let unlock!:(v:typeof visible[])=>void;
  const pending=new Promise<typeof visible[]>(resolve=>unlock=resolve);
  const {view}=open(()=>pending);
  await waitFor(()=>expect((screen.getByRole("textbox",{name:"Handoff"}) as HTMLTextAreaElement).value).toContain("Updated"));
  fireEvent.change(screen.getByLabelText("Destination project"),{target:{value:"proj_docs"}});
  fireEvent.click(screen.getByRole("button",{name:"Open draft"}));
  fireEvent.click(screen.getByRole("button",{name:"Close handoff"}));
  await act(async()=>unlock([visible]));
  expect(view.inspection.navigateCalls).toEqual([]);
});

it.each([["Existing draft",0],["",1],[" ",0]] as const)("leaves an existing new thread draft and its destination intact (%s, %i)",async(text,files)=>{
  const {view}=open(undefined,text,files);
  const field=await screen.findByRole("textbox",{name:"Handoff"}) as HTMLTextAreaElement;
  await waitFor(()=>expect(field.value).toContain("Updated"));
  fireEvent.change(screen.getByLabelText("Destination project"),{target:{value:"proj_docs"}});
  fireEvent.change(field,{target:{value:"Keep this handoff available."}});
  fireEvent.click(screen.getByRole("button",{name:"Open draft"}));
  await screen.findByText(/Your New thread draft is still in place/);
  expect(field.value).toBe("Keep this handoff available.");
  expect(view.inspection.navigateCalls).toEqual([{method:"toCompose",options:{focusPrompt:false}}]);
  expect(view.composer.submits).toEqual([]);
});

it("preserves the draft after the destination moves while BB mounts New thread",async()=>{
  let reads=0;
  const {view}=open(async()=>++reads===1?[visible]:[]);
  await waitFor(()=>expect((screen.getByRole("textbox",{name:"Handoff"}) as HTMLTextAreaElement).value).toContain("Updated"));
  fireEvent.change(screen.getByLabelText("Destination project"),{target:{value:"proj_docs"}});
  fireEvent.click(screen.getByRole("button",{name:"Open draft"}));
  await screen.findByText(/Couldn’t verify/);
  expect(view.inspection.navigateCalls).toEqual([{method:"toCompose",options:{focusPrompt:false}}]);
});
