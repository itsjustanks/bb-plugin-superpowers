// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { useThreadDrag } from "../hooks/use-thread-drag";
import { ChatProvider } from "../components/chat-context";
import { buildChats } from "../lib/model";
import { project, thread } from "./fixtures";

const host=vi.hoisted(()=>({get:vi.fn(),update:vi.fn(),success:vi.fn(),error:vi.fn()}));
vi.mock("sonner",()=>({toast:host}));
vi.mock("@get-bb/plugin-sdk/app",async(original)=>({
  ...await original<typeof import("@get-bb/plugin-sdk/app")>(),
  experimental_Icon:()=>null,useSdk:()=>({threads:host}),useSettings:()=>({values:{language:"English"}}),
}));
afterEach(()=>{cleanup();vi.clearAllMocks();});

function setup(){
  const a=thread("a",{title:"Timeline",isPinned:true,pinnedAt:10});
  const b=thread("b",{title:"Release",isPinned:true,pinnedAt:9});
  const c=thread("c",{title:"Assets"});
  const rows=buildChats([a,b,c], [project("proj_a","Demo")]);
  let drag:ReturnType<typeof useThreadDrag>;
  const order=vi.fn(),reveal=vi.fn();
  const live=[a,b,c].map(t=>({...t,visibility:"visible",archivedAt:null,deletedAt:null,environmentId:null}));
  host.get.mockImplementation(async({threadId})=>live.find(t=>t.id===threadId));
  host.update.mockImplementation(async({threadId,parentThreadId})=>Object.assign(live.find(t=>t.id===threadId)!,{parentThreadId}));
  function Holder(){
    drag=useThreadDrag({rows,bots:new Map(),enabled:true,tree:true,list:{current:null},order,reveal});
    return <>{drag.dialog}</>;
  }
  render(<ChatProvider><Holder/></ChatProvider>);
  const event=(dx:number,id:string,type="mousedown")=>({
    active:{id:"a",data:{current:{sortable:{index:0}}}},
    activatorEvent:new Event(type),over:id?{id,data:{current:{sortable:{index:1}}}}:null,delta:{x:dx,y:45},
  } as never);
  return {
    target:()=>drag.target,order,reveal,
    start:(keys=false)=>act(()=>{drag.dnd.onDragStart!(event(0,"a",keys?"keydown":"mousedown"));}),
    move:(dx=0,id="b")=>act(()=>{drag.dnd.onDragMove!(event(dx,id));}),
    end:(dx=0,id="b")=>act(()=>{drag.dnd.onDragEnd!(event(dx,id));}),
  };
}

describe("sidebar drag",()=>{
  it("keeps the standard reorder and never opens a review outside the list",()=>{
    const d=setup();
    d.start(); d.move(); d.end();
    expect(d.order).toHaveBeenCalledWith("a","b","after");
    d.start(); d.move(55); d.end(55,"");
    expect(d.order).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(host.get).not.toHaveBeenCalled();
  });
  it("requires the highlighted parent to match the actual drop",()=>{
    const d=setup();
    d.start(); d.move(50); expect(d.target()).toBe("b"); d.end(50,"c");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(d.order).not.toHaveBeenCalled();
    expect(host.update).not.toHaveBeenCalled();
  });
  it("does not sort when a drop drifts off the highlighted nesting intent",()=>{
    const d=setup();
    d.start(); d.move(39); expect(d.target()).toBe("b"); d.end(34);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(d.order).not.toHaveBeenCalled();
    expect(host.update).not.toHaveBeenCalled();
  });
  it("keeps a cancelled keyboard move free of pin and parent writes",()=>{
    const d=setup();
    d.start(true); d.move();
    fireEvent.keyDown(window,{key:"ArrowRight"});
    expect(d.target()).toBe("b");
    fireEvent.keyDown(window,{key:"ArrowLeft"});
    expect(d.target()).toBeUndefined();
    fireEvent.keyDown(window,{key:"ArrowRight"});
    d.end();
    expect(screen.getByRole("dialog").textContent).toContain("notify");
    fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
    expect(host.update).not.toHaveBeenCalled();
    expect(d.order).not.toHaveBeenCalled();
  });
  it("moves once on confirm, reveals the new parent and allows guarded undo",async()=>{
    const d=setup();
    d.start();d.move(70);d.end(70);
    expect(screen.getByRole("dialog").textContent).toContain("Release");
    expect(host.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Move chat"}));
    await waitFor(()=>expect(d.reveal).toHaveBeenCalledWith("b"));
    expect(host.update).toHaveBeenCalledWith({threadId:"a",parentThreadId:"b"});
    expect(d.order).not.toHaveBeenCalled();
    host.success.mock.calls[0]![1].action.onClick();
    await waitFor(()=>expect(host.update).toHaveBeenLastCalledWith({threadId:"a",parentThreadId:null,sectionId:null}));
    expect(host.update).toHaveBeenCalledTimes(2);
  });
});
