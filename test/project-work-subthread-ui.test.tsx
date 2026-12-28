// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectSubthread } from "../components/project-subthread";
import { thread } from "./fixtures";

afterEach(()=>{
  cleanup();
  vi.unstubAllGlobals();
});

it.each([true,false])("uses BB’s provider picker with environment routing when confirmed (%s)",async inWorkspace=>{
  const environmentId=inWorkspace?"env_review":null;
  const parent=thread("thr_parent",{
    providerId:"reviewed_provider",
    environment:environmentId?{id:environmentId,name:"Workspace",path:"/workspace",branchName:"main",
      isWorktree:false,providerId:null,workspaceDisplayKind:"other"}:null,
  });
  const {projectId}=parent;
  const receipt={
    action:"subthread-review",projectId,parentId:parent.id,parent:parent.displayTitle,token:"a".repeat(32),
    environmentId,location:inWorkspace?"Workspace":"BB project default",base:inWorkspace?"main":null,
    selection:{providerId:parent.providerId,model:"reviewed_model",reasoningLevel:"medium"},
  };
  const fetch=vi.fn().mockResolvedValueOnce(Response.json(receipt))
    .mockResolvedValueOnce(Response.json({action:"subthread-launch",projectId,parentId:parent.id,childId:"thr_child"}));
  vi.stubGlobal("fetch",fetch);
  const opened=vi.fn();
  renderSlot({component:ProjectSubthread},{projectId,parent,close:vi.fn(),opened});
  const picker=await screen.findByTestId("bb-provider-model-picker");
  expect(picker.getAttribute("data-routing-kind")).toBe(inWorkspace?"environment":"project");
  expect(picker.getAttribute("data-routing-id")).toBe(environmentId??projectId);
  const provider=screen.getByLabelText<HTMLInputElement>("Provider ID");
  expect(provider.value).toBe(parent.providerId);
  expect(provider.disabled).toBe(!inWorkspace);
  fireEvent.change(screen.getByLabelText("Instructions"),{target:{value:"Check the handoff."}});
  if(inWorkspace){
    fireEvent.change(provider,{target:{value:"alternate_provider"}});
    fireEvent.change(screen.getByLabelText("Model",{selector:"input"}),{target:{value:"alternate_model"}});
    fireEvent.change(screen.getByLabelText("Service tier"),{target:{value:"default"}});
    fireEvent.click(screen.getByRole("button",{name:"Apply execution selection"}));
  }
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(opened).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Start subthread"}));
  await waitFor(()=>expect(opened).toHaveBeenCalledExactlyOnceWith("thr_child"));
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toMatchObject({
    action:"subthread-launch",projectId,parentId:parent.id,token:receipt.token,
    workspace:inWorkspace?"worktree":"reuse",
    selection:inWorkspace?{providerId:"alternate_provider",model:"alternate_model",reasoningLevel:"medium",serviceTier:"default"}:receipt.selection,
  });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("shows an explicit link when BB recovers an existing subthread",async()=>{
  const parent=thread("thr_parent");
  const {projectId}=parent;
  const fetch=vi.fn().mockResolvedValueOnce(Response.json({
    action:"subthread-review",projectId,parentId:parent.id,parent:parent.displayTitle,token:"b".repeat(32),
    environmentId:null,location:"BB project default",base:null,
    selection:{providerId:parent.providerId,model:"reviewed_model",reasoningLevel:""},
  })).mockResolvedValueOnce(Response.json({
    action:"subthread-launch",projectId,parentId:parent.id,childId:"thr_existing",existing:true,
  }));
  vi.stubGlobal("fetch",fetch);
  const opened=vi.fn();
  const view=renderSlot({component:ProjectSubthread},{projectId,parent,close:vi.fn(),opened});
  await screen.findByTestId("bb-provider-model-picker");
  fireEvent.change(screen.getByLabelText("Instructions"),{target:{value:"Check the handoff."}});
  fireEvent.click(screen.getByRole("button",{name:"Start subthread"}));
  const link=await screen.findByRole("button",{name:"Open subthread"});
  expect(opened).not.toHaveBeenCalled();
  fireEvent.click(link);
  expect(view.inspection.navigateCalls).toEqual([{method:"toThread",threadId:"thr_existing"}]);
  expect(fetch).toHaveBeenCalledTimes(2);
});
