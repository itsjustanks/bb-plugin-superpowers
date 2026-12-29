// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { touchQuery } from "../hooks/use-touch-layout";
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
  vi.unstubAllGlobals();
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
    goal:{seq:5,text:"Review keyboard navigation"},requestSeq:5,
    recent:[{seq:10,text:"Keyboard checks passed"},{seq:4,text:"Checkout ready"}],
  });
  expect(workPoints([],Array.from({length:60},(_,i)=>line(i,"Change "+i))).recent.map(r=>r.seq)).toEqual([59,58,57]);
});
it("omits links, paths, code blocks, credentials and app directives in the text preview",() => {
  expect(conciseUpdate("## [Version one](https://example.com/a) \n ::mcp-app{server=x}")).toBe("Version one");
  expect(conciseUpdate("See /home/demo/results.png and https://example.org/now")).toBe("See and");
  expect(conciseUpdate("**Done.**\n- Tested phone. - Desktop passed.")).toBe("Done. Tested phone. Desktop passed.");
  expect(conciseUpdate("Delta - 3. - 2 is still pending.")).toBe("Delta - 3. - 2 is still pending.");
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
const sources = () => screen.getByRole("button",{name:/Source messages/});
it("leaves phone drafts free of recap UI and reads, including across folds", async () => {
  vi.useFakeTimers();
  let phone = true;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return query === touchQuery && phone; },
    addEventListener(_: string, f: () => void) { if (query === touchQuery) listeners.add(f); },
    removeEventListener(_: string, f: () => void) { listeners.delete(f); },
  }));
  function resize(next: boolean) {
    act(() => { phone = next; for (const notify of [...listeners]) notify(); });
  }
  const {view,read,plan,timeline} = await mount();
  await wait(1000);
  expect(view.container.childElementCount).toBe(0);
  expect(read).not.toHaveBeenCalled();
  resize(false);
  expect(toggle().textContent).toContain("Keyboard checks passed");
  // Shrink before the desktop read starts. Its timer must be cancelled.
  resize(true);
  await wait(1000);
  expect(view.container.childElementCount).toBe(0);
  expect(read).not.toHaveBeenCalled();
  resize(false);
  fireEvent.click(toggle());
  await wait();
  expect(screen.getByText(saved.summary)).toBeTruthy();
  resize(true);
  resize(false);
  expect(toggle().getAttribute("aria-expanded")).toBe("false");
  expect(read).toHaveBeenCalledTimes(1);
  expect(plan).not.toHaveBeenCalled();
  expect(timeline).not.toHaveBeenCalled();
  expect(view.composer.text).toBe("Unsent");
  expect(view.composer.submits).toHaveLength(0);
});
it("starts compact, expands to a current saved recap, links back and leaves the draft intact",async()=>{
  vi.useFakeTimers();
  const {view,read,plan,timeline}=await mount();
  expect(toggle().textContent).toContain("Keyboard checks passed");
  expect(toggle().getAttribute("aria-expanded")).toBe("false");
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(toggle());
  await wait();
  expect(read.mock.calls[0]?.[0]).toEqual(target);
  expect(screen.getByText(saved.summary).tagName).toBe("P");
  expect(screen.queryByText("Review keyboard navigation")).toBeNull();
  expect(screen.queryByText("Checkout ready")).toBeNull();
  expect(sources().getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(sources());
  expect(screen.getByRole("button",{name:"Back to summary"}).getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("Review keyboard navigation")).toBeTruthy();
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
  expect(screen.queryByText("Review keyboard navigation")).toBeNull();
  const summary=screen.getByRole("region",{name:"Work so far"});
  expect(summary.querySelector("p")?.textContent).toContain("Keyboard checks passed");
  expect(summary.textContent).toContain("Checkout ready");
  expect(within(summary).queryAllByRole("button")).toEqual([sources()]);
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
  expect(toggle().textContent).toMatch(/latest request/i);
  expect(toggle().textContent).not.toContain("Old progress");
  expect(toggle().textContent).not.toContain("Review keyboard");
});
it("shows text from the current answer first and puts original messages behind one disclosure",async()=>{
  vi.useFakeTimers();
  const {read,view}=await mount({active:true,updates:[
    line(3,"Checkout works without a mouse."),line(6,"The retry limit is fixed. Mobile checks passed. [Evidence](https://example.org/report)"),
  ]});
  expect(toggle().textContent).toContain("The retry limit is fixed. Mobile checks passed.");
  expect(toggle().textContent).not.toContain("Evidence");
  fireEvent.click(toggle());
  await wait();
  const panel=screen.getByRole("region",{name:"Work so far"});
  expect(panel.querySelector("p")?.textContent).toBe("The retry limit is fixed. Mobile checks passed.");
  expect(panel.textContent).toContain("Checkout works without a mouse.");
  expect(panel.textContent).not.toContain("Review keyboard navigation");
  fireEvent.click(sources());
  fireEvent.click(screen.getByRole("button",{name:/The retry limit/}));
  expect(view.inspection.navigateCalls).toEqual([{method:"toThread",threadId:target.threadId,options:{messageSeq:6}}]);
  fireEvent.click(screen.getByRole("button",{name:"Back to summary"}));
  expect(screen.getByRole("region").querySelector("p")?.textContent).toContain("The retry limit");
  fireEvent.click(sources());
  fireEvent.click(toggle());
  fireEvent.click(toggle());
  expect(sources().getAttribute("aria-expanded")).toBe("false");
  expect(read).not.toHaveBeenCalled();
});
it("ignores link-only and acknowledgement-only follow-ups when an outcome is available",async()=>{
  vi.useFakeTimers();
  await mount({updates:[line(7,"The [receipt](https://example.org/receipt) now fits at 320 px."),
    line(8,"[Screenshots](https://example.org) · [Build](https://example.org/build)"),line(9,"Done.")],
    recap:async()=>({...saved,summary:"[Open report](https://example.org)"})});
  await wait(700);
  expect(toggle().textContent).toContain("The receipt now fits at 320 px.");
  expect(toggle().textContent).not.toMatch(/Screenshots|Open report|Done\./);
});
it("does not present old work as the outcome of a redacted prompt",async()=>{
  vi.useFakeTimers();
  await mount({active:true,updates:[line(2,"Previous release shipped.")],prompts:[
    users[0]!,line(7,"Password = example","user"),
  ]});
  expect(toggle().textContent).not.toMatch(/Previous release|Password|example/);
  fireEvent.click(toggle());
  expect(screen.getByRole("region").textContent).toContain("Earlier");
  expect(screen.getByRole("region").textContent).not.toContain("Password");
});
it("only shows a new full sentence from a long preview and does not paraphrase a failure as success",async()=>{
  vi.useFakeTimers();
  await mount({active:true,updates:[line(7,"The deployment failed. "+"This sentence was cut off ".repeat(10))]});
  expect(toggle().textContent).toContain("The deployment failed.");
  expect(toggle().textContent).not.toContain("This sentence");
});
it("keeps a useful sentence when a trailing download has a long opaque URL",async()=>{
  vi.useFakeTimers();
  const handle="x".repeat(80);
  await mount({updates:[line(8,"The upload failed. [Log](https://example.org/"+handle+")")]});
  expect(toggle().textContent).toContain("The upload failed.");
  expect(toggle().textContent).not.toMatch(/Log|https|xxxxxxxx/);
});
it("never describes a finished, link-only answer as still waiting",async()=>{
  vi.useFakeTimers();
  const {view}=await mount({updates:[line(8,"[Report](https://example.org/file)")],recap:async()=>({...saved,summary:""})});
  await wait(600);
  expect(toggle().textContent).not.toMatch(/waiting|report|example/i);
  fireEvent.click(toggle());
  fireEvent.click(sources());
  fireEvent.click(screen.getByRole("button",{name:/No text preview/}));
  expect(view.inspection.navigateCalls).toEqual([{method:"toThread",threadId:target.threadId,options:{messageSeq:8}}]);
  expect(view.composer.text).toBe("Unsent");
});
it("defers a saved recap while hidden and handles returning to the pane once",async()=>{
  vi.useFakeTimers();
  const hidden=vi.spyOn(document,"hidden","get").mockReturnValue(true);
  try {
    const {read}=await mount();
    await wait(750);
    expect(read).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await wait();
    expect(toggle().textContent).toContain(saved.summary);
    document.dispatchEvent(new Event("visibilitychange"));
    await wait(60_000);
    expect(read).toHaveBeenCalledOnce();
  } finally { hidden.mockRestore(); }
});

it("keeps the running glow without stacking an empty card over the first task",async()=>{
  const {view,read,plan}=await mount({active:true,updates:[]});
  expect(view.container.querySelector('[data-sp-composer-glow="working"]')).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(plan).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("keeps earlier work one tap away without showing a waiting message as progress",async()=>{
  await mount({active:true,updates:[line(3,"Earlier test result")]});
  expect(toggle().textContent).toMatch(/1 earlier update/);
  expect(toggle().textContent).not.toMatch(/Waiting|Earlier test result/);
  fireEvent.click(toggle());
  expect(screen.getByRole("region").textContent).toContain("Earlier test result");
});
