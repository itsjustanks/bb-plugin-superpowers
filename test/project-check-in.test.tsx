// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { PluginComposerApi } from "@get-bb/plugin-sdk/app";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import * as media from "../components/ui/hooks/use-media-query";
import { thread } from "./fixtures";
import { ProjectCheckIn, ProjectDraftFocus, reviewCheckIn } from "../components/project-check-in";
import { appendCheckIn, checkInPrompt } from "../lib/project-check-in";

const current=thread("thr_home",{title:"Launch"});
const child=thread("thr_worker",{title:"Product review",parentThreadId:current.id});
const other=thread("thr_parent",{title:"Engineering",providerId:"codex"});
const scope={kind:"thread",threadId:current.id,projectId:current.projectId,environmentId:null} as const;
const owner={...scope,key:"draft"};
const make=(changes={})=>({
  scope,key:owner.key,text:"Keep my text  ",insert:vi.fn(),replace:vi.fn(),submit:vi.fn(),...changes,
}) as unknown as PluginComposerApi;
const rows=[current,child,other];

afterEach(()=>{cleanup();vi.restoreAllMocks();});

it("adds selected native references in one append without reading messages or submitting",()=>{
  const composer=make();
  expect(appendCheckIn(composer,owner,rows,[child.id,other.id])).toBe(true);
  const mention=(t:typeof child)=>({kind:"thread",threadId:t.id,projectId:t.projectId,label:t.displayTitle,from:0,to:0});
  expect(composer.insert).toHaveBeenCalledExactlyOnceWith(
    ["\n\n"+checkInPrompt,"\n",mention(child),"\n",mention(other)],{at:"end"});
  expect(composer.replace).not.toHaveBeenCalled();
  expect(composer.submit).not.toHaveBeenCalled();
});
it("rejects changed drafts, stale scope, unsafe selections and submitting composers",()=>{
  for(const change of [{key:"new"}, {isSubmitting:true}, {scope:{...scope,kind:"queued-message"}},
    ...[{threadId:other.id},{projectId:"proj_other"},{environmentId:"env_changed"}].map(delta=>({scope:{...scope,...delta}}))]){
    const composer=make(change);
    expect(appendCheckIn(composer,owner,rows,[child.id])).toBe(false);
    expect(composer.insert).not.toHaveBeenCalled();
  }
  const composer=make();
  for(const change of [{projectId:"proj_other"},{isHidden:true},{isArchived:true},{archivedAt:22}]){
    expect(appendCheckIn(composer,owner,[current,{...child,...change}],[child.id])).toBe(false);
    expect(appendCheckIn(composer,owner,[{...current,...change},child],[child.id])).toBe(false);
  }
  const extras=Array.from({length:6},(_,i)=>thread("thr_"+i));
  for(const ids of [[],[child.id,child.id],[current.id],["thr_missing"],extras.map(t=>t.id)])
    expect(appendCheckIn(composer,owner,[...rows,...extras],ids)).toBe(false);
  expect(composer.insert).not.toHaveBeenCalled();
});
function setup(threads=rows,threadId=current.id){
  const close=vi.fn();
  const view=renderSlot({component:ProjectCheckIn},{threads,current,close},{
    composer:{text:"Existing draft",scope:{...scope,threadId}},
  });
  const opener=screen.getByRole("button",{name:"Draft a project check-in"});
  fireEvent.click(opener);
  return {opener,close,view};
}
it("only appends after review and limits a check-in to five choices",()=>{
  const choices=Array.from({length:7},(_,i)=>thread("thr_task"+i,{title:"Task "+i}));
  const {view,close}=setup([current,...choices]);
  expect(view.composer.text).toBe("Existing draft");
  const boxes=screen.getAllByRole("checkbox") as HTMLInputElement[];
  boxes.slice(0,5).forEach(box=>fireEvent.click(box));
  expect(boxes[5]?.disabled).toBe(true);
  expect(view.composer.text).toBe("Existing draft");
  fireEvent.click(screen.getByRole("button",{name:"Add to draft · 5"}));
  expect(view.composer.text).toContain("Existing draft\n\n"+checkInPrompt);
  expect(view.composer.draft.mentions).toHaveLength(5);
  expect(view.composer.submits).toEqual([]);
  expect(close).toHaveBeenCalledTimes(1);
});
it("distinguishes same-name chats, supports keyboard cancellation and refuses another pane's draft",()=>{
  const copy={...other,id:"thr_peer"};
  const {opener,view,close}=setup([...rows,copy]);
  const target=screen.getByRole("checkbox",{name:/thr_peer/});
  fireEvent.click(target);
  fireEvent.keyDown(target,{key:"Escape"});
  expect(document.activeElement).toBe(opener);
  expect(view.composer.text).toBe("Existing draft");
  expect(close).not.toHaveBeenCalled();
  view.unmount();
  const mismatch=setup(rows,other.id);
  expect(screen.getByRole("alert").textContent).toContain("own composer");
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(mismatch.view.composer.text).toBe("Existing draft");
});

it("keeps references visible when filtering and returns exactly the reviewed selection",()=>{
  const options=Array.from({length:60},(_,i)=>thread("thr_task"+i,{title:"Task "+i}));
  const {view}=setup([current,...options]);
  fireEvent.click(screen.getByRole("checkbox",{name:/Task 2 Claude/}));
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"Task 57"}});
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  fireEvent.click(screen.getByRole("checkbox",{name:/Task 57/}));
  fireEvent.click(screen.getByRole("checkbox",{name:/Task 2 Claude/}));
  fireEvent.click(screen.getByRole("button",{name:"Add to draft · 1"}));
  expect(view.composer.draft.mentions).toMatchObject([{kind:"thread",threadId:"thr_task57",projectId:current.projectId}]);
  expect(view.composer.submits).toEqual([]);
});

it("focuses one live matching editor, never a stale or duplicate pane and never submits",async()=>{
  const mount=()=>renderSlot({component:ProjectDraftFocus},{},{composer:{scope,text:"Unsent"}});
  const a=mount();
  const owner={...scope,key:a.composer.key};
  const b=mount();
  expect(reviewCheckIn(owner)).toBe(false);
  b.unmount();
  expect(reviewCheckIn(owner)).toBe(true);
  expect(a.composer.focusCount).toBe(1);
  expect(b.composer.focusCount).toBe(0);
  await a.setComposerScope({...scope,threadId:"thr_elsewhere"});
  expect(reviewCheckIn(owner)).toBe(false);
  expect(a.composer.focusCount).toBe(1);
  expect(a.composer.submits).toEqual([]);
  a.unmount();
  expect(reviewCheckIn(owner)).toBe(false);
});

it("lets a phone user review exactly once without adding another draft or focusing a new pane",async()=>{
  vi.spyOn(media,"getMediaQuerySnapshot").mockReturnValue(true);
  const success=vi.spyOn(toast,"success").mockReturnValue(1);
  vi.spyOn(toast,"message").mockReturnValue(2);
  const editor=renderSlot({component:ProjectDraftFocus},{},{composer:{scope,text:"Unsent"}});
  const {view,close}=setup();
  fireEvent.click(screen.getAllByRole("checkbox")[0]!);
  fireEvent.click(screen.getByRole("button",{name:"Add to draft · 1"}));
  expect(close).toHaveBeenCalledTimes(1);
  expect(editor.composer.focusCount).toBe(0);
  const review=success.mock.calls[0]?.[1]?.action;
  if (!review || typeof review!=="object" || !("onClick" in review)) throw new Error("Missing review action");
  expect(review.label).toBe("Review");
  const control=document.createElement("button");
  const blur=vi.spyOn(control,"blur").mockImplementation(()=>{expect(editor.composer.focusCount).toBe(0);});
  review.onClick({currentTarget:control} as Parameters<typeof review.onClick>[0]);
  expect(blur).toHaveBeenCalledOnce();
  expect(editor.composer.focusCount).toBe(1);
  await editor.setComposerScope({...scope,threadId:"thr_other"});
  review.onClick({currentTarget:document.createElement("button")} as Parameters<typeof review.onClick>[0]);
  expect(editor.composer.focusCount).toBe(1);
  expect(toast.message).toHaveBeenCalledTimes(1);
  expect(view.composer.draft.mentions).toHaveLength(1);
  expect(view.composer.submits).toEqual([]);
  expect(editor.composer.submits).toEqual([]);
});
