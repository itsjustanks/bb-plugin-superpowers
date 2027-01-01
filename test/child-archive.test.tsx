// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { CompactViewportOverrideProvider } from "../components/ui/hooks/use-compact-viewport";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { archiveReviewed, directChildren, reviewChild, sidebarReason, type Child } from "../lib/child-archive";
import { thread, project } from "./fixtures";
import app from "../app";

afterEach(cleanup);
const parent = thread("primary");
const child = thread("child", {parentThreadId:parent.id});
const stamp = child.updatedAt;
const selected = { id:child.id, stamp };
const ready = { ...child, failedTurn:null,queuedMessageCount:0, archivedAt:null,deletedAt:null,pinnedAt:null,visibility:"visible",
  environmentId:"workspace",workEnvironmentIds:[],runtime:{displayStatus:"idle",failure:null},
  activity:{activeWorkflowCount:0,activeBackgroundAgentCount:0,activeBackgroundCommandCount:0,activePlanModeCount:0} };
function harness() {
  const row = {...ready};
  const archive = vi.fn(async ({threadId}:{threadId:string}) => ({ok:true,archivedThreadIds:[threadId]}));
  const read = vi.fn(async ({threadId}:{threadId:string}): Promise<Record<string,unknown>> =>
    threadId === parent.id ? {mainChatId:"main"} : {});
  const tasks:unknown[] = [],terminals:unknown[] = [],schedules:unknown[] = [], cascade:string[] = [];
  const pending:{status:string}[]=[];
  const client = {
    threads:{
      getPluginMetadata:read,
      get:vi.fn(async ({threadId}:{threadId:string})=>threadId===parent.id ? {...row,id:parent.id,parentThreadId:null} : row),
      experimental_backgroundTasks:{list:async()=>({backgroundTasks:tasks})},
      experimental_headState:async()=>({pendingTodos:pending.length?{items:pending}:null}),
      experimental_listCascade:vi.fn(async()=>({threads:[{threadId:row.id,cascadeThreadIds:cascade}]})),
      list:vi.fn(async()=>[row]), archive,
    },
    terminals:{list:async()=>({sessions:terminals})},
    plugins:{callRpc:vi.fn(async ({method}: {method: string}): Promise<unknown> => method === "switch_protected" ? false : schedules)},
  };
  return {client,sdk:client as never,row,archive,read,tasks,terminals,schedules,cascade,pending};
}
describe("Owner-reviewed child archiving",()=>{
  it("never archives a provider switch, including a switch arriving during review",async()=>{
    const h=harness();
    const requests: string[] = [];
    h.client.plugins.callRpc.mockImplementation(async ({method})=>{
      if(method!=="switch_protected") return [];
      requests.push(method);
      return requests.length > 1;
    });
    const ready=await reviewChild(h.sdk,parent,child);
    expect(ready.reason).toBeUndefined();
    const outcome=await archiveReviewed(h.sdk,parent,[ready],()=>[child]);
    expect(outcome.kept.get(child.id)).toBe("Provider session");
    expect(h.archive).not.toHaveBeenCalled();
  });
  it("scopes rows to direct visible children",()=>{
    expect(directChildren(parent,[parent,child,thread("hidden",{parentThreadId:parent.id,isHidden:true}),
      thread("old",{parentThreadId:parent.id,isArchived:true}),thread("grandchild",{parentThreadId:child.id})])).toEqual([child]);
  });
  it.each([
    {isPinned:true},{lifecycleOwnerThreadId:"linked"},{queuedWork:"waiting"},{queuedWork:"failed"},
    {status:"active"},{runtimeStatus:"starting"},{status:"error"},{hasPendingInteraction:true},
    {indicator:"draft"},{indicator:"working-draft"},{indicator:"unread-error"},{projectId:"other"},
    {isHidden:true},{isArchived:true},{id:parent.id},{parentThreadId:"elsewhere"},{experimental_workEnvironmentIds:["w"]},
    ...["workflows","planMode","backgroundAgents","backgroundCommands"].map(k=>({activity:{...child.activity,[k]:1}})),
  ])("guards live state %j before making any calls",async override=>{
    const {sdk,read}=harness();
    const t={...child,...override} as Child;
    expect(sidebarReason(parent,t)).toBeTruthy();
    expect((await reviewChild(sdk,parent,t)).reason).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
  });
  it.each([
    {pinnedAt:42},{deletedAt:35},{archivedAt:20},{status:"active"},{visibility:"hidden"},
    {projectId:"other"},{parentThreadId:null},{updatedAt:stamp+1},{failedTurn:{id:"oops"}},
    {environmentId:"isolated"},{workEnvironmentIds:["w"]},{queuedMessageCount:1},{queuedWork:"failed"},
    {hasPendingInteraction:true},{runtime:{displayStatus:"active"}},{sourceThreadId:"fork"},
    {activity:{...ready.activity,activeBackgroundCommandCount:1}},{originPluginId:"schedule"},
  ])("blocks fresh changes %j", async override=>{
    const {sdk,row,archive,client}=harness();
    Object.assign(row,override);
    client.threads.get.mockImplementation(async({threadId})=>threadId===parent.id?{...ready,id:parent.id,parentThreadId:null} as never:row);
    const result=await archiveReviewed(sdk,parent,[selected],()=>[child]);
    expect(result.kept.has(child.id)).toBe(true);
    expect(archive).not.toHaveBeenCalled();
  });
  it.each(["tasks","terminals","schedules","cascade","pending"] as const)("checks %s including hidden or scheduled work",async key=>{
    const test=harness();
    if(key==="pending") test.pending.push({status:"in_progress"});
    else test[key].push("other");
    expect((await reviewChild(test.sdk,parent,child)).reason).toBeTruthy();
    expect(test.archive).not.toHaveBeenCalled();
  });
  it("names a missing or unavailable Automations check and keeps the child open",async()=>{
    const h=harness();
    for (const method of [
      async()=>{throw new Error("personal details");},
      ()=>{throw new Error("not installed");},
      async()=>undefined,
    ]) {
      h.client.plugins.callRpc.mockImplementationOnce(method);
      const outcome=await archiveReviewed(h.sdk,parent,[selected],()=>[child]);
      expect(outcome.kept.get(child.id)).toBe("Can’t check Automations");
    }
    expect(h.archive).not.toHaveBeenCalled();
  });
  it("rechecks workspace protection and the owner before acting",async()=>{
    const h=harness();
    h.read.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValueOnce({protectedConversation:true});
    const result=await archiveReviewed(h.sdk,parent,[selected],()=>[child]);
    expect(result.kept.get(child.id)).toBe("Workspace conversation");
    h.client.threads.get.mockResolvedValueOnce({...ready,id:parent.id,archivedAt:null} as never)
      .mockResolvedValueOnce(ready).mockResolvedValueOnce({...ready,id:parent.id,archivedAt:51} as never);
    expect((await reviewChild(h.sdk,parent,child)).reason).toBe("Changed since review");
    expect(h.archive).not.toHaveBeenCalled();
  });
  it("does not archive the selected main chat or an imported workspace",async()=>{
    const h=harness();
    h.read.mockResolvedValueOnce({mainChatId:child.id});
    expect((await reviewChild(h.sdk,parent,child)).reason).toBe("Main chat");
    h.read.mockResolvedValueOnce({}).mockResolvedValueOnce({protectedConversation:true});
    expect((await reviewChild(h.sdk,parent,child)).reason).toBe("Workspace conversation");
    h.read.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValueOnce({mainChatId:child.id});
    expect((await reviewChild(h.sdk,parent,child)).reason).toBe("Main chat");
  });
  it("explains why a stable nested project cannot be archived with its parent",async()=>{
    const h=harness();
    const nested={...child,projectId:"sibling"};
    expect((await reviewChild(h.sdk,parent,nested)).reason).toBe("Different project");
    expect(h.read).not.toHaveBeenCalled();
  });
  it("distinguishes pending imports from work in progress without loading history",async()=>{
    const h=harness();
    const pending=thread("child",{parentThreadId:parent.id,status:"pending",runtimeStatus:"pending"});
    expect((await reviewChild(h.sdk,parent,pending)).reason).toBe("No completed turn");
    h.read.mockResolvedValueOnce({mainChatId:pending.id});
    expect((await reviewChild(h.sdk,parent,pending)).reason).toBe("Main chat");
    h.read.mockResolvedValueOnce({}).mockResolvedValueOnce({protectedConversation:true});
    expect((await reviewChild(h.sdk,parent,pending)).reason).toBe("Workspace conversation");
    expect(h.client.threads.get).not.toHaveBeenCalled();
    expect(h.archive).not.toHaveBeenCalled();
  });
  it("fails closed after a read failure or an empty cascade response",async()=>{
    const {sdk,client,archive}=harness();
    client.threads.list.mockRejectedValueOnce(new Error("offline"));
    await archiveReviewed(sdk,parent,[selected],()=>[child]);
    client.threads.experimental_listCascade.mockResolvedValueOnce({threads:[]});
    await archiveReviewed(sdk,parent,[selected],()=>[child]);
    expect(archive).not.toHaveBeenCalled();
  });
  it("does not act after navigation or a local change during validation",async()=>{
    const {sdk,archive}=harness();
    for(const second of [null,[],[{...child,indicator:"draft" as const}],[{...child,updatedAt:stamp+2}]]){
      let n=0;
      await archiveReviewed(sdk,parent,[selected],()=>++n===1?[child]:second);
    }
    expect(archive).not.toHaveBeenCalled();
  });
  it("never includes the parent or repeats a selected child",async()=>{
    const {sdk,archive}=harness();
    const result=await archiveReviewed(sdk,parent,[{id:parent.id,stamp},selected,selected],()=>[parent,child]);
    expect(result.done).toEqual([child.id]);
    expect(archive.mock.calls).toEqual([[{threadId:child.id}]]);
  });
  it("stops once on an uncertain result",async()=>{
    const {sdk,archive}=harness();
    archive.mockResolvedValueOnce({ok:true,archivedThreadIds:[child.id,"another"]});
    const result=await archiveReviewed(sdk,parent,[selected,{...selected,id:"next"}],()=>[child]);
    expect(result.uncertain).toBe(true);
    expect(archive.mock.calls.length).toBe(1);
  });
});
async function renderBar(rows=[child], enabled=true, compact=false){
  const loaded=await loadPluginApp(app);
  const h=harness();
  const slot=loaded.threadHeaderRows[0]!;
  const Bar=slot.component;
  const testSlot=compact ? {...slot, component:(props:React.ComponentProps<typeof Bar>)=>
    <CompactViewportOverrideProvider isCompactViewport><Bar {...props}/></CompactViewportOverrideProvider>} : slot;
  const view=renderSlot(testSlot,{threadId:parent.id,projectId:parent.projectId,environment:null},{
    settings:{childArchiveBar:enabled},
    sidebarThreads:{status:"ready",threads:[parent,...rows],projects:[project("proj_a","Demo")],sections:[]},
    sdk:h.sdk,
  });
  return {...h,view};
}
describe("Chat header",()=>{
  it("stays absent in an ordinary chat or when disabled",async()=>{
    (await renderBar([])).view.unmount();
    const {view}=await renderBar([child],false);
    expect(view.container.textContent).toBe("");
  });
  it("labels a pending main tab in the checklist and keeps it disabled",async()=>{
    const {archive}=await renderBar([thread("main",{parentThreadId:parent.id,status:"pending",runtimeStatus:"pending"})]);
    fireEvent.click(screen.getByRole("button",{name:"Archive child threads"}));
    const check=await screen.findByRole("checkbox",{name:"main · Main chat"});
    expect((check as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText("Still working")).toBeNull();
    expect(archive).not.toHaveBeenCalled();
  });
  it("requires an explicit selection and approval, even for one eligible child",async()=>{
    const {archive}=await renderBar([child,thread("busy",{parentThreadId:parent.id, status:"active"})]);
    fireEvent.click(screen.getByRole("button",{name:"Archive child threads"}));
    await screen.findByText(/Idle · confirm/);
    const check=screen.getByRole("checkbox",{name:/child · Idle/}) as HTMLInputElement;
    expect(check.checked).toBe(false);
    expect((screen.getByRole("checkbox",{name:/busy/}) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(check);
    const confirm=screen.getByRole("button",{name:"Archive 1"}) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox",{name:/saved the results/}));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(()=>expect(archive.mock.calls).toEqual([[{threadId:"child"}]]));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
  });
  it.each([false,true])("restores focus after Cancel without a write, compact=%s",async compact=>{
    const {archive}=await renderBar([child],true,compact);
    fireEvent.click(screen.getByRole("button",{name:"Archive child threads"}));
    await screen.findByText(/Idle · confirm/);
    fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
    expect(archive).not.toHaveBeenCalled();
    await waitFor(()=>expect(document.activeElement).toBe(screen.getByRole("button",{name:"Archive child threads"})));
  });
});

describe("Opening children", () => {
  it.each([false, true])("shows the same three children as the count, without an archive preflight (compact %s)", async compact => {
    const { view, client, archive } = await renderBar([
      child, thread("worker",{parentThreadId:parent.id, status:"active", providerId:"codex"}),
      thread("main",{parentThreadId:parent.id}), thread("hidden",{parentThreadId:parent.id,isHidden:true}),
      thread("archive",{parentThreadId:parent.id,isArchived:true}), thread("deeper",{parentThreadId:child.id}),
    ],true,compact);
    fireEvent.click(screen.getByRole("button",{name:/3 children/}));
    await screen.findByText("Main");
    const links=screen.getAllByRole("link");
    expect(links.map(a=>a.getAttribute("href"))).toEqual(["main","worker","child"].map(id=>thread(id).href));
    expect(screen.getByText("Working")).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(client.threads.get).not.toHaveBeenCalled();
    fireEvent.click(links[1]!);
    expect(view.inspection.navigateCalls).toEqual([{method:"toThread",threadId:"worker",options:{split:false}}]);
    expect(archive).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("filters a long list by title, provider and activity without running a safety check",async()=>{
    const {view,client,archive}=await renderBar([child,thread("main",{parentThreadId:parent.id}),
      thread("w",{title:"Smoke checks",status:"active",parentThreadId:parent.id,providerId:"codex"}),
      thread("aside",{title:"Prepared brief",parentThreadId:parent.id}),
      thread("other",{title:"First draft",parentThreadId:parent.id}),
      thread("last",{title:"Readme work",parentThreadId:parent.id}),
    ]);
    fireEvent.click(screen.getByRole("button",{name:/6 children/}));
    const input=await screen.findByRole("searchbox",{name:"Find a child thread"});
    await screen.findByText("Main");
    const search=(value:string)=>fireEvent.change(input,{target:{value}});
    search("working codex");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link").textContent).toContain("Smoke checks");
    search("zznothing");
    expect(screen.getByText("No matching threads.")).toBeTruthy();
    fireEvent.keyDown(input,{key:"Escape"});
    expect(screen.getAllByRole("link")).toHaveLength(6);
    search("brief prepared");
    fireEvent.keyDown(input,{key:"Enter",isComposing:true});
    expect(view.inspection.navigateCalls).toHaveLength(0);
    fireEvent.keyDown(input,{key:"Enter",metaKey:true});
    expect(view.inspection.navigateCalls).toEqual([{method:"toThread",threadId:"aside",options:{split:true}}]);
    expect(client.threads.get).not.toHaveBeenCalled();
    expect(archive).not.toHaveBeenCalled();
  });

  it("keeps a direct way back to the orchestrator alongside a different immediate parent",async()=>{
    const loaded=await loadPluginApp(app);
    const h=harness();
    const lead=thread("thr_lead",{title:"Roadmap"});
    const view=renderSlot(loaded.threadHeaderRows[0]!,{threadId:child.id,projectId:child.projectId,environment:null},{
      sidebarThreads:{status:"ready",threads:[parent,child,lead],projects:[project("proj_a","Demo")],sections:[]},
      rpc:{project_leads_get:()=>({revision:0,picks:[{projectId:"proj_a",threadId:lead.id}],replacements:[]})},sdk:h.sdk,
    });
    fireEvent.click(await screen.findByRole("button",{name:"Go to Project orchestrator (Roadmap)"}));
    fireEvent.click(screen.getByRole("button",{name:"Back to parent · primary"}));
    expect(view.inspection.navigateCalls).toMatchObject([{threadId:lead.id},{threadId:parent.id}]);
    expect(h.archive).not.toHaveBeenCalled();
  });

  it("returns to the parent or switches siblings directly",async()=>{
    const loaded=await loadPluginApp(app);
    const h=harness();
    const view=renderSlot(loaded.threadHeaderRows[0]!,{threadId:child.id,projectId:child.projectId,environment:null},{
      sidebarThreads:{status:"ready",threads:[parent,child,thread("other",{parentThreadId:parent.id})],projects:[project("proj_a","Demo")],sections:[]},sdk:h.sdk,
    });
    fireEvent.click(screen.getByRole("button",{name:"Back to parent · primary"}));
    expect(view.inspection.navigateCalls[0]).toMatchObject({threadId:parent.id});
    fireEvent.click(screen.getByRole("button",{name:/2 threads/}));
    await screen.findByRole("link",{name:/other/});
    expect(screen.getByRole("link",{name:/child/}).getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("link",{name:/other/}),{ctrlKey:true});
    expect(view.inspection.navigateCalls[1]).toMatchObject({threadId:"other",options:{split:true}});
    expect(h.archive).not.toHaveBeenCalled();
  });
});

describe("Archive on an expanded subthread",()=>{
  afterEach(()=>localStorage.removeItem("superpowers/expanded-chats"));
  it.each(["button","swipe"])("limits %s actions to reviewable leaves and archives only the confirmed child",async(entry)=>{
    globalThis.IntersectionObserver ??= class {
      observe() {} disconnect() {} unobserve() {}
    } as unknown as typeof IntersectionObserver;
    const loaded=await loadPluginApp(app), h=harness();
    const other=(id:string,attrs:Partial<Child>={})=>thread(id,{parentThreadId:parent.id,...attrs});
    const metadata=vi.fn(async()=>({threads:[
      {threadId:parent.id,metadata:{mainChatId:"main"}},
      {threadId:"imported",metadata:{protectedConversation:true}},
    ]}));
    Object.assign(h.client.threads,{experimental_listPluginMetadata:metadata});
    const onNavigate=vi.fn();
    const view=renderSlot(loaded.threadLists[0]!, {
      activeThreadId:parent.id,activeProjectId:parent.projectId,isCompactViewport:true,
      onNavigate,experimental_scrollElement:document.createElement("div"),
    },{
      settings:{language:"English",foldChildren:true,mainChats:true,expandChildren:true,compactSearch:true},
      sidebarThreads:{status:"ready",threads:[parent,child,other("main"),other("imported"),
        other("busy",{status:"active"}),other("queued",{queuedWork:"waiting"}),
        other("branch"),other("grandchild",{parentThreadId:"branch",hasPendingInteraction:true})],
        projects:[project(parent.projectId,"Workspace")],sections:[]},
      sdk:h.sdk,
    });
    const expand=screen.getByRole("button",{name:/Show .*sub-agents/});
    expect(expand.closest("a")).toBeNull();
    fireEvent.click(expand);
    const action=await screen.findByRole("button",{name:"Archive child · child"});
    expect(screen.getAllByRole("button",{name:/Archive child · /})).toHaveLength(1);
    expect(metadata).toHaveBeenCalledTimes(1);
    expect(h.read).not.toHaveBeenCalled();
    if (entry==="swipe") {
      const anchor=view.container.querySelector('[data-chat-id="child"]')!;
      const finger={identifier:1,clientX:192,clientY:100};
      fireEvent.touchStart(anchor,{touches:[finger]});
      fireEvent.touchMove(anchor,{touches:[{...finger,clientX:90}]});
      fireEvent.touchEnd(anchor,{touches:[]});
      expect(h.archive).not.toHaveBeenCalled();
      expect(h.read).not.toHaveBeenCalled();
      fireEvent.click(screen.getByLabelText("Review archive · child"));
    } else fireEvent.click(action);
    const pick=await screen.findByRole("checkbox",{name:/child · Idle/});
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    fireEvent.click(pick);
    const submit=screen.getByRole("button",{name:"Archive 1"});
    fireEvent.click(submit);
    expect(h.archive).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox",{name:/merged any changes/}));
    fireEvent.click(submit);
    await waitFor(()=>expect(h.archive.mock.calls).toEqual([[{threadId:child.id}]]));
    expect(view.inspection.navigateCalls).toEqual([]);
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
