// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { OrchestratorReview, stageReview } from "../components/orchestrator-review";
import { project, thread } from "./fixtures";
import type { Destination } from "../lib/chat-activity";
import type { PluginComposerApi } from "@get-bb/plugin-sdk/app";

afterEach(()=>{cleanup();vi.restoreAllMocks();});
const lead=thread("thr_lead",{title:"Orchestrator",isPinned:true});
const choice=thread("thr_choice",{title:"Review transfer",parentThreadId:lead.id,hasPendingInteraction:true});
const suggestion=thread("thr_suggestion",{title:"Receipt copy"});
const scope={kind:"thread",threadId:lead.id,projectId:"proj_a",environmentId:null} as const;

function setup(current=lead,composerId=lead.id) {
  const open=vi.fn();
  const status=vi.fn(()=>({available:true,ready:[suggestion.id],generating:[]}));
  const threads=[lead,choice,suggestion,thread("thr_error",{status:"error",title:"Build"}),
    thread("thr_draft",{indicator:"draft",title:"Private draft"}),
    thread("thr_old",{archivedAt:23,hasPendingInteraction:true}),
    thread("thr_hidden",{isHidden:true,hasPendingInteraction:true}),
    thread("thr_foreign",{parentThreadId:lead.id,projectId:"proj_b",hasPendingInteraction:true})];
  const projects=[project("proj_a","Commerce"),project("proj_b","Studio")];
  const view=renderSlot({component:()=> <OrchestratorReview {...{current,threads,projects,open}}>
    <span>Related work</span></OrchestratorReview>},{},{
      composer:{scope:{...scope,threadId:composerId},text:"Keep this"},
      rpc:{project_leads_get:()=>({revision:1,picks:[{projectId:"proj_a",threadId:lead.id}],replacements:[]}),
        reply_status:status},
    });
  return {view,open,status};
}

it("surfaces pending decisions, failures and ready suggestions only in the project's orchestrator",async()=>{
  const {view,open,status}=setup();
  await screen.findByText("2 to review · 1 suggested");
  expect(status).toHaveBeenCalled();
  expect(screen.getByText("Related work")).toBeTruthy();
  fireEvent.click(screen.getByText("Orchestrator inbox"));
  expect(screen.getByText("Run failed")).toBeTruthy();
  expect(screen.getByText("Decision needed")).toBeTruthy();
  expect(screen.getByText("Suggested reply")).toBeTruthy();
  expect(screen.queryByText(/thr_foreign|Private draft|thr_old|thr_hidden/)).toBeNull();
  expect(view.composer.text).toBe("Keep this");
  fireEvent.click(screen.getByText("Review transfer"));
  expect(open).toHaveBeenCalledWith(choice);
  expect(view.composer.text).toBe("Keep this");
  fireEvent.click(screen.getByRole("button",{name:"Add Receipt copy to orchestrator draft"}));
  expect(view.composer.text).toMatch(/^Keep this\n\nReview this thread/);
  expect(view.composer.draft.mentions).toMatchObject([{kind:"thread",threadId:suggestion.id}]);
  expect(view.composer.submits).toEqual([]);
  expect(open).toHaveBeenCalledTimes(1);
});

it("leaves other parents and children alone",async()=>{
  for(const current of [choice,suggestion]){
    const {view,status}=setup(current);
    await waitFor(()=>expect(screen.getByText("Related work")).toBeTruthy());
    expect(screen.queryByText("Orchestrator inbox")).toBeNull();
    expect(status).not.toHaveBeenCalled();
    view.unmount();
  }
});

it("offers source links only if a split pane has a different composer",async()=>{
  const {view}=setup(lead,"thr_other");
  fireEvent.click(await screen.findByText("Orchestrator inbox"));
  expect(screen.getByText("Review transfer")).toBeTruthy();
  expect(screen.queryByRole("button",{name:/to orchestrator draft/})).toBeNull();
  expect(view.composer.text).toBe("Keep this");
});

it("declines stale, busy, foreign, repeated and private sources before inserting",()=>{
  const owner={...scope,key:"here"};
  const item={thread:choice,reason:"reply"} as Destination;
  const insert=vi.fn();
  const api={key:owner.key,scope,insert,text:"Keep",draft:{mentions:[]}} as unknown as PluginComposerApi;
  for(const diff of [{key:"other"},{scope:{...scope,threadId:"elsewhere"}},{scope:{...scope,environmentId:"elsewhere"}},
    {isSubmitting:true},{draft:{mentions:[{kind:"thread",threadId:choice.id}]}}])
    expect(stageReview({...api,...diff} as PluginComposerApi,owner,item)).toBe(false);
  for(const patch of [{id:lead.id},{projectId:"proj_b"},{isHidden:true},{isArchived:true},{archivedAt:1}])
    expect(stageReview(api,owner,{...item,thread:{...choice,...patch}})).toBe(false);
  expect(stageReview(api,owner,{...item,reason:"draft"})).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});
