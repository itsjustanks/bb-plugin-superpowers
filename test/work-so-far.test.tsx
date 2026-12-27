// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { workSoFar } from "../lib/device-toggle";
import { conciseUpdate, workPoints } from "../lib/work-so-far";
import { NOW, thread } from "./fixtures";

// The 0.6.255 test runtime drops even the loaded previews with enabled:false.
// BB 0.52 keeps those previews. Feed the fixture items while enforcing that
// production explicitly disables whole-history reads.
vi.mock("@get-bb/plugin-sdk/app",async importOriginal => {
  const actual = await importOriginal<typeof import("@get-bb/plugin-sdk/app")>();
  return {...actual,experimental_useConversationOutline:(id:string,role:"assistant"|"user",options?:{enabled?:boolean})=>{
    expect(options?.enabled).toBe(false);
    return {status:"loading",items:actual.experimental_useConversationOutline(id,role).items};
  }};
});

const line = (messageSeq:number,preview:string,role:"assistant"|"user"="assistant") =>
  ({id:String(messageSeq),messageSeq,role,preview,senderThreadId:null,attachmentSummary:null});
const users = [line(1,"Set up the checkout","user"),line(5,"Review keyboard navigation","user")];
const replies = [line(2,"Opening the project"),line(4,"**Checkout ready**"),line(6,"Keyboard checks passed")];
const target = {threadId:"thr_demo",projectId:"proj_a"};
const saved = {...target,summary:"The form is ready to test.",generatedAt:NOW};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage",{key:null}));
});
it("keeps distinct outcomes and links them to the original messages",() => {
  const extra = [
    {...line(7,"from another thread"),senderThreadId:"thr_away"},
    line(8,"[bb system] a notice"),line(9,"Authorization: Bearer demo"),line(10,"Keyboard checks passed"),
  ];
  expect(workPoints(users,[...replies,...extra])).toEqual({
    goal:{seq:5,text:"Review keyboard navigation"},
    recent:[{seq:10,text:"Keyboard checks passed"},{seq:4,text:"Checkout ready"}],
  });
  expect(workPoints([],Array.from({length:60},(_,i)=>line(i,"Change "+i))).recent.map(r=>r.seq)).toEqual([59,58,57]);
});
it("omits links, paths, code blocks, credentials and app directives in the text preview",() => {
  expect(conciseUpdate("## [Version one](https://example.com/a) \n ::mcp-app{server=x}")).toBe("Version one");
  expect(conciseUpdate("See /home/demo/results.png and https://example.org/now")).toBe("See and");
  expect(conciseUpdate("API key = example")).toBe("");
  expect(conciseUpdate("Updated\n"+String.fromCharCode(96).repeat(3)+"ui\nplaceholder")).toBe("Updated");
  expect(conciseUpdate("A complete sentence. ".repeat(32)).length).toBeLessThanOrEqual(190);
});
async function mount({id=target.threadId,active=false,foreign=false,recap=async()=>saved,
  prompts=users,updates=replies,archived=false}={}) {
  const plugin = await loadPluginApp(app);
  const item = plugin.composerCustomizations[0]!.banners!.find(b=>b.id==="work-so-far")!;
  expect(item.chrome).toBe("bare");
  const row = {...thread(id,{latestAttentionAt:NOW,status:active?"active":"idle"}),archivedAt:archived?NOW:null,
    deletedAt:null,visibility:"visible" as const, environmentId:null,workEnvironmentIds:[],
    runtime:{displayStatus:"idle" as const,failure:null}};
  const read = vi.fn((_input:unknown) => recap());
  const plan = vi.fn(async()=>({...target,live:true,completed:1,total:2,source:"provider",
    steps:[{text:"Checking keyboard focus",status:"active"}]}));
  const timeline = vi.fn();
  const view = renderSlot({component:item.component}, {}, {
    composer:{text:"Unsent",scope:{kind:"thread",threadId:id,projectId:foreign?"proj_wrong":target.projectId,environmentId:null}},
    threads:{[id]:{status:"ready",thread:row}},
    conversationOutlines:{[id]:{user:prompts,assistant:updates}},
    rpc:{visit_recap:read,chat_plan:plan},
    sdk:{threads:{timeline,conversationOutline:timeline}} as never,
  });
  return {view,read,plan,timeline};
}
const wait = (ms=0) => act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
const toggle = () => screen.getByRole("button",{name:/Work so far/});
it("starts compact, expands to a current saved recap, links back and leaves the draft intact",async()=>{
  vi.useFakeTimers();
  const {view,read,plan,timeline}=await mount();
  expect(toggle().textContent).toContain("Keyboard checks passed");
  expect(toggle().getAttribute("aria-expanded")).toBe("false");
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(toggle());
  await wait();
  expect(read.mock.calls[0]?.[0]).toEqual(target);
  expect(screen.getByText(saved.summary)).toBeTruthy();
  const prev=screen.getByRole("button",{name:/Checkout ready/});
  fireEvent.click(prev);
  expect(view.inspection.navigateCalls).toEqual([{method:"toThread",threadId:target.threadId,options:{messageSeq:4}}]);
  fireEvent.keyDown(prev,{key:"Escape"});
  expect(document.activeElement).toBe(toggle());
  expect(screen.queryByRole("region")).toBeNull();
  expect(view.composer.text).toBe("Unsent");
  expect(view.composer.submits).toEqual([]);
  expect(plan).not.toHaveBeenCalled();
  expect(timeline).not.toHaveBeenCalled();
});
it.each(["old","missing","wrong-project","wrong-thread"])("uses local message previews when the recap is %s",async kind=>{
  vi.useFakeTimers();
  await mount({recap:async()=>{
    if(kind==="missing") throw Error("optional plugin");
    return {...saved,generatedAt:kind==="old"?NOW-1:NOW,projectId:kind==="wrong-project"?"proj_b":target.projectId,
      threadId:kind==="wrong-thread"?"thr_b":target.threadId};
  }});
  fireEvent.click(toggle());
  await wait();
  expect(screen.queryByText(saved.summary)).toBeNull();
  expect(screen.getByText("Review keyboard navigation")).toBeTruthy();
  expect(screen.getByText("Keyboard checks passed")).toBeTruthy();
});
it("keeps two panes separate and never adopts the other pane's saved recap",async()=>{
  vi.useFakeTimers();
  const first=await mount();
  const second=await mount({id:"thr_other",updates:[line(7,"Other project update")]});
  await wait(600);
  expect(within(first.view.container).getByRole("button").textContent).toContain(saved.summary);
  expect(within(second.view.container).getByRole("button").textContent).toContain("Other project update");
  expect(second.view.container.textContent).not.toContain(saved.summary);
});
it("only reads a running plan on expansion and stops immediately on collapse",async()=>{
  vi.useFakeTimers();
  const {read,plan}=await mount({active:true});
  await wait(1000);
  expect(plan).not.toHaveBeenCalled();
  fireEvent.click(toggle());
  await wait();
  expect(screen.getByText("Checking keyboard focus")).toBeTruthy();
  await wait(14999);
  expect(plan).toHaveBeenCalledTimes(1);
  await wait(1);
  expect(plan).toHaveBeenCalledTimes(2);
  fireEvent.click(toggle());
  await wait(30000);
  expect(plan).toHaveBeenCalledTimes(2);
  expect(read).not.toHaveBeenCalled();
});
it.each(["off","foreign","archive"])("leaves the composer untouched when %s",async mode=>{
  vi.useFakeTimers();
  if(mode==="off") workSoFar.set(false);
  const {read,plan}=await mount({foreign:mode==="foreign",archived:mode==="archive"});
  await wait(1500);
  expect(screen.queryByRole("button")).toBeNull();
  expect(read).not.toHaveBeenCalled();
  expect(plan).not.toHaveBeenCalled();
});
it("does not repeat an unanswered prompt or old result in the collapsed line",async()=>{
  vi.useFakeTimers();
  await mount({updates:[line(3,"Old progress")]});
  expect(toggle().textContent).toContain("Latest request");
  expect(toggle().textContent).not.toContain("Old progress");
  expect(toggle().textContent).not.toContain("Review keyboard");
});
