// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { artefactsMenu, artefactsTab, AllArtefacts, ProjectLibrary } from "../components/artefacts";
import { catalogue, pageRequest, pageUrl, pagePath, readShelf, SHELF_BATCH } from "../lib/artefacts";
import { useArtefacts } from "../hooks/use-artefacts";
import { makeHandoff } from "../lib/artifact-handoff";
import { storageReview } from "../lib/artifact-review";
import { outputKey } from "../lib/output-pins";
import { project, thread, NOW } from "./fixtures";

afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
const id="thr_alpha";
const environment={id:"env_a",name:"Checkout",path:null,branchName:null,isWorktree:null,providerId:null,workspaceDisplayKind:null};
const demo=thread(id,{title:"Product launch",environment});
const other=thread("thr_beta",{title:"Budget",projectId:"proj_b",environment});
const projects=[project("proj_a","Demo"),project("proj_b","Finance")];
const pin={kind:"message",role:"assistant",seq:42} as const;
const path="artefacts/weekly-overview.html";
const file={kind:"thread-storage",path:"results/handbook.pdf"} as const;
const meta={
  [outputKey(pin)!]:{at:NOW,label:"Launch memo"},
  [outputKey(file)!]:{at:NOW-100,label:"Handbook"},
};
const entry=(path:string)=>({name:path.split("/").at(-1),kind:"file",path});
const data=(...paths:string[])=>({paths:paths.map(entry),truncated:false});
const plugin={id:"thread-pages",status:"running",enabled:true};
const control=()=>new AbortController().signal;
it("resolves only Thread Pages documents on BB’s own origin",()=>{
  expect(pageUrl(id,"index.html")).toBe("/api/v1/plugins/thread-pages/http/page?session=thr_alpha");
  expect(pageUrl(id,"pages/Q1 Résumé.htm")).toContain("&path=pages%2FQ1+R%C3%A9sum%C3%A9.htm");
  expect(pageUrl(id,"artifacts/launch.html")).toContain("&path=artifacts%2Flaunch.html");
  expect(pageUrl(id,path)).toContain("&path=artefacts%2Fweekly-overview.html");
  expect(pageUrl("thr_wrong?path=other",path)).toBeNull();
  expect(pageUrl("other",path)).toBeNull();
  for(const bad of ["slides.html","./index.html","/index.html","..","uploads/brief.html","tests/index.html",
    "pages/.private.html","_part.html","artefacts/_partial.html","artefacts/../demo.html","pages/a\\b.html",
    "pages/abc?embed.html","pages/a#x.html","pages/%2F.html","pages/page.html\n","pages/review.html.js",
    "https://example.org/pages/x.html","data:text/html,index.html","artifacts/x.html/other.html",
    "pages/"+"a".repeat(240)+".html"]){
    expect(pagePath(bad),bad).toBe(false);
  }
});
it("keeps named pins, merges a pinned page and ignores duplicate metadata",()=>{
  const rows=catalogue([path,"index.html",path,"temp.html"],[
    {key:"one",at:NOW,label:"Owner’s dashboard",target:{kind:"thread-storage",path}},
    {key:"two",at:NOW,label:"Launch notes",target:pin},
  ]);
  expect(rows.map(i=>i.title)).toEqual(["Owner’s dashboard","Launch notes","Thread page"]);
});
it("reads names and pins only and retains pins on offline storage",async()=>{
  const read=vi.fn(),getPluginMetadata=vi.fn(async()=>meta);
  const storagePaths=vi.fn(async()=>{throw Error("offline")});
  const host={getPluginMetadata,storagePaths,read};
  const result=await readShelf(host as never,id,control());
  expect(result.partial).toBe(true);
  expect(result.items.map(i=>i.title)).toEqual(["Launch memo","Handbook"]);
  expect(read).not.toHaveBeenCalled();
  expect(storagePaths).toHaveBeenCalledWith(expect.objectContaining({threadId:id,query:".htm",includeDirectories:false}));
});
it("stops between metadata calls on a closed pane",async()=>{
  const controller=new AbortController();
  const storagePaths=vi.fn();
  await readShelf({getPluginMetadata:async()=>{controller.abort();return meta;},storagePaths} as never,id,controller.signal);
  expect(storagePaths).not.toHaveBeenCalled();
});
it("registers a native tab, main menu page and plus action that does not send",async()=>{
  const loaded=await loadPluginApp(app);
  // Preserve BB's saved navigation choices while updating the labels.
  expect(loaded.navPanels.find(p=>p.path==="artefacts")?.title).toBe("Artifacts");
  expect(loaded.tabs.some(t=>t.id==="artefacts"&&t.title==="Artifacts"&&t.availability==="action")).toBe(true);
  expect(artefactsMenu.label).toBe("Artifacts");
  expect(loaded.composerCustomizations[0]?.plusMenu?.map(x=>x.id)).toContain("artefacts");
  const panel={openTab:vi.fn(()=>true)};
  const composer={scope:{kind:"thread",threadId:id},submit:vi.fn()};
  await artefactsMenu.run({composer,panel} as never);
  expect(panel.openTab).toHaveBeenCalledWith({tab:artefactsTab});
  await artefactsMenu.run({composer:{scope:{kind:"new-thread"}},panel} as never);
  expect(panel.openTab).toHaveBeenCalledOnce();
  expect(composer.submit).not.toHaveBeenCalled();
});
function show({timeline=vi.fn(),updatePluginMetadata=vi.fn(),global=false,scope="",rows=[demo,other],off=false,foreign=false,tabVisible=true,bulk=undefined as undefined|((args:{threadIds:string[]})=>Promise<unknown>),
  files=async (args:{threadId:string})=>args.threadId===id?data(path,"index.html","proof/index.html"):data("artifacts/costs.html"),
  metadata=async (args:{threadId:string})=>args.threadId===id?meta:{}}={}) {
  const storagePaths=vi.fn(files),getPluginMetadata=vi.fn(metadata),openFilePreview=vi.fn(()=>true);
  const sdk={threads:{timeline,updatePluginMetadata,storagePaths,getPluginMetadata,experimental_listPluginMetadata:bulk},plugins:{list:async()=>({plugins:off?[]:[plugin]})}};
  const options={
    tabVisible,composer:{text:"Keep me",scope:{kind:"thread" as const,threadId:foreign?other.id:id,projectId:"proj_a",environmentId:environment.id}},
    sdk:sdk as never,openFilePreview,
    sidebarThreads:{status:"ready" as const,threads:rows,projects,sections:[]},
  };
  const v=scope?renderSlot({component:ProjectLibrary},{projectId:scope,section:"artifacts"},options):
    global?renderSlot({component:AllArtefacts},{},options):
    renderSlot({component:artefactsTab.component},{threadId:id,environment:null},options);
  return {...v,storagePaths,getPluginMetadata,openFilePreview};
}
const page = ()=>screen.findByRole("button",{name:/Weekly overview/});
it("keeps project artifacts scoped across searches and archive reads",async()=>{
  const old=thread("thr_old",{isArchived:true,archivedAt:NOW,title:"Archived",environment});
  const outside=thread("thr_other",{isArchived:true,archivedAt:NOW,title:"Archived",projectId:"proj_b",environment});
  const bulk=vi.fn(async({threadIds}:{threadIds:string[]})=>({threads:threadIds.map(threadId=>({threadId,metadata:{}}))}));
  const v=show({scope:"proj_a",bulk,rows:[demo,other,old,outside],files:async({threadId})=>{
    if(threadId===id)return data(path);
    if(threadId===old.id)return data("pages/first-plan.html");
    return data("artifacts/foreign.html");
  }});
  await page();
  expect(screen.queryByLabelText("Project")).toBeNull();
  const input=screen.getByLabelText("Find an artifact or chat");
  fireEvent.change(input,{target:{value:"Budget"}});
  expect(screen.queryByText("Budget")).toBeNull();
  fireEvent.change(input,{target:{value:""}});
  fireEvent.change(screen.getByLabelText("Chat status"),{target:{value:"archived"}});
  await screen.findByRole("button",{name:/First plan/});
  const allowed=new Set([id,old.id]);
  const files=v.storagePaths.mock.calls.map(([args])=>args.threadId);
  expect(new Set(files)).toEqual(allowed);
  expect(bulk.mock.calls.flatMap(([args])=>args.threadIds).every(t=>allowed.has(t))).toBe(true);
  expect(screen.queryByRole("button",{name:/Weekly overview/})).toBeNull();
});
it("a chat shows its own pages only and opens a document only on explicit selection",async()=>{
  const v=show();
  const button=await page();
  expect(v.storagePaths).toHaveBeenCalledOnce();
  expect(v.getPluginMetadata).toHaveBeenCalledOnce();
  expect(v.container.querySelector("iframe")).toBeNull();
  fireEvent.click(button);
  const reader=screen.getByTitle("Weekly overview");
  expect(reader.getAttribute("src")).toBe(pageUrl(id,path));
  expect(reader.hasAttribute("srcdoc")).toBe(false);
  expect(reader.getAttribute("sandbox")).not.toMatch(/allow-top-navigation/);
  fireEvent.click(screen.getByText("Back"));
  expect(v.container.querySelector("iframe")).toBeNull();
  await waitFor(()=>expect(document.activeElement).toBe(button));
  fireEvent.click(screen.getByRole("button",{name:/Launch memo/}));
  expect(v.inspection.navigateCalls).toEqual([{method:"toThread",threadId:id,options:{messageSeq:42}}]);
  fireEvent.click(screen.getByRole("button",{name:/Handbook/}));
  expect(v.openFilePreview).toHaveBeenCalledWith(expect.objectContaining({target:{...file,threadId:id}}));
});
it("keeps an ordinary draft intact when adding a page request",async()=>{
  const view=show();
  const add=await screen.findByRole("button",{name:"Draft a page request"});
  fireEvent.click(add);
  fireEvent.click(add);
  expect(view.composer.text).toBe("Keep me\n\n"+pageRequest);
  expect(pageRequest).toContain("artifacts/");
  expect(pageRequest).not.toMatch(/artefact/i);
  expect(view.composer.submits).toEqual([]);
  const oldRequest=pageRequest.replaceAll("artifact","artefact").replaceAll("Artifact","Artefact");
  await view.setComposerText(oldRequest);
  const existing=screen.getByRole("button",{name:"Added to draft"});
  expect(existing.hasAttribute("disabled")).toBe(true);
  fireEvent.click(existing);
  expect(view.composer.text).toBe(oldRequest);
  await view.setComposerText("Another report");
  fireEvent.click(screen.getByRole("button",{name:"Draft a page request"}));
  expect(view.composer.text).toBe("Another report\n\n"+pageRequest);
});
it("picks up new pages on a later answer without polling every chat or listing plugins on each change",async()=>{
  const storagePaths=vi.fn(async({threadId}:{threadId:string})=>data(threadId===id?path:"index.html"));
  const list=vi.fn(async()=>({plugins:[plugin]}));
  const sdk={threads:{storagePaths,getPluginMetadata:async()=>({})},plugins:{list}};
  function Probe({stamp,shown=true}:{stamp:number;shown?:boolean}) {
    useArtefacts([{...demo,latestAttentionAt:stamp},other],[id,other.id],shown);
    return null;
  }
  vi.useFakeTimers();
  const advance=()=>act(()=>vi.advanceTimersByTimeAsync(2000));
  const view=renderSlot({component:Probe},{stamp:1},{sdk:sdk as never});
  await advance();
  expect(storagePaths).toHaveBeenCalledTimes(2);
  view.rerender(<Probe stamp={1}/>);
  await advance();
  view.rerender(<Probe stamp={2} shown={false}/>);
  await advance();
  expect(storagePaths).toHaveBeenCalledTimes(2);
  view.rerender(<Probe stamp={2}/>);
  await advance();
  expect(storagePaths.mock.calls.map(([arg])=>arg.threadId)).toEqual([id,other.id,id]);
  expect(list).toHaveBeenCalledOnce();
});
it("does not read storage or metadata from a restored but hidden side tab",async()=>{
  vi.useFakeTimers();
  const view=show({tabVisible:false});
  await act(()=>vi.advanceTimersByTimeAsync(1000));
  expect(view.storagePaths).not.toHaveBeenCalled();
  expect(view.getPluginMetadata).not.toHaveBeenCalled();
});
it.each([{parentThreadId:other.id},{originKind:"fork" as const,sourceThreadId:other.id},{environment:null}])(
  "keeps pinned outputs and avoids offering pages in an ineligible chat",async changes=>{
    const view=show({rows:[{...demo,...changes},other]});
    expect(await screen.findByText("Launch memo")).toBeTruthy();
    expect(view.storagePaths).not.toHaveBeenCalled();
    expect(screen.queryByText(/Draft a page/)).toBeNull();
    if (!("environment" in changes)) {
      fireEvent.click(screen.getByRole("button",{name:"Open original chat"}));
      expect(view.inspection.navigateCalls[0]).toMatchObject({method:"toThread",threadId:other.id});
    }
  });
it("only looks up archived artefacts on request and keeps hidden rows out",async()=>{
  const old=thread("thr_old",{isArchived:true,archivedAt:NOW,environment});
  const view=show({global:true,rows:[demo,old,{...old,id:"thr_secret",isHidden:true}]});
  await page();
  expect(view.storagePaths.mock.calls.map(([a])=>a.threadId)).toEqual([id]);
  fireEvent.change(screen.getByLabelText("Chat status"),{target:{value:"archived"}});
  expect(await screen.findByText("Costs")).toBeTruthy();
  expect(view.storagePaths.mock.calls.map(([a])=>a.threadId)).toEqual([id,old.id]);
  expect(screen.queryByText("Launch memo")).toBeNull();
  expect(view.composer.submits).toEqual([]);
});
it.each(["unavailable","other pane"])("blocks the draft shortcut with %s",async mode=>{
  const view=show({off:mode==="unavailable",foreign:mode==="other pane"});
  const button=await page();
  expect(screen.queryByText("Draft a page request")).toBeNull();
  if(mode==="unavailable") {
    fireEvent.click(button);
    expect(view.container.querySelector("iframe")).toBeNull();
    expect(screen.getByRole("link",{name:"Thread Pages"})).toBeTruthy();
  }
  expect(view.composer.text).toBe("Keep me");
});
it("the central index filters by chat, project and type without reading hidden or archived chats",async()=>{
  const view=show({global:true,rows:[demo,other,thread("thr_hidden",{isHidden:true}),thread("thr_old",{isArchived:true})]});
  await page();
  expect(await screen.findByRole("button",{name:/Costs/})).toBeTruthy();
  expect(view.storagePaths.mock.calls.map(([a])=>a.threadId)).toEqual([id,other.id]);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"budget"}});
  expect(screen.queryByText("Launch memo")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:""}});
  fireEvent.change(screen.getByLabelText("Project"),{target:{value:"proj_a"}});
  expect(screen.queryByText("Costs")).toBeNull();
  fireEvent.click(within(screen.getByRole("group",{name:"Artifact type"})).getByText("Pinned"));
  expect(screen.queryByText("Weekly overview")).toBeNull();
  expect(screen.getByText("Launch memo")).toBeTruthy();
});
it("opens at most one batch, then checks more without re-reading earlier chats",async()=>{
  const rows=Array.from({length:SHELF_BATCH+3},(_,i)=>thread("thr_"+i,{environment}));
  const view=show({global:true,rows});
  const next=await screen.findByRole("button",{name:/Check more chats/});
  expect(view.storagePaths).toHaveBeenCalledTimes(SHELF_BATCH);
  fireEvent.click(next);
  await waitFor(()=>expect(view.storagePaths).toHaveBeenCalledTimes(rows.length));
  expect(screen.queryByText(/Check more chats/)).toBeNull();
});
it("drops a late lookup on close",async()=>{
  let release!:(r:ReturnType<typeof data>)=>void;
  const view=show({files:()=>new Promise(resolve=>{release=resolve})});
  await waitFor(()=>expect(view.storagePaths).toHaveBeenCalledOnce());
  const called=view.storagePaths.mock.calls[0]![0] as {threadId:string;signal:AbortSignal};
  view.unmount();
  expect(called.signal.aborted).toBe(true);
  await act(async()=>release(data(path)));
  expect(document.querySelector("iframe")).toBeNull();
});
it("the global menu finds an old pin without scanning that chat’s files or accepting unrequested IDs",async()=>{
  const rows=Array.from({length:203},(_,i)=>thread("thr_item"+i,{updatedAt:NOW-i,environment}));
  const bulk=vi.fn(async({threadIds}:{threadIds:string[]})=>({threads:[
    {threadId:"thr_hidden",metadata:{[outputKey(pin)!]:{at:NOW,label:"Hidden"}}},
    ...threadIds.includes("thr_item202") ? [{threadId:"thr_item202",metadata:meta}]:[],
  ]}));
  const view=show({global:true,rows,bulk});
  await screen.findByRole("button",{name:/Check more chats/});
  expect(screen.getByText("Launch memo")).toBeTruthy();
  expect(screen.queryByText("Hidden")).toBeNull();
  expect(bulk.mock.calls.map(([q])=>q.threadIds.length)).toEqual([200,3]);
  expect(view.getPluginMetadata).not.toHaveBeenCalled();
  expect(view.storagePaths.mock.calls.map(([q])=>q.threadId)).not.toContain("thr_item202");
});
it("keeps a named pinned page in both filters, shows it once, and finds the original file by path",async()=>{
  const pageTarget={kind:"thread-storage" as const,path};
  const view=show({global:true,metadata:async a=>a.threadId===id
    ? {...meta,[outputKey(pageTarget)!]:{at:NOW,label:"Team report"}} : {}});
  await screen.findByText("Team report");
  const filters=within(screen.getByRole("group",{name:"Artifact type"}));
  fireEvent.click(filters.getByText("Pinned"));
  expect(screen.getAllByText("Team report")).toHaveLength(1);
  expect(screen.queryByText("Thread page")).toBeNull();
  fireEvent.click(filters.getByText("Pages"));
  expect(screen.getByText("Team report")).toBeTruthy();
  expect(screen.queryByText("Launch memo")).toBeNull();
  fireEvent.click(filters.getByText("Files"));
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"results/handbook.pdf"}});
  expect(screen.getByText("Handbook")).toBeTruthy();
  expect(view.openFilePreview).not.toHaveBeenCalled();
});
it("recovers named pages buried under generated HTML, stays bounded, and cancels extra lookups on close",async()=>{
  const storagePaths=vi.fn(async({query}:{query:string})=>query===".htm"
    ? {...data("coverage/index.html"),truncated:true}
    : data(query==="artifacts/"?"artifacts/report.html":"pages/story.html","private/page.html"));
  const result=await readShelf({storagePaths} as never,id,control(),[]);
  expect(result.items.map(i=>i.title)).toEqual(["Report","Story"]);
  expect(result.truncated).toBe(true);
  expect(storagePaths.mock.calls.length).toBeLessThanOrEqual(5);
  const controller=new AbortController();
  const stop=vi.fn(async()=>{controller.abort(); return {...data("build/example.html"),truncated:true};});
  await readShelf({storagePaths:stop} as never,id,controller.signal,[]);
  expect(stop).toHaveBeenCalledOnce();
});

function snapshot(sizes:unknown[]=[],deletes=false) {
  return Response.json({sizes,policy:{archiveAfterDays:null,coldStoreAfterDays:60,deleteAfterDays:null,deleteStorageOnArchive:deletes}});
}
const measure={threadId:id,projectId:demo.projectId,hostId:"host_demo",scannedAt:NOW,bytes:2*1024**3};

it("measures event data on request, pausing and continuing from the last verified cursor",async()=>{
  const calls:{after:number;through:number|null}[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{
    if (!url.endsWith("/storage/history")) return snapshot([measure]);
    const input=JSON.parse(String(init.body));
    calls.push({after:input.after,through:input.through});
    return Response.json({...input,cursor:input.after+4,through:8,events:2,bytes:1024,commandBytes:512});
  }));
  show({global:true,rows:[demo]});
  await page();
  fireEvent.click(screen.getByText("Storage"));
  fireEvent.click(await screen.findByText("Product launch"));
  expect(calls).toEqual([]);
  fireEvent.click(screen.getByText("Measure history"));
  expect(await screen.findByText(/2 events · partial/)).toBeTruthy();
  fireEvent.click(screen.getByText("Pause"));
  fireEvent.click(screen.getByText("Continue measuring"));
  expect(await screen.findByText("4 events · 1 KiB in commands")).toBeTruthy();
  expect(screen.getByText("2 KiB")).toBeTruthy();
  expect(calls).toEqual([{after:0,through:null},{after:4,through:8}]);
});

it("central storage is opt-in, uses exact measurements, distinguishes unknown, and reads no filenames on its own",async()=>{
  const read=vi.fn(async()=>snapshot([measure,{...measure,threadId:other.id}],true));
  vi.stubGlobal("fetch",read);
  const view=show({global:true});
  await page();
  expect(read).not.toHaveBeenCalled();
  view.storagePaths.mockClear();
  fireEvent.click(screen.getByText("Storage"));
  expect(await screen.findByText("2 GiB")).toBeTruthy();
  expect(screen.getByText("Unmeasured")).toBeTruthy();
  expect(screen.getByText(/set to delete thread storage/)).toBeTruthy();
  expect(read).toHaveBeenCalledWith("/api/v1/plugins/superpowers/http/artifact-storage?archived=0",
    expect.objectContaining({cache:"no-store",credentials:"same-origin"}));
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"launch"}});
  expect(screen.queryByText("Unmeasured")).toBeNull();
  fireEvent.click(screen.getByText("Product launch"));
  expect(screen.getByText("Review files")).toBeTruthy();
  expect(screen.queryByText("Draft a storage review")).toBeNull();
  expect(view.storagePaths).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledOnce();
});

it("does not guess between multiple machines or attach a stale archive response to the active library",async()=>{
  const read=vi.fn(async()=>snapshot([measure,{...measure,hostId:"host_other"}]));
  vi.stubGlobal("fetch",read);
  const view=show({global:true,rows:[demo]});
  fireEvent.click(screen.getByText("Storage"));
  expect(await screen.findByText("Unmeasured")).toBeTruthy();
  expect(screen.queryByText("2 GiB")).toBeNull();
  fireEvent.change(screen.getByLabelText("Chat status"),{target:{value:"archived"}});
  await waitFor(()=>expect(read).toHaveBeenCalledTimes(2));
  expect(screen.getByText("No chats match the filters.")).toBeTruthy();
  expect(view.storagePaths).not.toHaveBeenCalled();
});

it("only lists a single chat’s files on demand, hides private names, and pins by reference",async()=>{
  const read=vi.fn(async()=>snapshot());
  vi.stubGlobal("fetch",read);
  let saved = {...meta};
  const update=vi.fn(async({set})=>{ saved={...saved,...set}; return saved; });
  const view=show({updatePluginMetadata:update,metadata:async()=>saved,
    files:async()=>data("poster.pdf","poster.pdf","logs/server.log","drafts/movie.mp4",
    "auth/tokens.json",".env","artifacts/roadmap.html","../outside","assets/secret.csv",".hidden/photo.jpg")});
  fireEvent.click(screen.getByText("Storage"));
  await screen.findByText("Unmeasured");
  expect(view.storagePaths).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Review files"));
  const file=await screen.findByText("poster.pdf");
  expect(read).toHaveBeenCalledWith(expect.stringContaining("threadId="+id),expect.anything());
  expect(view.storagePaths).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    threadId:id,limit:120,includeFiles:true,includeDirectories:false,
  }));
  expect(view.openFilePreview).not.toHaveBeenCalled();
  fireEvent.click(file);
  expect(view.openFilePreview).toHaveBeenCalledExactlyOnceWith({
    target:{kind:"thread-storage",threadId:id,path:"poster.pdf"},location:null,
  });
  expect(screen.queryByText("server.log")).toBeNull();
  fireEvent.click(screen.getByText(/Show other files/));
  expect(screen.getByText("movie.mp4")).toBeTruthy();
  expect(view.container.textContent).not.toMatch(/secret.csv|\.env|photo.jpg|outside|roadmap|tokens.json/);
  const add=screen.getByRole("button",{name:"Pin poster.pdf"});
  fireEvent.click(add);
  fireEvent.click(add);
  await waitFor(()=>expect(update).toHaveBeenCalledOnce());
  expect(update.mock.calls[0]![0]).toEqual({threadId:id,set:{
    [outputKey({kind:"thread-storage",path:"poster.pdf"})!]:{at:expect.any(Number)},
  }});
  fireEvent.click(screen.getByText("Draft a storage review"));
  expect(view.composer.text).toBe("Keep me\n\n"+storageReview);
  expect(view.composer.submits).toEqual([]);
  fireEvent.click(screen.getByText("Library"));
  expect(await screen.findByRole("button",{name:/poster.pdf/i})).toBeTruthy();
  expect(screen.getByText("Handbook")).toBeTruthy();
  expect(view.openFilePreview).toHaveBeenCalledOnce();
  expect(update).toHaveBeenCalledOnce();
});

it("refuses a foreign composer even when the storage report is unavailable",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(null,{status:403})));
  const view=show({foreign:true});
  fireEvent.click(screen.getByText("Storage"));
  await screen.findByText(/No storage report/);
  expect(screen.queryByText("Draft a storage review")).toBeNull();
  expect(view.composer.text).toBe("Keep me");
});

const conversation=(messageSeq:number,role:string,text:string)=>({
  kind:"conversation",threadId:id,createdAt:NOW-5+messageSeq,messageSeq,role,text,senderThreadId:null,
});
const history={timelinePage:{olderCursor:{anchorId:"first",anchorSeq:1}},rows:[
  conversation(1,"user","Check the draft."),
  conversation(2,"assistant","The heading is fixed. [Image](https://example.com/image)"),
  conversation(3,"user","Check the contrast."),
  conversation(4,"assistant","Contrast passes."),
  {...conversation(5,"user","Hidden worker request"),senderThreadId:"thr_worker"},
  {...conversation(6,"user","Hidden system notice"),systemMessageKind:"child-completed"},
  {...conversation(7,"assistant","Other answer"),threadId:other.id},
  conversation(8,"assistant","API_KEY=abcdef"),
]};

it("builds a short handoff on request, preserving source references and excluding other senders",async()=>{
  const timeline=vi.fn(async()=>history),writeText=vi.fn(async(_text:string)=>{});
  vi.stubGlobal("navigator",Object.assign(Object.create(navigator),{clipboard:{writeText}}));
  const view=show({timeline});
  expect(timeline).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Handoff"));
  const copy=await screen.findByRole("button",{name:"Copy handoff"});
  expect(timeline).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    threadId:id,segmentLimit:8,includeNestedRows:false,deferContent:true,
  }));
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(copy);
  await waitFor(()=>expect(writeText).toHaveBeenCalledOnce());
  const text=writeText.mock.calls[0]![0];
  expect(text).toContain("Check the contrast.");
  expect(text).toContain("Contrast passes.");
  expect(text).toContain("@thread:"+id+"#msg=4");
  expect(text).toContain("The heading is fixed.");
  expect(text).not.toMatch(/Hidden|Other answer|API_KEY|example.com/);
  expect(view.composer.text).toEqual("Keep me");
  expect(view.composer.submits).toEqual([]);
});

it("only adopts a current matching recap and never claims a pending turn is done",()=>{
  const chat={...demo,status:"idle" as const,latestAttentionAt:NOW};
  const recap={threadId:id,projectId:chat.projectId,generatedAt:NOW+4,summary:"Contrast is ready to review."};
  const build=(v:typeof recap)=>makeHandoff(chat,history as never,v).text;
  expect(build(recap)).toContain(recap.summary);
  expect(build({...recap,projectId:"foreign"})).not.toContain(recap.summary);
  expect(build({...recap,generatedAt:NOW-1})).not.toContain(recap.summary);
  expect(makeHandoff(chat,{...history,rows:[...history.rows,conversation(12,"user","More edits.")]} as never,recap).text)
    .toContain("No later reply");
  expect(makeHandoff({...chat,status:"active"},history as never,recap).text).toContain("still running");
});

it("keeps a blocked step with its own running chat, never another chat's plan",()=>{
  const chat={...demo,status:"active" as const};
  const plan={threadId:id,projectId:demo.projectId,live:true,source:"provider" as const,
    total:2,completed:1,steps:[{status:"blocked" as const,text:"Waiting for the phone check."}]};
  const build=(v:typeof plan)=>makeHandoff(chat,history as never,null,v).text;
  expect(build(plan)).toContain("Blocked — Waiting for the phone check.");
  expect(build({...plan,live:false})).not.toContain("phone check");
  expect(build({...plan,threadId:"thr_else"})).not.toContain("phone check");
  expect(build({...plan,projectId:"proj_else"})).not.toContain("phone check");
  expect(makeHandoff({...chat,status:"idle"},history as never,null,plan).text).not.toContain("phone check");
});

it("offers a handoff from a retained archive on demand without resuming it or visiting files",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>snapshot()));
  const timeline=vi.fn(async()=>history);
  const view=show({global:true,rows:[{...demo,isArchived:true,archivedAt:NOW}],timeline});
  fireEvent.click(screen.getByText("Storage"));
  fireEvent.change(screen.getByLabelText("Chat status"),{target:{value:"archived"}});
  fireEvent.click(await screen.findByText("Product launch"));
  expect(timeline).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Prepare handoff"}));
  expect(await screen.findByText("Contrast passes.")).toBeTruthy();
  expect(timeline).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({threadId:id,segmentLimit:8}));
  fireEvent.change(screen.getByLabelText("Chat status"),{target:{value:"active"}});
  expect(screen.queryByText("Contrast passes.")).toBeNull();
  expect(screen.queryByText("Copy handoff")).toBeNull();
  expect(view.storagePaths).not.toHaveBeenCalled();
  expect(view.composer.submits).toEqual([]);
});
