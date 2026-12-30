// @vitest-environment jsdom
import { useRef } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { ChatProvider } from "../components/chat-context";
import { SidebarPeek } from "../components/thread-peek";
import { thread } from "./fixtures";

afterEach(()=>{cleanup();vi.useRealTimers();});

function setup() {
  vi.useFakeTimers();
  const click=vi.fn();
  const recap=vi.fn(async ({threadId,projectId}:{threadId:string;projectId:string})=>({
    threadId,projectId,summary:"Verified "+threadId,generatedAt:1,
  }));
  function List(){
    const list=useRef<HTMLDivElement>(null);
    return <ChatProvider><main/>
      <div ref={list} data-testid="list">
        <SidebarPeek list={list} threads={[thread("first"),thread("second")]}/>
        <button data-sp-peek="first" onClick={click}><span className="sp-location">Subtitle</span></button>
        <button data-sp-peek="second">Second</button>
      </div>
    </ChatProvider>;
  }
  renderSlot({component:List},{},{rpc:{visit_recap:x=>recap(x as Parameters<typeof recap>[0])}});
  return {click,recap,subtitle:screen.getByText("Subtitle")};
}
const tick=(n:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(n);});

it("waits for intent, closes on Escape or list scroll, and ignores a streaming pane's scroll",async()=>{
  const {subtitle,recap}=setup();
  fireEvent.pointerOver(subtitle);
  await tick(240);
  expect(recap).not.toHaveBeenCalled();
  await tick(300);
  expect(screen.getByText("Verified first")).toBeTruthy();
  fireEvent.scroll(screen.getByRole("main"));
  expect(screen.getByRole("tooltip")).toBeTruthy();
  fireEvent.pointerDown(window,{pointerId:2});
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.pointerOver(subtitle);
  await tick(490);
  fireEvent.keyDown(window,{key:"Escape"});
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.pointerOver(subtitle);
  await tick(490);
  fireEvent.scroll(screen.getByTestId("list"));
  expect(screen.queryByRole("tooltip")).toBeNull();
});
it("never shows an old chat while a second hover is pending",async()=>{
  const {subtitle}=setup();
  fireEvent.pointerOver(subtitle);
  await tick(500);
  fireEvent.pointerOver(screen.getByText("Second"));
  expect(screen.queryByText("Verified first")).toBeNull();
  await tick(500);
  expect(screen.getByText("Verified second")).toBeTruthy();
});
it("preserves taps and cancels a hold on movement, suppressing only the click that follows a long press",async()=>{
  const {subtitle,recap,click}=setup();
  function touch(type:string,x=10) {
    const event=new Event(type,{bubbles:true,cancelable:true});
    Object.assign(event,{pointerType:"touch",pointerId:1,isPrimary:true,clientX:x,clientY:10});
    fireEvent(subtitle,event);
  }
  touch("pointerdown");
  touch("pointerup");
  fireEvent.click(subtitle,{detail:1});
  expect(click).toHaveBeenCalledTimes(1);
  touch("pointerdown");
  touch("pointermove",35);
  await tick(520);
  expect(recap).not.toHaveBeenCalled();
  touch("pointerdown");
  await tick(520);
  touch("pointerup");
  fireEvent.click(subtitle,{detail:1});
  expect(screen.getByRole("tooltip")).toBeTruthy();
  expect(click).toHaveBeenCalledTimes(1);
  fireEvent.click(subtitle,{detail:0});
  expect(click).toHaveBeenCalledTimes(2);
});
