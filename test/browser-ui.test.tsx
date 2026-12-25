// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import type { PluginPendingInteractionProps } from "@get-bb/plugin-sdk/app";
import { BrowserDesk,BrowserWatch } from "../components/browser-desk";
import { BrowserWorkflow } from "../components/browser-workflow";
import { BrowserApproval } from "../components/browser-approval";
import type { BrowserHealth } from "../lib/browser-routes";
import type { DraftOwner } from "../lib/composer-action";
import { guideKey } from "../lib/browser-workflow";

const ui = vi.hoisted(()=>({composer:{key:"draft",scope:{kind:"thread",threadId:"thr_main",projectId:"proj_a",environmentId:"env_a"},
  text:"Existing text",isSubmitting:false},settings:vi.fn(),plugins:vi.fn()}));
vi.mock("@get-bb/plugin-sdk/app",()=>({
  useComposer:()=>ui.composer,useBbNavigate:()=>({experimental_toPluginManagement:ui.settings,experimental_toSettings:ui.plugins}),
  experimental_Icon:()=>null,
}));
const owner = {...ui.composer.scope,key:"draft"} as DraftOwner;
const data:BrowserHealth = {automation:true,bridge:"connected",chatMachine:"Build server",sessions:[],
  choices:[{label:"Chrome",machine:"My laptop",route:{kind:"bridge",hostId:"host_1",selector:"Chrome@36-ab"}}]};
const session = {id:"8d73594f-a56a-4a74-85f9-5a1cac65d3a3",hostId:"host_1",createdAt:1,expiresAt:9e12,backend:"local" as const};
const site="https://example.org";
const key=guideKey(owner.threadId,site)!;
const step={name:"Docs",kind:"link",match:"a".repeat(64)};
const stored={title:"Daily tour",id:"b".repeat(32),steps:[step]};
const fetcher=vi.fn();
function deferred<T>() {
  let release!:(result:T)=>void;
  const promise = new Promise<T>(resolve=>{release=resolve;});
  return {promise,release};
}
const press=(name:string|RegExp)=>fireEvent.click(screen.getByRole("button",{name}));

beforeEach(()=>{
  vi.stubGlobal("fetch",fetcher);
  ui.composer.key="draft";ui.composer.text="Existing text";
});
afterEach(()=>{
  cleanup(); vi.resetAllMocks();vi.unstubAllGlobals();vi.useRealTimers();
  localStorage.clear();Reflect.deleteProperty(document,"hidden");
});

function openDesk(health:BrowserHealth = data) {
  const props={owner,add:vi.fn(),leave:vi.fn(),watch:vi.fn()};
  fetcher.mockResolvedValueOnce(Response.json(health));
  const view=render(<BrowserDesk {...props} />);
  return {...props,...view};
}
it("offers setup without installing plugins or altering the draft when nothing is connected",async()=>{
  const view=openDesk({...data,automation:false,bridge:"unknown",choices:[]});
  await screen.findByText(/No routes found/);
  press("Plugin settings");
  expect(ui.plugins).toHaveBeenCalledWith({section:"plugins"});
  expect(view.add).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledOnce();
});
async function selectRoute() {
  await screen.findByText("Chrome");
  press(/Chrome/);
  expect(screen.getByText(/until you submit/)).toBeTruthy();
}
it("adds a draft-only target after checking twice without invoking Chrome or changing the chat",async()=>{
  const desk=openDesk();
  await selectRoute();
  expect(desk.add).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(Response.json(data));
  press("Add to draft");
  await waitFor(()=>expect(desk.add).toHaveBeenCalledOnce());
  expect(desk.add.mock.calls[0]![0]).toContain("Chrome@36-ab");
  expect(fetcher.mock.calls.map(c=>JSON.parse(c[1].body).action)).toEqual(["health","health"]);
});

it.each(["profile","unmount","draft","chat"])("never writes after a changed %s",async reason=>{
  const desk=openDesk();
  await selectRoute();
  const delay=deferred<Response>();
  fetcher.mockReturnValueOnce(delay.promise);
  press("Add to draft");
  if (reason==="chat") ui.composer.key="elsewhere";
  if (reason==="draft") ui.composer.text="Updated";
  if (reason==="unmount") desk.unmount();
  await act(async()=>delay.release(Response.json(reason==="profile" ? {...data,choices:[]} : data)));
  expect(desk.add).not.toHaveBeenCalled();
  if (reason==="profile") expect(screen.getByRole("alert").textContent).toContain("changed");
});

it("displays a preview only on Watch and separates pausing the view from a confirmed stop",async()=>{
  const close=vi.fn();
  fetcher.mockResolvedValueOnce(Response.json({state:"ready",frame:{sequence:1,data:"/9j/ABCD"}}));
  const view=render(<BrowserWatch close={close} target={{...owner,session}} />);
  await screen.findByAltText("Current browser thumbnail");
  press("Pause view");
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText(/Work continues/)).toBeTruthy();
  press("Stop…");press("Cancel");
  expect(fetcher).toHaveBeenCalledTimes(1);
  const delayed=deferred<Response>();
  fetcher.mockReturnValueOnce(delayed.promise);
  press("Stop…");press("Stop session");
  expect((screen.getByLabelText("Close monitor") as HTMLButtonElement).disabled).toBe(true);
  expect(fetcher.mock.calls.map(c=>JSON.parse(c[1].body).action)).toEqual(["watch","stop"]);
  const options=fetcher.mock.calls[1]![1];
  view.unmount();
  expect(options.signal.aborted).toBe(false);
  expect(options.keepalive).toBe(true);
  await act(async()=>delayed.release(Response.json({state:"ended"})));
});

it("never automatically retries an uncertain stop",async()=>{
  fetcher.mockResolvedValueOnce(Response.json({state:"ready"})).mockRejectedValueOnce(Error("offline"));
  render(<BrowserWatch close={vi.fn()} target={{...owner,session}} />);
  await screen.findByText(/Waiting for a frame/);
  press("Stop…");press("Stop session");
  await screen.findByText(/Stop unconfirmed/);
  expect(screen.queryByText("Stop…")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it.each(["ended","uncertain","away"])("keeps the monitor keyboard-accessible after Stop (%s)",async outcome=>{
  const close=vi.fn(), delayed=deferred<Response>();
  fetcher.mockResolvedValueOnce(Response.json({state:"ready"})).mockReturnValueOnce(delayed.promise);
  render(<><input aria-label="Draft"/><BrowserWatch close={close} target={{...owner,session}} /></>);
  await screen.findByText(/Waiting for a frame/);
  press("Stop…");
  const confirm=screen.getByRole("button",{name:"Stop session"});
  confirm.focus();
  fireEvent.click(confirm);
  const monitor=screen.getByRole("complementary",{name:"Browser activity"});
  expect(document.activeElement===monitor).toBe(true);
  fireEvent.keyDown(monitor,{key:"Escape"});
  expect(close).not.toHaveBeenCalled();
  const input=screen.getByLabelText("Draft");
  if(outcome==="away")input.focus();
  await act(async()=>delayed.release(outcome==="uncertain" ? new Response(null,{status:503}) : Response.json({state:"ended"})));
  await screen.findByText(outcome==="uncertain" ? /Stop unconfirmed/ : /Session ended/);
  expect(document.activeElement===(outcome==="away" ? input : monitor)).toBe(true);
  fireEvent.keyDown(document.activeElement!,{key:"Escape"});
  expect(close).toHaveBeenCalledTimes(outcome==="away" ? 0 : 1);
  expect(fetcher.mock.calls.map(c=>JSON.parse(c[1].body).action)).toEqual(["watch","stop"]);
});

it("distinguishes a desktop status check from a headless preview without starting either one", async()=>{
  const desktop = {...session, id:"desktop-session", backend:"desktop" as const};
  const view = openDesk({...data,sessions:[session,desktop]});
  await screen.findByRole("button",{name:/Headless.*Watch/});
  const status = screen.getByRole("button",{name:/BB Desktop.*Status/});
  expect(view.watch).not.toHaveBeenCalled();
  fireEvent.click(status);
  expect(view.watch).toHaveBeenCalledWith(desktop);
  expect(fetcher).toHaveBeenCalledOnce();
  expect(view.add).not.toHaveBeenCalled();
});

it("keeps the stop confirmation in place of the thumbnail and restores it on Cancel",async()=>{
  fetcher.mockResolvedValueOnce(Response.json({state:"ready",frame:{sequence:1,data:"/9j/ABCD"}}));
  render(<BrowserWatch close={vi.fn()} target={{...owner,session}} />);
  await screen.findByAltText("Current browser thumbnail");
  press("Stop…");
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByText("Live preview")).toBeNull();
  press("Cancel");
  expect(screen.getByAltText("Current browser thumbnail")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledOnce();
});

it("puts focus on Cancel, dismisses confirmation first and leaves the session alone on Escape",async()=>{
  const close=vi.fn();
  fetcher.mockResolvedValueOnce(Response.json({state:"ready"}));
  render(<BrowserWatch close={close} target={{...owner,session:{...session,backend:"desktop"}}} />);
  await screen.findByText(/Take over/);
  press("Stop…");
  expect(screen.queryByText(/Take over/)).toBeNull();
  const cancel=screen.getByRole("button",{name:"Cancel"});
  expect(document.activeElement).toBe(cancel);
  expect(cancel.getAttribute("aria-describedby")).toBe(screen.getByText(/cancel its browser work/).id);
  fireEvent.keyDown(cancel,{key:"Escape"});
  const stop=screen.getByRole("button",{name:"Stop…"});
  expect(document.activeElement).toBe(stop);
  expect(close).not.toHaveBeenCalled();
  press("Stop…");
  press("Cancel");
  expect(document.activeElement).toBe(screen.getByRole("button",{name:"Stop…"}));
  fireEvent.keyDown(document.activeElement!,{key:"Escape"});
  expect(close).toHaveBeenCalledOnce();
  expect(fetcher).toHaveBeenCalledOnce();
});

function workflow() {
  let notify!:(data:unknown)=>void;
  let token="";
  const unsub=vi.fn();
  const sent:string[]=[];
  const onMessage=vi.fn(fn=>{notify=fn;return unsub;});
  const evaluate=vi.fn(async(expression:string,opts:object):Promise<string>=>{
    expect(opts).toEqual({world:"isolated"});
    const args=JSON.parse(expression.slice(expression.lastIndexOf("})(")+3,-1));
    token=args.nonce;
    sent.push(args.op);
    return args.op==="learn"?"learning":args.op==="confirm"?"clicked":args.op;
  });
  const page={onMessage,evaluate};
  const active=vi.fn(()=>true);
  const view=render(<BrowserWorkflow page={page} origin={site} storageKey={key} active={active} />);
  press("Browser workflows");
  return {...view,active,evaluate,unsub,sent,notify:(id=token)=>notify({type:"step",id,step})};
}
it("places controls in the current Browser column outside the native viewport",()=>{
  const stub={evaluate:vi.fn(),onMessage:vi.fn()};
  render(<><div data-app-browser="" data-testid="other" />
    <div data-app-browser="" data-testid="mine">
      <BrowserWorkflow page={stub} origin={site} storageKey={key} active={()=>true}/>
      <div data-testid="viewport" />
    </div></>);
  press("Browser workflows");
  const region = screen.getByRole("region",{ name:"Browser workflows" });
  expect(region.hasAttribute("data-docked")).toBe(true);
  expect(region.parentElement?.parentElement).toBe(screen.getByTestId("mine"));
  expect(region.closest("[data-bb-portaled-overlay]")).toBeNull();
  expect(screen.getByTestId("viewport").contains(region)).toBe(false);
  expect(stub.evaluate).not.toHaveBeenCalled();
});
it("keeps learning local to the tab and preserves unsaved steps while hidden",async()=>{
  const w=workflow();
  expect(w.evaluate).not.toHaveBeenCalled();
  press("Learn clicks");
  await screen.findByText("Stop learning");
  act(()=>{w.notify("wrong");w.notify();});
  expect(screen.getByText("1 · Docs")).toBeTruthy();
  expect(localStorage.length).toBe(0);
  act(()=>{Object.defineProperty(document,"hidden",{value:true,configurable:true});fireEvent(document,new Event("visibilitychange"));});
  expect(w.unsub).toHaveBeenCalledOnce();
  expect(w.sent).toEqual(["learn","clear"]);
  expect(screen.getByText("Review steps")).toBeTruthy();
  Reflect.deleteProperty(document,"hidden");
  fireEvent.change(screen.getByLabelText("Workflow name"),{target:{value:"Saved tour"}});
  press("Save on device");
  expect(JSON.parse(localStorage.getItem(key)!)[0].steps).toEqual([step]);
  press("Delete Saved tour");press("Delete workflow");
  expect(localStorage.getItem(key)).toBeNull();
});

it("requires a fresh preview after pause and one explicit click at each step",async()=>{
  localStorage.setItem(key,JSON.stringify([{...stored,steps:[step,step]}]));
  const w=workflow();
  press(/^Daily tour/);press("Show target");
  await screen.findByText("Click once");
  press("Pause");expect(w.sent).toEqual(["preview","clear"]);
  press("Show target");await screen.findByText("Click once");
  press("Click once");await screen.findByText("Step 2 of 2");
  expect(screen.queryByText("Click once")).toBeNull();
  press("Take over");
  expect(w.sent.filter(s=>s==="confirm")).toHaveLength(1);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Browser workflows");
});
it("keeps a warning when taking over after a click was dispatched",async()=>{
  localStorage.setItem(key,JSON.stringify([stored]));
  const w=workflow();
  press(/^Daily tour/);press("Show target");await screen.findByText("Click once");
  const delay=deferred<string>();
  w.evaluate.mockReturnValueOnce(delay.promise);
  press("Click once");press("Take over");
  await act(async()=>delay.release("clicked"));
  expect(screen.getByText(/outcome is unknown/)).toBeTruthy();
  expect(screen.queryByText("Click once")).toBeNull();
});

it("treats a missing click receipt as uncertain and does not repeat it",async()=>{
  localStorage.setItem(key,JSON.stringify([stored]));
  const w=workflow();
  press(/^Daily tour/);press("Show target");await screen.findByText("Click once");
  const delay=deferred<string>();
  w.evaluate.mockReturnValueOnce(delay.promise);
  vi.useFakeTimers();
  press("Click once");
  act(()=>vi.advanceTimersByTime(15001));
  expect(screen.getByText(/outcome is unknown/)).toBeTruthy();
  await act(async()=>delay.release("clicked"));
  expect(screen.queryByText("Click once")).toBeNull();
  expect(screen.queryByText("Steps complete")).toBeNull();
});

function proposal() {
  const value={interaction:{id:"prompt",title:"Review",threadId:owner.threadId,createdAt:Date.now(),expiresAt:Date.now()+3000,
    payload:{id:"a".repeat(32),kind:"type",site,label:"Search",text:"Public notes"}},
    submit:vi.fn().mockResolvedValue(undefined),cancel:vi.fn().mockResolvedValue(undefined)};
  render(<BrowserApproval {...value as PluginPendingInteractionProps}/>);
  return value;
}
it("shows exact proposed public text and responds only once",async()=>{
  const p=proposal();
  expect(screen.getByText("Public notes")).toBeTruthy();
  expect(screen.getByText(site)).toBeTruthy();
  press("Approve once");press("Approve once");
  expect(p.submit).toHaveBeenCalledOnce();
  expect(p.submit).toHaveBeenCalledWith(p.interaction.payload.id);
});
it("expires an unanswered proposal with no approval",async()=>{
  vi.useFakeTimers();
  const p=proposal();
  act(()=>vi.advanceTimersByTime(3000));
  expect(screen.queryByText("Approve once")).toBeNull();
  expect(screen.getByRole("alert")).toBeTruthy();
  press("Decline");expect(p.cancel).toHaveBeenCalledOnce();
  expect(p.submit).not.toHaveBeenCalled();
});
