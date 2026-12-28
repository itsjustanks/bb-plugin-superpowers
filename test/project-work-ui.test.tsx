// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { ProjectTasks } from "../components/project-tasks";
import { TaskForm, TaskReview } from "../components/project-work";
import { thread } from "./fixtures";

const parent=thread("thr_review",{title:"Planning chat"});
const task={id:"task_one",title:"Update checklist",key:"PLAN-1",status:"todo" as const,board:"board"};
const target={projectId:parent.projectId,parentId:parent.id,board:task.board,taskId:task.id};
const receipt={...target,action:"review",parent:parent.displayTitle,token:"a".repeat(32),task,
  environmentId:null,location:"BB project default",base:null,prompt:"Draft a checklist",
  selection:{providerId:parent.providerId,model:"sample",reasoningLevel:"",serviceTier:"default"}};
const respond=(body:unknown)=>({ok:true,json:async()=>body});
const props={workspace:{name:"Plans",parents:[parent],initial:parent.id},projectId:parent.projectId,task,close:vi.fn()};

afterEach(()=>{
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("offers an explicit link to a verified existing child instead of starting another",async()=>{
  const fetch=vi.fn().mockResolvedValue(respond({...target,action:"review",existing:"thr_child"}));
  vi.stubGlobal("fetch",fetch);
  const view=renderSlot({component:TaskReview},props);
  const open=await screen.findByRole("button",{name:"Open existing subthread"});
  expect(screen.queryByRole("button",{name:"Start subthread"})).toBeNull();
  fireEvent.click(open);
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_child"}]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("avoids focusing the task panel for a hidden success and offers the new child in a toast",async()=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockResolvedValueOnce(respond(receipt)).mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  vi.stubGlobal("fetch",fetch);
  const notify=vi.spyOn(toast,"success").mockImplementation(()=>1);
  const view=renderSlot({component:TaskReview},props);
  fireEvent.click(await screen.findByRole("button",{name:"Start subthread"}));
  view.rerender(<TaskReview {...props} active={false}/>);
  const other=document.createElement("button");
  document.body.append(other);
  other.focus();
  try {
    await act(async()=>resolve(respond({...target,action:"launch",childId:"thr_child",linked:false})));
    expect(document.activeElement).toBe(other);
    expect(notify).toHaveBeenCalledWith("Subthread started. Check the task link.",{
      action:{label:"Open",onClick:expect.any(Function)},
    });
    expect(screen.queryByRole("button",{name:"Start subthread"})).toBeNull();
    expect(screen.getByRole("button",{name:"Open subthread"})).toBeTruthy();
    expect(view.inspection.navigateCalls).toEqual([]);
  } finally {other.remove();}
});

it("requires acknowledgement, release, and a fresh explicit review before offering Start",async()=>{
  const releaseToken="b".repeat(32);
  const fetch=vi.fn()
    .mockResolvedValueOnce(respond({...target,action:"review",existing:null,releaseToken}))
    .mockResolvedValueOnce(respond({...target,action:"release"}))
    .mockResolvedValueOnce(respond(receipt));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:TaskReview},props);
  const release=await screen.findByRole<HTMLButtonElement>("button",{name:"Release launch claim"});
  expect(release.disabled).toBe(true);
  fireEvent.click(release);
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("checkbox",{name:"I checked and found no worker for this task."}));
  fireEvent.click(release);
  const reviewAgain=await screen.findByRole("button",{name:"Review subthread again"});
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({...target,action:"release",token:releaseToken,confirmed:true});
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button",{name:"Start subthread"})).toBeNull();
  fireEvent.click(reviewAgain);
  await screen.findByRole("button",{name:"Start subthread"});
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(JSON.parse(fetch.mock.calls[2]![1].body)).toEqual({...target,action:"review"});
});

it.each([true,false])("reports a hidden save and applies its receipt once (missing board: %s)",async missing=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
  vi.stubGlobal("fetch",fetch);
  const notify=vi.spyOn(toast,"success").mockImplementation(()=>1);
  const created=vi.fn();
  const form={workspace:props.workspace,projectId:parent.projectId,close:vi.fn(),created,
    boards:missing?[]:[{id:task.board,name:"Plans"}]};
  const view=renderSlot({component:TaskForm},form);
  fireEvent.change(screen.getByRole("textbox",{name:"Task title"}),{target:{value:task.title}});
  fireEvent.submit(screen.getByRole("form"));
  view.rerender(<TaskForm {...form} active={false}/>);
  const reply={action:"create",task};
  await act(async()=>resolve(respond({...reply,projectId:parent.projectId,board:task.board})));
  expect(notify).toHaveBeenCalledWith("Task saved in BB Tasks",
    {description:expect.anything()});
  expect(created).toHaveBeenCalledExactlyOnceWith(task);
  fireEvent.submit(screen.getByRole("form"));
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps a hidden failing save visible on return and handles errors after unmount",async()=>{
  let resolve:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockImplementation(()=>new Promise(done=>{resolve=done;}));
  vi.stubGlobal("fetch",fetch);
  const notify=vi.spyOn(toast,"error").mockImplementation(()=>1);
  const created=vi.fn();
  const form={workspace:props.workspace,projectId:parent.projectId,close:vi.fn(),created,boards:[]};
  const view=renderSlot({component:TaskForm},form);
  fireEvent.change(screen.getByRole("textbox",{name:"Task title"}),{target:{value:task.title}});
  fireEvent.submit(screen.getByRole("form"));
  view.rerender(<TaskForm {...form} active={false}/>);
  await act(async()=>resolve({ok:false,status:422}));
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("couldn’t accept"));
  view.rerender(<TaskForm {...form} active/>);
  expect(screen.getByRole("alert").textContent).toMatch(/couldn’t accept/);
  expect(screen.getByRole<HTMLInputElement>("textbox",{name:"Task title"}).value).toBe(task.title);
  fireEvent.submit(screen.getByRole("form"));
  view.unmount();
  await act(async()=>resolve({ok:false,status:503}));
  expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("Couldn’t confirm the save"));
  expect(created).not.toHaveBeenCalled();
});

const pane={workspace:props.workspace,projectId:parent.projectId};
const emptyPage={projectId:parent.projectId,boards:[],board:null,rows:[],next:null};
const page={...emptyPage,boards:[{id:task.board,name:"Planning"}],board:task.board,rows:[task]};
const saveButton=()=>screen.getByRole<HTMLButtonElement>("button",{name:"Save task"});
const typeTitle=()=>fireEvent.change(screen.getByLabelText("Task title"),{target:{value:task.title}});

it("opens an editable draft immediately, waits for the inventory, and saves only once",async()=>{
  let finish:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}))
    .mockResolvedValueOnce(respond({action:"create",projectId:parent.projectId,board:task.board,task}))
    .mockResolvedValueOnce(respond(page));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:ProjectTasks},{...pane,startNew:true});
  typeTitle();
  fireEvent.change(screen.getByLabelText("Description"),{target:{value:"Draft notes"}});
  expect(saveButton().disabled).toBe(true);
  await act(async()=>finish(respond(emptyPage)));
  expect(screen.getByText(/Saving creates a linked/)).toBeTruthy();
  expect(screen.queryByLabelText(/Task prefix/)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
  const form=screen.getByRole("form");
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect((await screen.findByText(task.title)).closest("a")?.getAttribute("href")).toBe("/plugins/tasks/tasks/task/PLAN-1");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({
    action:"create",projectId:parent.projectId,board:null,title:task.title,description:"Draft notes",priority:"none",
    nonce:expect.stringMatching(/^[a-f0-9]{32}$/),
  });
});

it("keeps a draft through a board conflict and requires an explicit choice for multiple links",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(respond(emptyPage)).mockResolvedValueOnce({ok:false,status:409})
    .mockResolvedValueOnce(respond({...page,boards:[...page.boards,{id:"second",name:"Other"}]}))
    .mockResolvedValueOnce({ok:false,status:503});
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:ProjectTasks},pane);
  await screen.findByText(/Save your first task/);
  fireEvent.click(screen.getByRole("button",{name:"New task"}));
  typeTitle();
  fireEvent.click(saveButton());
  fireEvent.click(await screen.findByRole("button",{name:"Refresh boards"}));
  const chooser=await screen.findByRole("combobox",{name:"Board"});
  expect(saveButton().disabled).toBe(true);
  expect(screen.getByDisplayValue(task.title)).toBeTruthy();
  fireEvent.change(chooser,{target:{value:"second"}});
  fireEvent.click(saveButton());
  expect((await screen.findByRole("alert")).textContent).toContain("Check BB Tasks");
  expect(saveButton().disabled).toBe(true);
  expect(JSON.parse(fetch.mock.calls[3]![1].body).board).toBe("second");
});

it("groups the filtered pages by native status and keeps detail and delegation separate",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(respond({...page,next:{board:task.board,cursor:"next"}}))
    .mockResolvedValueOnce(respond({...page,rows:[task,{...task,id:"complete",key:"PLAN-2",title:"Finished",status:"done"}]}));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:ProjectTasks},pane);
  await screen.findByText(task.title);
  const board=screen.getByRole("button",{name:"Board"});
  fireEvent.click(board);
  expect(board.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("heading",{name:"To do 1"})).toBeTruthy();
  expect(screen.getByRole("heading",{name:"Backlog 0"})).toBeTruthy();
  expect(screen.getByText(/More available/)).toBeTruthy();
  expect(screen.getByText(/change its status/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Task filter"),{target:{value:"all"}});
  fireEvent.click(screen.getByRole("button",{name:"Load more tasks"}));
  const done=await screen.findByText("Finished");
  expect(done.closest("a")?.getAttribute("href")).toBe("/plugins/tasks/tasks/task/PLAN-2");
  expect(screen.getByRole("heading",{name:"Done 1"})).toBeTruthy();
  expect(screen.getByRole("heading",{name:"Canceled 0"})).toBeTruthy();
  expect(screen.getByText("2 tasks loaded")).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Review subthread for PLAN-2"})).toBeNull();
  expect(screen.getByRole("button",{name:"Review subthread for PLAN-1"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"List"}));
  expect(screen.queryByRole("heading",{name:"Done 1"})).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("never applies a late inventory or an old draft to another project",async()=>{
  let finish:(value:unknown)=>void=()=>{};
  const fetch=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}))
    .mockResolvedValueOnce(respond({...emptyPage,projectId:"proj_other"}));
  vi.stubGlobal("fetch",fetch);
  const view=renderSlot({component:ProjectTasks},{...pane,startNew:true});
  typeTitle();
  view.rerender(<ProjectTasks {...pane} projectId="proj_other"/>);
  await screen.findByText(/Save your first task/);
  await act(async()=>finish(respond(page)));
  expect(screen.queryByDisplayValue(task.title)).toBeNull();
  expect(screen.queryByText(task.title)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps an unsaved draft local and restores focus on cancel without provisioning",async()=>{
  const fetch=vi.fn().mockResolvedValue(respond(emptyPage));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:ProjectTasks},pane);
  await screen.findByText(/Save your first task/);
  const opener=screen.getByRole("button",{name:"New task"});
  fireEvent.click(opener);
  typeTitle();
  fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
  await vi.waitFor(()=>expect(document.activeElement).toBe(opener));
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("preserves a draft after a lost board receipt until a manual link is verified",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(respond(emptyPage)).mockResolvedValueOnce({ok:false,status:424})
    .mockResolvedValueOnce(respond(emptyPage)).mockResolvedValueOnce(respond(page));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:ProjectTasks},{...pane,startNew:true});
  await screen.findByText(/Saving creates a linked/);
  typeTitle();
  fireEvent.click(saveButton());
  expect((await screen.findByRole("alert")).textContent).toMatch(/manually link/);
  fireEvent.click(screen.getByRole("button",{name:"Refresh boards"}));
  const refresh=await screen.findByRole("button",{name:"Refresh boards"});
  expect(saveButton().disabled).toBe(true);
  fireEvent.click(refresh);
  await screen.findByText("Planning");
  expect(screen.getByDisplayValue(task.title)).toBeTruthy();
  expect(saveButton().disabled).toBe(false);
  expect(fetch.mock.calls.map(([,options])=>JSON.parse(options.body).action)).toEqual(["tasks","create","tasks","tasks"]);
});

it("names one linked board and keeps refresh beside the filter",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(respond({...page,rows:[]})));
  renderSlot({component:ProjectTasks},pane);
  expect(await screen.findByRole("heading",{name:"Planning"})).toBeTruthy();
  expect(screen.getByText("No open tasks on this board.")).toBeTruthy();
  expect(screen.getByLabelText("Task filter").parentElement).toBe(screen.getByRole("button",{name:"Refresh tasks"}).parentElement);
});

it("distinguishes an unstarted failure from an unknown worker before release",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(respond({...target,action:"review",existing:"thr_child",
    releaseToken:"c".repeat(32),failed:true})));
  renderSlot({component:TaskReview},props);
  const button=await screen.findByRole<HTMLButtonElement>("button",{name:"Release launch claim"});
  expect(button.disabled).toBe(true);
  expect(screen.getByRole("button",{name:"Open existing subthread"})).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox",{name:/no work started or is queued/}));
  expect(button.disabled).toBe(false);
  expect(screen.queryByRole("button",{name:"Start subthread"})).toBeNull();
});
