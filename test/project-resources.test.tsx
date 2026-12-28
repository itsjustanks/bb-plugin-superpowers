// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectContext } from "../components/project-context";
import type { ProjectSkill } from "../lib/project-context";
import { project, thread } from "./fixtures";

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const projectId="proj_a",environmentId="env_a",root="/workspace/a";
const environment={id:environmentId,name:null,path:root,branchName:"main",isWorktree:true,providerId:null,workspaceDisplayKind:null};
const current=thread("thr_a",{environment});
const other=thread("thr_b",{environment:{...environment,id:"env_b",path:"/workspace/b"}});
const revision="a".repeat(64);

function skill(name:string,changes:Partial<ProjectSkill>={}):ProjectSkill{
  return {id:name,name,filePath:root+"/.bb/skills/"+name+"/SKILL.md",scope:"bb-project",pluginId:null,
    registrySkillId:null,description:null,providers:[],manageable:true,...changes};
}
function deferred<T>(){
  let resolve!:(value:T)=>void;
  const promise=new Promise<T>(done=>{resolve=done;});
  return {promise,resolve};
}
function mount(overrides:Partial<ComponentProps<typeof ProjectContext>>={},skills=[skill("Checklist")]){
  const onNavigate=vi.fn();
  const props:ComponentProps<typeof ProjectContext>={
    project:project(projectId,"Sample"),threads:[current,other],current,inChat:true,tab:"context",
    select:vi.fn(),onNavigate,...overrides,
  };
  const calls=vi.fn(async (_url:string,init:RequestInit)=>{
    const cmd=JSON.parse(String(init.body));
    switch(cmd.action){
      case "read":return Response.json({projectId,threadId:null,project:{revision:0,purpose:""},
        chat:null,book:{revision:0,notes:[]}});
      case "list":return Response.json({projectId,files:[]});
      case "context":return Response.json({projectId,threadId:current.id,chat:"top-level",
        guide:"active",customInstructions:"off",memory:"unknown"});
      case "open":return Response.json({...cmd,revision:null,text:null,binding:revision,branch:"main"});
      default:throw Error("Unexpected request");
    }
  });
  vi.stubGlobal("fetch",calls);
  const get=vi.fn(async ({environmentId:id}:{environmentId:string})=>({
    id,path:id===environmentId?root:"/workspace/b",projectId,hostId:"host_a",branchName:"main",status:"ready",
    lifecycle:{phase:"active"},hostLifecycle:"active",
  }));
  const list=vi.fn(async (_args:{signal?:AbortSignal})=>({skills}));
  const getContent=vi.fn(async ()=>({content:"Original",revision}));
  const update=vi.fn(async ()=>({revision:"b".repeat(64),filePath:skills[0]!.filePath}));
  const view=renderSlot({component:ProjectContext},props,{
    sdk:{environments:{get:get as never},skills:{list,getContent,update}},
  });
  return {view,props,calls,onNavigate,get,list,getContent,update};
}
const button=(name:RegExp|string)=>screen.getByRole<HTMLButtonElement>("button",{name});

it("opens project tabs without reading guide bodies, skills, sources or knowledge on mount",async()=>{
  const {calls,get,list,onNavigate,view}=mount();
  await screen.findByText("a · main");
  await screen.findByText("Saved context");
  expect(get).toHaveBeenCalledTimes(1);
  expect(list).not.toHaveBeenCalled();
  expect(calls).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(calls.mock.calls[0]![1].body))).toEqual({action:"read",projectId,threadId:null});
  expect(screen.queryByText("Project knowledge")).toBeNull();
  for(const name of [/^Skills/,/^Knowledge/,/^Memory/])fireEvent.click(button(name));
  expect(onNavigate.mock.calls).toEqual([["skills"],["knowledge"],["memory"]]);
  expect(view.inspection.navigateCalls).toEqual([]);
  fireEvent.click(screen.getByText("Context sources"));
  await screen.findByText("Active");
  expect(JSON.parse(String(calls.mock.calls[1]![1].body))).toEqual({action:"context",projectId,threadId:current.id});
  expect(calls).toHaveBeenCalledTimes(2);
});

it("blocks navigation out of notes and rename, then opens the selected checkout’s guide editor",async()=>{
  const {calls,onNavigate}=mount();
  await screen.findByText("a · main");
  fireEvent.click(screen.getByText("Context sources"));
  await screen.findByText("Active");
  for(const editor of ["New context","Rename project"]){
    fireEvent.click(button(editor));
    expect(button(/^Knowledge/).disabled).toBe(true);
    fireEvent.click(button(/^Skills/));
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.queryByRole("link",{name:"Superpowers defaults"})).toBeNull();
    expect(screen.queryByRole("button",{name:"BB Memory index"})).toBeNull();
    fireEvent.click(button("Cancel"));
  }
  fireEvent.click(button(/^AGENTS.md/));
  await screen.findByRole("button",{name:"New AGENTS.md"});
  expect(JSON.parse(String(calls.mock.calls.at(-1)![1].body))).toMatchObject({
    action:"open",file:"AGENTS.md",source:{projectId,environmentId,root,branch:"main",hostId:"host_a"},
  });
  expect(screen.queryByText("Context sources")).toBeNull();
});

it("retains embedded Knowledge without navigation and keeps project tabs usable without a checkout",async()=>{
  const {view,props}=mount({onNavigate:undefined});
  await screen.findByText("Project knowledge");
  const onNavigate=vi.fn();
  view.rerender(<ProjectContext {...props} selected="env_missing" onNavigate={onNavigate}/>);
  await screen.findByText(/This checkout is unavailable/);
  expect(button(/^README.md/).disabled).toBe(true);
  fireEvent.click(button(/^Knowledge/));
  expect(onNavigate).toHaveBeenCalledWith("knowledge");
});

it("groups scoped skills by origin, shows all groups before pagination and filters locally by provider",async()=>{
  const {getContent,list}=mount({tab:"skills"},[
    ...Array.from({length:14},(_,i)=>skill("Action "+i)),
    skill("Review",{scope:"shared-project",filePath:root+"/.agents/skills/review/SKILL.md"}),
    skill("Verify",{scope:"provider-project",providers:["Example provider"],description:"Check output"}),
    skill("Extension",{pluginId:"extra"}),skill("Foreign",{filePath:"/workspace/b/task/SKILL.md"}),
  ]);
  await screen.findByText("16 available");
  expect(list).toHaveBeenCalledWith(expect.objectContaining({projectId,environmentId}));
  expect(within(screen.getByRole("region",{name:"Shared"})).getByText(".agents/skills/review/SKILL.md")).toBeTruthy();
  expect(within(screen.getByRole("region",{name:"Provider"})).getByText("Check output")).toBeTruthy();
  const group=within(screen.getByRole("region",{name:"BB"}));
  expect(group.getAllByText(/^Action /)).toHaveLength(12);
  fireEvent.click(button("More BB skills"));
  expect(group.getAllByText(/^Action /)).toHaveLength(14);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"Example provider"}});
  expect(screen.getByText("1 of 16 available")).toBeTruthy();
  expect(screen.queryByText("Review")).toBeNull();
  expect(list).toHaveBeenCalledTimes(1);
  expect(getContent).not.toHaveBeenCalled();
});

it("aborts a late list and never displays it under a new checkout",async()=>{
  const {view,props,list}=mount({tab:"skills"});
  const late=deferred<{skills:ProjectSkill[]}>();
  list.mockReturnValueOnce(late.promise);
  await waitFor(()=>expect(list).toHaveBeenCalledTimes(1));
  view.rerender(<ProjectContext {...props} selected="env_b"/>);
  expect(list.mock.calls[0]![0].signal?.aborted).toBe(true);
  await screen.findByText(/BB found no project skills/);
  await act(async()=>late.resolve({skills:[skill("Late")]}));
  expect(screen.queryByText("Late")).toBeNull();
});

it("retains a draft and blocks a pending skill write if the selection changes during verification",async()=>{
  const {view,props,list,update}=mount({tab:"skills"});
  fireEvent.click(await screen.findByText("Checklist"));
  fireEvent.click(await screen.findByRole("button",{name:"Edit"}));
  fireEvent.change(screen.getByLabelText("Edit document"),{target:{value:"Draft"}});
  const late=deferred<{skills:ProjectSkill[]}>();
  list.mockReturnValueOnce(late.promise);
  fireEvent.click(button("Save changes"));
  await waitFor(()=>expect(list).toHaveBeenCalledTimes(3));
  view.rerender(<ProjectContext {...props} selected="env_b"/>);
  await act(async()=>late.resolve({skills:[skill("Checklist")]}));
  expect(screen.getByDisplayValue<HTMLTextAreaElement>("Draft").readOnly).toBe(true);
  expect(button("Save changes").disabled).toBe(true);
  expect(update).not.toHaveBeenCalled();
});

it("saves a manageable skill with the original project, environment and revision",async()=>{
  const {update}=mount({tab:"skills"});
  fireEvent.click(await screen.findByText("Checklist"));
  fireEvent.click(await screen.findByRole("button",{name:"Edit"}));
  fireEvent.change(screen.getByLabelText("Edit document"),{target:{value:"Updated"}});
  fireEvent.click(button("Save changes"));
  await screen.findByText("Saved to this checkout.");
  expect(update).toHaveBeenCalledWith({projectId,environmentId,skillId:"Checklist",revision,content:"Updated"});
});

it("stops a hidden reader and only resumes the document request when it becomes visible",async()=>{
  const {view,props,list,getContent}=mount({tab:"skills"});
  const late=deferred<{content:string;revision:string}>();
  getContent.mockReturnValueOnce(late.promise);
  fireEvent.click(await screen.findByText("Checklist"));
  await waitFor(()=>expect(getContent).toHaveBeenCalledTimes(1));
  view.rerender(<ProjectContext {...props} tab={null}/>);
  await act(async()=>late.resolve({content:"Late document",revision}));
  view.rerender(<ProjectContext {...props}/>);
  await screen.findByText("Original");
  expect(screen.queryByText("Late document")).toBeNull();
  expect(list).toHaveBeenCalledTimes(3); // Catalog plus one identity check per open.
});

it("keeps a mismatched host out of the skill catalog and excludes foreign or hidden options",async()=>{
  const wrongHost={...current,host:{id:"host_b",name:"Other machine",experimental_icon:"Monitor"}};
  const {list}=mount({tab:"skills",current:wrongHost,threads:[wrongHost,
    thread("thr_x",{projectId:"proj_x",environment:other.environment}),
    thread("thr_hidden",{isHidden:true,environment:other.environment})]});
  await screen.findByText(/This checkout is unavailable/);
  expect(screen.getAllByRole("option")).toHaveLength(2);
  expect(list).not.toHaveBeenCalled();
});

it("keeps an open skill with its original workspace when the automatic orchestrator changes",async()=>{
  const {view,props,update}=mount({tab:"skills",inChat:false});
  fireEvent.click(await screen.findByText("Checklist"));
  fireEvent.click(await screen.findByRole("button",{name:"Edit"}));
  fireEvent.change(screen.getByLabelText("Edit document"),{target:{value:"Updated"}});
  view.rerender(<ProjectContext {...props} tab={null} current={other}/>);
  view.rerender(<ProjectContext {...props} current={other}/>);
  expect(screen.getByDisplayValue<HTMLTextAreaElement>("Updated").readOnly).toBe(false);
  fireEvent.click(button("Save changes"));
  await screen.findByText("Saved to this checkout.");
  expect(update).toHaveBeenCalledWith(expect.objectContaining({environmentId,content:"Updated",revision}));
});

it("retains completed skill writes across a hidden tab without sending twice",async()=>{
  const {view,props,update}=mount({tab:"skills"});
  const result=deferred<{revision:string;filePath:string}>();
  update.mockReturnValueOnce(result.promise);
  fireEvent.click(await screen.findByText("Checklist"));
  fireEvent.click(await screen.findByRole("button",{name:"Edit"}));
  fireEvent.change(screen.getByLabelText("Edit document"),{target:{value:"Updated"}});
  fireEvent.click(button("Save changes"));
  await waitFor(()=>expect(update).toHaveBeenCalledOnce());
  view.rerender(<ProjectContext {...props} tab={null}/>);
  await act(async()=>result.resolve({revision:"b".repeat(64),filePath:skill("Checklist").filePath}));
  view.rerender(<ProjectContext {...props}/>);
  expect(await screen.findByText("Saved to this checkout.")).toBeTruthy();
  expect(screen.getByText("Updated")).toBeTruthy();
  expect(update).toHaveBeenCalledOnce();
});
