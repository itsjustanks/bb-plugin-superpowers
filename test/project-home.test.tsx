// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { attentionTime } from "../lib/chat-activity";
import { ProjectHome } from "../components/project-home";
import { project, thread, NOW } from "./fixtures";

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const projectId="proj_a";
const projects=[project(projectId,"Launch"),project("proj_b","Store"),project("proj_personal","Private",true)];
const threads=[
  thread("thr_rollout",{title:"Rollout",isPinned:true}),
  thread("thr_leaf",{title:"Review",parentThreadId:"thr_rollout",hasPendingInteraction:true}),
  thread("thr_second",{title:"Copy",status:"active"}),
  thread("thr_other",{title:"Review",projectId:"proj_b",hasPendingInteraction:true}),
  thread("thr_hidden",{title:"Hidden",isHidden:true}),
  thread("thr_old",{title:"Previous",isArchived:true,archivedAt:NOW}),
  thread("thr_foreign",{title:"Foreign",projectId:"proj_b",isArchived:true,archivedAt:NOW}),
  thread("thr_personal",{title:"Notes",projectId:"proj_personal"}),
];
const tasks={projectId,boards:[{id:"launch",name:"Milestones"}],board:"launch",next:null,
  rows:[{id:"launch3",key:"SHIP-3",title:"Confirm dates",status:"in_progress"},
    {id:"launch8",key:"SHIP-8",title:"Design review",status:"done"}]};
const row={id:"mc_01",name:"Calendar",slug:"cal",enabled:true,on:true,override:null,revision:"a".repeat(64)};
function open(subPath=projectId, extra={}) {
  return renderSlot({component:ProjectHome},{subPath},{
    sidebarThreads:{status:"ready",threads,projects,sections:[]},rpc:{project_leads_get:()=>({revision:0,picks:[],replacements:[]})},...extra,
  });
}
const button=(name:string|RegExp)=>screen.getByRole("button",{name});
const select=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
function respond(handler:(args:Record<string,unknown>)=>Response=()=>Response.json(tasks)){
  const calls=vi.fn(async (_url:string,{body}:RequestInit)=>handler(JSON.parse(String(body))));
  vi.stubGlobal("fetch",calls);
  return calls;
}
it("saves a project task without starting an agent and keeps its detail link across pagination",async()=>{
  const saved={id:"launch12",key:"SHIP-12",title:"Review on phone",status:"todo"};
  const calls=respond(({action})=>Response.json(action==="create"?
    {action,projectId,board:"launch",task:saved}:tasks));
  open("proj_a/tasks");
  fireEvent.click(await screen.findByRole("button",{name:"New task"}));
  select("Task title",saved.title);
  select("Description","Check the compact header.");
  select("Priority","high");
  expect(calls).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Save task"));
  const link=await screen.findByText(saved.title);
  expect(link.closest("a")?.getAttribute("href")).toBe("/plugins/tasks/tasks/task/SHIP-12");
  expect(calls.mock.calls.map(([,req])=>JSON.parse(String(req.body)))).toEqual([
    {action:"tasks",projectId},
    {action:"create",projectId,board:"launch",title:saved.title,description:"Check the compact header.",
      priority:"high",nonce:expect.stringMatching(/^[a-f0-9]{32}$/)},
    {action:"tasks",projectId},
  ]);
  expect(button("Review subthread for SHIP-12")).toBeTruthy();
  select("Task filter","all");
  expect(screen.queryByRole("button",{name:"Review subthread for SHIP-8"})).toBeNull();
});
it("retains an uncertain creation without offering a second submit",async()=>{
  const calls=respond(({action})=>action==="create"?new Response(null,{status:503}):Response.json(tasks));
  open("proj_a/tasks");
  fireEvent.click(await screen.findByRole("button",{name:"New task"}));
  select("Task title","Check before retry");
  fireEvent.click(button("Save task"));
  expect((await screen.findByRole("alert")).textContent).toContain("Check BB Tasks");
  expect((button("Save task") as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByLabelText("Task title") as HTMLInputElement).value).toBe("Check before retry");
  expect(calls).toHaveBeenCalledTimes(2);
});
it("opens the first task draft without creating a board until Save",async()=>{
  const calls=respond(()=>Response.json({...tasks,boards:[],board:null,rows:[]}));
  open("proj_a/tasks");
  fireEvent.click(await screen.findByRole("button",{name:"New task"}));
  expect(screen.getByLabelText("Task title")).toBeTruthy();
  fireEvent.click(button("Cancel"));
  await waitFor(()=>expect(document.activeElement).toBe(button("New task")));
  expect(calls).toHaveBeenCalledTimes(1);
});
it("shows the Projects destination and refuses invalid project routes",async()=>{
  const calls=respond();
  const loaded=await loadPluginApp(app);
  const panel=loaded.navPanels.find(p=>p.path==="project");
  expect(panel?.title).toBe("Projects");
  expect(panel?.experimental_hideFromNavigation).toBeFalsy();
  for (const bad of ["missing","proj_a/../connections","proj_a%2Ftasks","proj_missing","%","proj_a/unknown"]) {
    const v=open(bad);
    expect(screen.getByRole("alert")).toBeTruthy();
    v.unmount();
  }
  expect(calls).not.toHaveBeenCalled();
});
it("uses Overview for the orchestrator, live activity and open work without duplicating the chat browser",async()=>{
  const calls=respond(({action})=>Response.json(action==="status"?{projectId,entries:[],revision:0}:tasks));
  const view=open();
  expect(await screen.findByText("Confirm dates")).toBeTruthy();
  expect(calls.mock.calls.map(([,req])=>JSON.parse(String(req.body)))).toEqual([{action:"status",projectId},{action:"tasks",projectId}]);
  expect(screen.queryByLabelText("Find a project thread")).toBeNull();
  expect(screen.queryByText("Design review")).toBeNull();
  fireEvent.click(button(/Needs attention · 1/));
  expect(screen.getAllByText("Review")).toHaveLength(1);
  expect(button("New subthread").getAttribute("title")).toContain("Rollout");
  fireEvent.click(button("Open Project orchestrator (Rollout)"));
  fireEvent.click(button("Threads · 2"));
  fireEvent.click(button("All tasks"));
  expect(view.inspection.navigateCalls).toMatchObject([
    {method:"toThread",threadId:"thr_rollout"},
    {method:"toPluginPanel",path:"project",options:{subPath:"proj_a/chats"}},
    {method:"toPluginPanel",path:"project",options:{subPath:"proj_a/tasks"}},
  ]);
});
it("opens exact chats and decisions under collapsed parents even with identical titles in another project",async()=>{
  const calls=respond();
  const view=open("proj_a/chats");
  await waitFor(()=>expect(button("Collapse Rollout subthreads")).toBeTruthy());
  expect(calls).not.toHaveBeenCalled();
  fireEvent.click(button("Collapse Rollout subthreads"));
  expect(screen.queryByText("Review")).toBeNull();
  expect(screen.queryByText("Hidden")).toBeNull();
  expect(screen.queryByText("Previous")).toBeNull();
  expect(screen.queryByText("Design review")).toBeNull();
  for (const name of ["All · 3","Needs you · 1","Working · 1","Pinned · 1"])
    expect(screen.getByRole("option",{name})).toBeTruthy();
  fireEvent.click(button("Expand Rollout subthreads"));
  expect(screen.getAllByText("Review")).toHaveLength(1);
  fireEvent.click(button("Collapse Rollout subthreads"));
  select("Filter project threads","needs");
  fireEvent.click(button(/Review.*Rollout/));
  select("Filter project threads","working");
  expect(screen.queryByText("Review")).toBeNull();
  expect(screen.getByText("Copy")).toBeTruthy();
  select("Filter project threads","pinned");
  expect(screen.getByText("Rollout")).toBeTruthy();
  select("Filter project threads","all");
  fireEvent.change(screen.getByLabelText("Find a project thread"),{target:{value:"rev"}});
  expect(screen.getAllByText("Review")).toHaveLength(1);
  fireEvent.click(button("New thread"));
  expect(view.inspection.navigateCalls).toMatchObject([
    {method:"toThread",threadId:"thr_leaf"},
    {method:"toCompose",options:{focusPrompt:false}},
  ]);
});
it("paginates and filters linked boards and refuses foreign responses", async()=>{
  const calls=respond(({page})=>Response.json(page ? {...tasks,rows:[{...tasks.rows[0],key:"SHIP-5",id:"launch5",title:"Send build"}]} :
    {...tasks,next:{board:"launch",cursor:"next"}}));
  const view=open("proj_a/tasks");
  const link=await screen.findByText("Confirm dates");
  expect(link.closest("a")?.getAttribute("href")).toBe("/plugins/tasks/tasks/task/SHIP-3");
  select("Task filter","all");
  expect(screen.getByText("Design review")).toBeTruthy();
  fireEvent.click(button("Load more tasks"));
  expect(await screen.findByText("Send build")).toBeTruthy();
  expect(screen.getAllByText("Confirm dates")).toHaveLength(1);
  expect(JSON.parse(String(calls.mock.calls[1]![1].body)).page).toEqual({board:"launch",cursor:"next"});
  view.unmount();
  open("proj_b/tasks");
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Confirm dates")).toBeNull();
});
it("requires explicit review for a single MCP change and restores the control on cancel", async()=>{
  const calls=respond(({action})=>Response.json({projectId,rows:[action==="set"?{...row,on:false,override:"off"}:row]}));
  open("proj_a/connections");
  const name="Calendar project access";
  const control=await screen.findByLabelText(name);
  select(name,"off");
  const review=screen.getByRole("group",{name:"Review access change"});
  expect(document.activeElement).toBe(review);
  expect(within(review).getByText("Launch")).toBeTruthy();
  fireEvent.click(button("Cancel"));
  await waitFor(()=>expect(document.activeElement).toBe(control));
  expect(calls).toHaveBeenCalledOnce();
  select(name,"off");
  fireEvent.click(button("Apply to project"));
  expect(await screen.findByText("Calendar is off for Launch.")).toBeTruthy();
  expect(calls).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(calls.mock.calls[1]![1].body))).toEqual({
    action:"set",connection:row.id,expected:row.revision,override:"off",projectId,
  });
});
it("clears the stale inventory on a grant change without retrying a write",async()=>{
  const calls=respond(({action})=>action==="set" ? new Response(null,{status:409}) : Response.json({projectId,rows:[row]}));
  open("proj_a/connections");
  const name="Calendar project access";
  await screen.findByLabelText(name);
  select(name,"off");
  fireEvent.click(button("Apply to project"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Refresh/);
  expect(screen.queryByLabelText(name)).toBeNull();
  expect(calls).toHaveBeenCalledTimes(2);
});
it("uses chat inspection for Personal without suggesting a project or global change",async()=>{
  const calls=respond(()=>Response.json({projectId:"proj_personal",threadId:"thr_personal",
    available:true,partial:false,rows:[]}));
  open("proj_personal/connections");
  expect(calls).not.toHaveBeenCalled();
  select("Chat connections","thr_personal");
  expect(await screen.findByText("No Gateway connections available for this chat.")).toBeTruthy();
  expect(calls).toHaveBeenCalledOnce();
  expect(JSON.parse(String(calls.mock.calls[0]![1].body))).toEqual({
    action:"chat-mcp",projectId:"proj_personal",threadId:"thr_personal",
  });
});
it("scopes cached disk measurements to the selected project, including active and archived views",async()=>{
  const calls=vi.fn(async()=>Response.json({policy:null,sizes:threads.map(t=>({
    threadId:t.id,projectId:t.projectId,hostId:"host_1",bytes:1024,scannedAt:NOW,
  }))}));
  vi.stubGlobal("fetch",calls);
  open("proj_a/storage");
  expect(await screen.findByText("3 KiB measured")).toBeTruthy();
  expect(screen.queryByLabelText("Project")).toBeNull();
  select("Chat status","archived");
  expect(await screen.findByText("1 KiB measured")).toBeTruthy();
  expect(screen.getByText("Previous")).toBeTruthy();
  expect(screen.queryByText("Foreign")).toBeNull();
  expect(calls).toHaveBeenCalledWith(expect.stringContaining("archived=1&projectId=proj_a"),expect.anything());
});
it("loads the archive on demand and never crosses project or lifecycle boundaries",async()=>{
  respond();
  const fetchNextPage=vi.fn(async()=>{});
  const view=open(projectId+"/chats",{
    sidebarThreads:{status:"ready",threads,projects,sections:[],experimental_archived:{
      status:"ready",hasNextPage:true,isFetchNextPageError:false,isFetchingNextPage:false,fetchNextPage,
    }},
  });
  expect(await screen.findByRole("button",{name:"Open Project orchestrator (Rollout)"})).toBeTruthy();
  expect(screen.queryByText("Previous")).toBeNull();
  fireEvent.click(button("Show archived threads"));
  expect(screen.queryByRole("button",{name:/^Preview /})).toBeNull();
  expect(screen.queryByText("Rollout")).toBeNull();
  expect(screen.queryByText("Foreign")).toBeNull();
  fireEvent.click(button("Load older archived threads"));
  expect(fetchNextPage).toHaveBeenCalledOnce();
  fireEvent.click(button(/Previous/));
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_old"}]);
  fireEvent.click(button("Back to active threads"));
  expect(screen.queryByText("Previous")).toBeNull();
  expect(screen.getByText("Rollout")).toBeTruthy();
});
it("shows setup instructions instead of dead links on a fresh host",async()=>{
  const calls=respond(()=>new Response(null,{status:424}));
  const view=open();
  expect(await screen.findByText("Open Plugins")).toBeTruthy();
  expect(screen.queryByText("Open BB Tasks")).toBeNull();
  view.unmount();
  open("proj_a/connections");
  expect(await screen.findByText("Open experiments")).toBeTruthy();
  expect(screen.queryByText("Apply to project")).toBeNull();
  expect(calls.mock.calls.map(([,req])=>JSON.parse(String(req.body)).action)).toEqual(["status","tasks","connections"]);
});
it.each([["tasks","Chat checklist"],["connections","Chat connections"]])("distinguishes chats with identical names in %s",async(tab,label)=>{
  respond(({action})=>Response.json(action==="connections"?{projectId,rows:[]}:tasks));
  open(projectId+"/"+tab,{sidebarThreads:{status:"ready",projects,sections:[],threads:[
    thread("thr_top",{title:"Shipping"}),thread("thr_a",{title:"Review",parentThreadId:"thr_top"}),
    thread("thr_b",{title:"Review"}),thread("thr_other",{title:"Review",projectId:"proj_b"}),
  ]}});
  const opts=within(screen.getByLabelText(label!)).getAllByRole("option");
  expect(opts.map(o=>o.textContent)).toContain("Shipping");
  expect(opts.some(o=>o.textContent?.includes("thr_a"))).toBe(true);
  expect(opts.some(o=>o.textContent?.includes("thr_b"))).toBe(true);
  expect(opts.some(o=>o.textContent?.includes("thr_other"))).toBe(false);
});

it("opens a project’s reference library directly without scanning the checkout",async()=>{
  const calls=respond(()=>Response.json({projectId,files:[]}));
  open("proj_a/knowledge");
  await screen.findByRole("button",{name:"Drop a file or browse"});
  expect(screen.getByLabelText<HTMLSelectElement>("Jump to project view").value).toBe("knowledge");
  expect(calls.mock.calls.map(([,req])=>JSON.parse(String(req.body)))).toEqual([{action:"list",projectId}]);
});

it("returns from the expanded project to the exact source chat, excluding invisible or foreign IDs",async()=>{
  respond();
  const props={subPath:projectId,experimental_search:"?from=thr_second"};
  const view=renderSlot({component:ProjectHome},props,{
    sidebarThreads:{status:"ready",threads,projects,sections:[]},
    rpc:{project_leads_get:()=>({revision:0,picks:[],replacements:[]})},
  });
  await screen.findByRole("button",{name:"Open Project orchestrator (Rollout)"});
  fireEvent.click(button("Tasks"));
  fireEvent.click(button("Chat"));
  expect(view.inspection.navigateCalls).toMatchObject([
    {method:"toPluginPanel",options:{subPath:"proj_a/tasks",experimental_search:"from=thr_second"}},
    {method:"toThread",threadId:"thr_second"},
  ]);
  for(const id of ["thr_foreign","thr_other","thr_hidden","thr_old","thr_leaf"]){
    view.rerender(<ProjectHome {...props} experimental_search={"?from="+id}/>);
    expect(screen.queryByRole("button",{name:"Chat"})).toBeNull();
  }
});

it("keeps resources reachable without nesting another row of project tabs",async()=>{
  const view=open("proj_a/chats");
  await screen.findByText("Rollout");
  expect(within(screen.getByRole("navigation",{name:"Project views"})).getAllByRole("button")
    .map(b=>b.textContent)).toEqual(["Overview","Threads","Tasks","Context","Artifacts"]);
  const resources=within(screen.getByRole("group",{name:"Resources"}));
  expect(resources.getAllByRole("option").map(option=>option.textContent))
    .toEqual(["Knowledge","Memory","Skills","Files","MCPs","Storage"]);
  select("Jump to project view","files");
  expect(view.inspection.navigateCalls).toEqual([
    {method:"toPluginPanel",path:"project",options:{subPath:"proj_a/files"}},
  ]);
});

it("collapses individual branches, retaining nested choices without requesting replies",async()=>{
  const calls=respond();
  const nested=[...threads,thread("thr_grandchild",{title:"Devices",parentThreadId:"thr_leaf",hasPendingInteraction:true}),
    thread("thr_sibling",{title:"iOS",parentThreadId:"thr_rollout",status:"active"}),
    thread("thr_peer",{title:"Desktop",parentThreadId:"thr_second"})];
  open("proj_a/chats",{sidebarThreads:{status:"ready",threads:nested,projects,sections:[]}});
  await screen.findByText("Devices");
  expect(button("Collapse Rollout subthreads").textContent).toContain("3");
  fireEvent.click(button("Collapse Review subthreads"));
  expect(screen.queryByText("Devices")).toBeNull();
  expect(screen.getByText("iOS")).toBeTruthy();
  fireEvent.click(button("Collapse Rollout subthreads"));
  expect(screen.queryByText("iOS")).toBeNull();
  expect(screen.getByText("Desktop")).toBeTruthy();
  expect(button("Expand Rollout subthreads").getAttribute("aria-description")).toBe("2 to review · 1 working");
  fireEvent.click(screen.getByRole("button",{name:/Show subthreads of Rollout.*1 working/}));
  expect(screen.queryByText("Devices")).toBeNull();
  fireEvent.click(button("Expand Review subthreads"));
  expect(screen.getByText("Devices")).toBeTruthy();
  expect(calls).not.toHaveBeenCalled();
});

it("reads one scoped preview on request, keeps the chat closed, and restores focus on Escape",async()=>{
  const calls=respond(({chats})=>Response.json({projectId,rows:[{...(chats as object[])[0],text:"Ready for review",source:"recap"}]}));
  const view=open("proj_a/chats");
  const peek=await screen.findByRole("button",{name:"Preview Review"});
  expect(calls).not.toHaveBeenCalled();
  fireEvent.click(peek);
  const text=await screen.findByText("Ready for review");
  expect(screen.getByText("Saved recap")).toBeTruthy();
  expect(peek.getAttribute("aria-expanded")).toBe("true");
  expect(calls).toHaveBeenCalledOnce();
  expect(calls.mock.calls[0]![0]).toMatch(/\/project-progress$/);
  expect(JSON.parse(String(calls.mock.calls[0]![1].body))).toEqual({
    projectId,chats:[{id:"thr_leaf",at:attentionTime(threads[1]!)}],
  });
  expect(view.inspection.navigateCalls).toHaveLength(0);
  fireEvent.keyDown(text,{key:"Escape"});
  expect(screen.queryByText("Ready for review")).toBeNull();
  expect(document.activeElement).toBe(peek);
  expect(peek.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(peek);
  fireEvent.click(button("Open thread"));
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:"thr_leaf"}]);
});

it("cancels superseded previews and never shows a foreign reply, including after retry",async()=>{
  let resolve!:(data:Response)=>void;
  let signal:AbortSignal|undefined;
  const request=vi.fn(async(_url:string,init:RequestInit)=>{
    const {chats}=JSON.parse(String(init.body));
    if(chats[0].id==="thr_rollout"){
      signal=init.signal!;
      return new Promise<Response>(r=>{resolve=r;});
    }
    return Response.json({projectId:request.mock.calls.length===2?"proj_b":projectId,
      rows:[{...chats[0],source:"reply",text:"Review approvals"}]});
  });
  vi.stubGlobal("fetch",request);
  open("proj_a/chats");
  fireEvent.click(await screen.findByRole("button",{name:"Preview Rollout"}));
  fireEvent.click(button("Preview Review"));
  expect(signal?.aborted).toBe(true);
  resolve(Response.json({projectId,rows:[{id:"thr_rollout",at:attentionTime(threads[0]!),source:"reply",text:"Stale reply"}]}));
  const retry=await screen.findByRole("button",{name:"Try again"});
  expect(screen.queryByText("Review approvals")).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByText("Review approvals")).toBeTruthy();
  expect(screen.queryByText("Stale reply")).toBeNull();
  select("Filter project threads","needs");
  expect(screen.queryByText("Review approvals")).toBeNull();
});

it("retains a visible preview across branch changes without reopening hidden replies",async()=>{
  const calls=respond(({chats})=>Response.json({projectId,rows:[{...(chats as object[])[0],text:"Test refunds",source:"reply"}]}));
  const nested=[...threads,thread("thr_peer",{title:"Desktop",parentThreadId:"thr_second"})];
  open("proj_a/chats",{sidebarThreads:{status:"ready",threads:nested,projects,sections:[]}});
  fireEvent.click(await screen.findByRole("button",{name:"Preview Review"}));
  await screen.findByText("Test refunds");
  fireEvent.click(button("Collapse Copy subthreads"));
  expect(screen.getByText("Test refunds")).toBeTruthy();
  fireEvent.click(button("Collapse Rollout subthreads"));
  expect(screen.queryByText("Test refunds")).toBeNull();
  fireEvent.click(button("Expand Rollout subthreads"));
  expect(button("Preview Review").getAttribute("aria-expanded")).toBe("false");
  expect(calls).toHaveBeenCalledOnce();
});
