// @vitest-environment jsdom
import { cleanup,fireEvent,screen,waitFor } from "@testing-library/react";
import { afterEach,expect,it,vi } from "vitest";
import { loadPluginApp,renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { thread,project } from "./fixtures";
import { projectTab } from "../components/project-thread";

const lead=thread("thr_lead",{title:"Launch",isPinned:true});
const parent=thread("thr_other",{title:"Production"});
const child=thread("thr_test",{title:"Testing",parentThreadId:parent.id,hasPendingInteraction:true});
const foreign=thread("thr_foreign",{title:"Foreign",projectId:"proj_b"});
const inventory={threads:[lead,parent,child,foreign],status:"ready" as const,sections:[],projects:[project("proj_a","Studio"),project("proj_b","Other")]};
const preferences={revision:1,picks:[],replacements:[]};
const rpc={project_leads_get:()=>preferences};
const button=(name:RegExp|string)=>screen.getByRole("button",{name});
const page=(t=lead)=>({threadId:t.id,projectId:t.projectId,environment:null});

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
async function header(row=lead,accept=true,projects="Project channels",projectId=row.projectId){
  const host=await loadPluginApp(app);
  const slot=host.threadHeaderRows.find(el=>el.id==="project-context")!;
  return renderSlot(slot,{...page(row),projectId},{settings:{projects},rpc,sidebarThreads:inventory,experimental_panel:{openTab:()=>accept}});
}
it("opens the thread's own BB panel by default without navigating away or fetching project data",async()=>{
  const request=vi.fn();
  vi.stubGlobal("fetch",request);
  const view=await header();
  expect(await screen.findByText("Orchestrator")).toBeTruthy();
  expect(screen.getByText("1 needs you")).toBeTruthy();
  fireEvent.click(button("Open project tools"));
  expect(view.inspection.experimental_panelCalls).toMatchObject([{method:"openTab",options:{tab:{id:"project-tools",context:{kind:"thread"}}}}]);
  expect(view.inspection.navigateCalls).toEqual([]);
  expect(request).not.toHaveBeenCalled();
});
it("keeps independent parent threads and provides a route back to their own lead",async()=>{
  const view=await header(parent,false);
  fireEvent.click(await screen.findByRole("button",{name:"Go to Project orchestrator (Launch)"}));
  fireEvent.click(button("Open project tools"));
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:lead.id},{method:"toPluginPanel",path:"project",options:{subPath:"proj_a"}}]);
});
it("does not add a second bar to children or unrelated panes",async()=>{
  for(const view of [await header(child),await header(parent,true,"Project channels","proj_b")]) {
    expect(view.container.querySelector(".sp-pr-ribbon")).toBeNull();
    view.unmount();
  }
});
it("uses only the tab's actual thread, with an explicit lead change and the original conversation intact",async()=>{
  let saved:typeof preferences.picks | {threadId:string;projectId:string}[]=[];
  const set=vi.fn(({threadId,projectId})=>{saved=[{threadId,projectId}];return {ok:true};});
  const calls=vi.fn(async (_url:string,{body}:RequestInit)=>{
    const input=JSON.parse(String(body));
    if(input.projectId!=="proj_a") throw Error("Foreign project");
    return Response.json({projectId:"proj_a",boards:[],rows:[],next:null,board:null});
  });
  vi.stubGlobal("fetch",calls);
  const view=renderSlot(projectTab,{threadId:lead.id,environment:null,params:{projectId:"proj_b"}},{
    tabVisible:true,sidebarThreads:inventory,rpc:{project_leads_get:()=>({...preferences,picks:saved}),project_lead_set:set},
  });
  expect(await screen.findByRole("button",{name:"Return to Project orchestrator (Launch)"})).toBeTruthy();
  expect(screen.queryByText("Foreign")).toBeNull();
  expect(screen.queryByText("Other")).toBeNull();
  expect(screen.getByText("Studio")).toBeTruthy();
  const select=screen.getByLabelText("Choose project orchestrator") as HTMLSelectElement;
  expect([...select.options].map(e=>e.value)).toEqual(["",lead.id,parent.id]);
  fireEvent.change(select,{target:{value:parent.id}});
  await waitFor(()=>expect(set.mock.calls[0]?.[0]).toEqual({threadId:parent.id,projectId:"proj_a",revision:1}));
  expect(await screen.findByRole("button",{name:"Open Project orchestrator (Production)"})).toBeTruthy();
  expect(view.inspection.navigateCalls).toEqual([]);
  expect(view.inspection.experimental_panelCalls).toEqual([]);
  fireEvent.click(button("Open Project orchestrator (Production)"));
  expect(view.inspection.experimental_panelCalls).toEqual([{method:"close"}]);
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:parent.id}]);
});
it("does no background work for a hidden or obsolete tab",async()=>{
  const fetch=vi.fn(),get=vi.fn();
  vi.stubGlobal("fetch",fetch);
  for(const id of [lead.id,"thr_not_available"]) {
    renderSlot(projectTab,{threadId:id,environment:null,params:null},{
      tabVisible:id!==lead.id,sidebarThreads:inventory,rpc:{project_leads_get:get},
    });
  }
  expect(screen.queryByText("Studio")).toBeNull();
  expect(get).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps replaced sessions and their own children under the new lead without treating an ordinary mention as a replacement",async()=>{
  const environment={id:"env_test",name:"Local",branchName:null,path:null,isWorktree:false,providerId:null,workspaceDisplayKind:null};
  const old={...parent,createdAt:1,environment};
  const latest={...lead,providerId:"codex",createdAt:4,environment};
  const olderChild={...child,environment};
  const groupedOnly=thread("thr_grouped",{title:"Ideas",providerId:"opencode",createdAt:5,environment});
  const data={
    ...preferences,picks:[{projectId:old.projectId,threadId:old.id}],
    replacements:[{from:old.id,to:latest.id,separate:false,replaced:true}],
  };
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({projectId:"proj_a",boards:[],rows:[],next:null,board:null})));
  renderSlot(projectTab,{threadId:latest.id,environment:null,params:null},{
    tabVisible:true,sidebarThreads:{...inventory,threads:[old,latest,olderChild,groupedOnly]},rpc:{project_leads_get:()=>data},
  });
  expect(await screen.findByRole("button",{name:"Return to Project orchestrator (Launch)"})).toBeTruthy();
  fireEvent.click(button("Threads"));
  expect(screen.getByRole("button",{name:"Return to Project orchestrator (Launch)"})).toBeTruthy();
  fireEvent.click(button("Preview Launch"));
  const picker=screen.getByLabelText("Choose project orchestrator") as HTMLSelectElement;
  expect([...picker.options].map(e=>e.value)).toEqual(["",latest.id,groupedOnly.id]);
  const collapse=button("Collapse Launch subthreads");
  fireEvent.click(collapse);
  const reveal=button("Expand Launch subthreads");
  expect(reveal.textContent).toContain("2");
  fireEvent.click(reveal);
  expect(screen.getByText(/Earlier session/).closest("li")?.hasAttribute("data-nested")).toBe(true);
  expect(screen.getByText("Testing").closest("li")?.style.getPropertyValue("--depth")).toBe("2");
  expect(screen.getByText("Ideas").closest("li")?.hasAttribute("data-nested")).toBe(false);
});

it.each(["Off","Folders","List headers"])("also offers project tools for other parents in %s",async projects=>{
  const view=await header(parent,true,projects);
  fireEvent.click(await screen.findByRole("button",{name:"Open project tools"}));
  expect(view.inspection.experimental_panelCalls).toHaveLength(1);
});

it("offers the touch project picker on an unfolded device with a route to the orchestrator",async()=>{
  vi.stubGlobal("matchMedia",(query:string)=>({
    matches:query.includes("pointer: coarse") && query.includes("1100px"),
    addEventListener:vi.fn(),removeEventListener:vi.fn(),
  }));
  const view=await header(parent);
  const picker=await screen.findByLabelText<HTMLSelectElement>("Jump to project view");
  await waitFor(()=>expect([...picker.options].some(o=>o.text==="Project orchestrator (Launch)")).toBe(true));
  expect(screen.getByRole("button",{name:"Go to Project orchestrator (Launch)"})).toBeTruthy();
  vi.stubGlobal("fetch",vi.fn(async (_url:string,{body}:RequestInit)=>
    Response.json(JSON.parse(String(body)).action==="status"
      ? {projectId:"proj_a",entries:[],revision:0}
      : {projectId:"proj_a",boards:[],rows:[],next:null,board:null})));
  picker.focus();
  fireEvent.change(picker,{target:{value:"chats"}});
  const project=await screen.findByRole("dialog",{name:"Studio project"});
  expect(project.classList.contains("sp-project-screen")).toBe(true);
  expect(project.querySelector('.sp-project[data-section="chats"]')).toBeTruthy();
  fireEvent.click(button("Overview"));
  fireEvent.click(await screen.findByRole("button",{name:"Set status"}));
  fireEvent.change(screen.getByLabelText("Status update"),{target:{value:"Keep this draft"}});
  fireEvent.click(button("Chat"));
  await waitFor(()=>expect(document.activeElement).toBe(picker));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.change(picker,{target:{value:"overview"}});
  expect((await screen.findByLabelText<HTMLTextAreaElement>("Status update")).value).toBe("Keep this draft");
  fireEvent.keyDown(document,{key:"Escape"});
  await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
  expect(view.inspection.experimental_panelCalls).toEqual([]);
  expect(view.inspection.navigateCalls).toEqual([]);
  fireEvent.change(picker,{target:{value:"orchestrator"}});
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:lead.id}]);
});
