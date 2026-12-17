// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { BotCallbacks, CallbackControls } from "../components/bot-callbacks";
import { Voicemail } from "../components/voicemail";
import { refreshCallbacks } from "../hooks/use-bot-callbacks";
import type { CallbackCommand, CallbackSummary } from "../lib/callback-contract";

const wire=vi.hoisted(()=>({play:vi.fn(), voice:vi.fn(), navigate:vi.fn()}));
vi.mock("@get-bb/plugin-sdk/app",()=>({
  useRealtimeConnectionState:()=>"connected", useRealtime:()=>{},
  useBbNavigate:()=>({toThread:wire.navigate}),
}));
vi.mock("../lib/bot-audio",()=>({playVoice:wire.play,localVoice:wire.voice}));
vi.mock("../components/ui/dialog",()=>{
  const wrapper=({children}:{children:ReactNode})=><div>{children}</div>;
  return {Dialog:wrapper,DialogContent:wrapper,DialogDescription:wrapper,DialogTitle:wrapper};
});
const target = {id:"thr_bird",environmentId:null,providerId:"provider",projectId:"proj_bird"};
const item: CallbackSummary = {
  id:"b".repeat(32),threadId:target.id,name:"Bird",notify:false,state:"incoming",
  time:86400000,remainingMs:30_000,messageSeq:33,
};
const note="The report is ready.";
const ok=(data:unknown)=>Response.json(data);
function endpoint(run:(input:CallbackCommand)=>Response|Promise<Response>) {
  const calls:CallbackCommand[]=[];
  vi.stubGlobal("fetch",async (path:string,init:RequestInit)=>{
    expect(path).toBe("/api/v1/plugins/superpowers/http/bot-callbacks");
    expect(init).toMatchObject({credentials:"same-origin",redirect:"error",cache:"no-store",method:"POST"});
    const input=JSON.parse(String(init.body));
    calls.push(input);
    return run(input);
  });
  return calls;
}
const button=(name:string)=>screen.getByRole("button",{name});
beforeEach(()=>{
  vi.resetAllMocks();
  wire.voice.mockReturnValue({localService:true});
  wire.play.mockResolvedValue(true);
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});

describe("bot callback controls",()=>{
  it("keeps notification opt-in and closes after ack even if realtime arrives first",async()=>{
    const end=vi.fn(),detach=vi.fn();
    const props={end,detach,offer:true,sentSeq:20,target,open:vi.fn()};
    let resolve!: (response:Response)=>void;
    const response=new Promise<Response>(r=>{resolve=r;});
    const calls=endpoint(input=>input.action==="current" ? ok({turnId:"turn-a", startSeq:21}) : response);
    const ui=render(<CallbackControls {...props} items={[]}/>);
    const request=await screen.findByRole("button",{name:"Call me when done"});
    fireEvent.click(request);
    fireEvent.click(request);
    expect(calls).toEqual([{action:"current",target,sentSeq:20},
      {action:"arm",target,sentSeq:20,turnId:"turn-a",startSeq:21,notify:false}]);
    ui.rerender(<CallbackControls {...props} items={[{...item,state:"waiting"}]}/>);
    expect(end).not.toHaveBeenCalled();
    await act(async()=>resolve(ok({id:item.id})));
    expect(detach).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
  });
  it("uses the new bot's marker on change and allows a deliberate device alert",async()=>{
    const other={...target,id:"thr_other"};
    const props={end:vi.fn(),detach:vi.fn(),offer:true,sentSeq:null,target,open:vi.fn(),items:[]};
    const calls=endpoint(input=>input.action==="current" ?
      ok({turnId:input.target.id+"-turn",startSeq:21}) : ok({id:item.id}));
    const ui=render(<CallbackControls {...props}/>);
    await screen.findByText("Call me when done");
    ui.rerender(<CallbackControls {...props} target={other}/>);
    await screen.findByText("Call me when done");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button("Call me when done"));
    await waitFor(()=>expect(props.end).toHaveBeenCalledTimes(1));
    expect(calls.at(-1)).toEqual({action:"arm",target:other,sentSeq:null,turnId:"thr_other-turn",startSeq:21,notify:true});
  });

  it("leaves a failed voice handoff in the chat instead of waiting for the aborted audio job",async()=>{
    const failed=vi.fn();
    const end=vi.fn();
    const calls=endpoint(input=>input.action==="current" ? ok({turnId:"a",startSeq:22}) :
      new Response(null,{status:409}));
    render(<CallbackControls items={[]} target={target} sentSeq={21} offer
      detach={()=>failed} open={vi.fn()} end={end}/>);
    fireEvent.click(await screen.findByText("Call me when done"));
    await waitFor(()=>expect(failed).toHaveBeenCalledTimes(1));
    expect(end).not.toHaveBeenCalled();
    expect(calls.map(c=>c.action)).toEqual(["current","arm"]);
  });

  it("ringing never plays or loads the reply, a missed reply opens silently",async()=>{
    let current = item;
    const calls=endpoint(input=>{
      if(input.action==="list") return ok({items:[current]});
      if(input.action==="later") {current={...item,state:"missed",remainingMs:0};return new Response(null,{status:204});}
      return ok({id:item.id,note});
    });
    render(<BotCallbacks/>);
    fireEvent.click(await screen.findByText("Voicemail"));
    await waitFor(()=>expect(screen.queryByText("Answer")).toBeNull());
    expect(calls.some(x=>x.action==="read")).toBe(false);
    render(<Voicemail item={current} end={vi.fn()} restore={vi.fn()}/>);
    await screen.findByText(note);
    expect(wire.play).not.toHaveBeenCalled();
    fireEvent.click(button("Play"));
    await waitFor(()=>expect(wire.play).toHaveBeenCalledWith(note,expect.any(AbortSignal)));
    fireEvent.click(button("Open chat"));
    expect(wire.navigate).toHaveBeenCalledWith(target.id,{messageSeq:33});
  });

  it("answers once, stops when hidden, and never resumes audio on return",async()=>{
    let current = item;
    const visible=vi.spyOn(document,"hidden","get").mockReturnValue(false);
    wire.play.mockReturnValue(new Promise(()=>{}));
    endpoint(input=>{
      if(input.action==="list") return ok({items:[current]});
      current={...item,state:"read",remainingMs:0};return ok({id:item.id,note});
    });
    render(<BotCallbacks/>);
    fireEvent.click(await screen.findByText("Answer"));
    await screen.findByText("Playing reply");
    const signal=wire.play.mock.calls[0]![1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    visible.mockReturnValue(true);
    await act(async()=>{document.dispatchEvent(new Event("visibilitychange"));});
    expect(signal.aborted).toBe(true);
    visible.mockReturnValue(false);
    await act(async()=>{document.dispatchEvent(new Event("visibilitychange"));});
    expect(wire.play).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(note)).toBeNull();
  });

  it("keeps the notes readable when no local voice is available",async()=>{
    wire.voice.mockReturnValue(undefined);
    endpoint(()=>ok({id:item.id,note}));
    render(<Voicemail item={item} listen end={vi.fn()} restore={vi.fn()}/>);
    await screen.findByText(note);
    expect(wire.play).not.toHaveBeenCalled();
    expect(screen.queryByText("Play")).toBeNull();
    expect(screen.getByText(/No local voice/)).toBeTruthy();
  });

  it("never speaks a late response after close or a response with the wrong id",async()=>{
    let release!: (response:Response)=>void;
    endpoint(()=>new Promise(r=>{release=r;}));
    const view=render(<Voicemail item={item} listen end={vi.fn()} restore={vi.fn()}/>);
    view.unmount();
    await act(async()=>release(ok({id:item.id,note})));
    expect(wire.play).not.toHaveBeenCalled();
    endpoint(()=>ok({id:"different",note}));
    render(<Voicemail item={item} listen end={vi.fn()} restore={vi.fn()}/>);
    await screen.findByText(/Couldn’t load/);
    expect(wire.play).not.toHaveBeenCalled();
    expect(screen.queryByText(note)).toBeNull();
  });

  it("refreshes an incoming banner on expiry and retries a transient startup failure",async()=>{
    vi.useFakeTimers();
    let n=0;
    const calls=endpoint(()=>{
      n++;
      return n===1 ? new Response(null,{status:503}) :
        ok({items:[n===2 ? item : {...item,state:"missed",remainingMs:0}]});
    });
    render(<BotCallbacks/>);
    await act(async()=>vi.advanceTimersByTimeAsync(0));
    await act(async()=>vi.advanceTimersByTimeAsync(15_000));
    expect(screen.queryByText("Answer")).toBeTruthy();
    await act(async()=>vi.advanceTimersByTimeAsync(30_050));
    expect(screen.queryByText("Answer")).toBeNull();
    expect(calls).toHaveLength(3);
    await act(async()=>{refreshCallbacks();});
    expect(calls.every(c=>c.action==="list")).toBe(true);
  });
});
