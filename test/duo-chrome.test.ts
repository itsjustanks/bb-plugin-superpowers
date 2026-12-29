// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { scrollEdges } from "../lib/scroll-edges";
import { compactUsage, watchSidebar, watchProjectInset } from "../lib/duo-chrome";

afterEach(()=>{
  document.body.replaceChildren();
  document.documentElement.style.fontSize="";
  vi.unstubAllGlobals();
});

it("only abbreviates the known Compact control and keeps the original button and usage",async()=>{
  const header=document.createElement("header");
  header.innerHTML='<div data-thread-header-workflow-actions><div data-bb-plugin="auto-compact-guarded">'+
    '<button aria-label="Compact this thread now" style="font-size:1rem"><svg></svg>Compact<span>67%</span></button></div></div>';
  const button=header.querySelector("button")!;
  const span=header.querySelector("span")!;
  const click=vi.fn();
  button.addEventListener("click",click);
  const stop=compactUsage(header);
  expect(button.style.minHeight).toBe("44px");
  expect(button.style.fontSize).toBe("0px");
  expect(span.style.fontSize).not.toBe("");
  expect(click).not.toHaveBeenCalled();
  button.click();
  expect(click).toHaveBeenCalledOnce();
  button.disabled=true;
  await Promise.resolve();
  expect(button.style.fontSize).toBe("1rem");
  span.textContent="Running";
  button.disabled=false;
  await Promise.resolve();
  expect(button.style.fontSize).toBe("1rem");
  span.textContent="71%";
  await Promise.resolve();
  expect(button.style.minWidth).toBe("44px");
  stop();
  expect(button.style.fontSize).toBe("1rem");
  expect(span.style.fontSize).toBe("");
  expect(button.textContent).toBe("Compact71%");
});

function shell(){
  document.documentElement.style.fontSize="16px";
  document.body.innerHTML=`<div data-app-shell>
    <div data-variant="sidebar" data-side="left" data-state="expanded">
      <div data-sidebar="gap" style="--sidebar-width:320px"></div>
      <div data-sidebar="panel"><div data-sidebar="sidebar">
        <div data-bb-plugin="superpowers"><button class="superpowers"></button></div>
      </div></div>
    </div>
    <div data-panel-group>
      <div data-panel-id="thread-detail-timeline-panel"><div data-split-pane-id><span></span></div></div>
      <div data-panel-id="thread-detail-secondary-panel"></div>
    </div></div>`;
  let frame:FrameRequestCallback|undefined;
  let resize:()=>void;
  vi.stubGlobal("ResizeObserver",class{
    constructor(cb:()=>void){resize=cb;}
    observe(){} disconnect(){}
  });
  vi.stubGlobal("requestAnimationFrame",(cb:FrameRequestCallback)=>{frame=cb;return 1;});
  vi.stubGlobal("cancelAnimationFrame",()=>{frame=undefined;});
  const get=(selector:string)=>document.querySelector<HTMLElement>(selector)!;
  const group=get("[data-panel-group]"),timeline=get("[data-panel-id]"),right=timeline.nextElementSibling as HTMLElement;
  const gap=get('[data-sidebar="gap"]'),panel=get('[data-sidebar="panel"]'),body=get('[data-sidebar="sidebar"]');
  let width=820;
  const free=()=>width-(gap.style.width?56:320);
  for(const el of [timeline,group,gap,right]){
    const measure=()=>el===gap?width-free():el===group?free():free()/2;
    Object.defineProperty(el,"clientWidth",{get:measure});
    vi.spyOn(el,"getBoundingClientRect").mockImplementation(()=>new DOMRect(0,0,measure(),600));
  }
  const changed=vi.fn();
  const start=()=>watchSidebar(get("span"),changed);
  function tick(w=width){width=w;resize();const cb=frame;frame=undefined;cb?.(0);}
  return {timeline,right,panel,gap,body,changed,start,tick};
}

it("keeps the rail stable after reflow, restores BB widths on close and releases on unmount",()=>{
  const {panel,gap,body,right,start,changed,tick}=shell();
  const stop=start();
  tick();tick();
  expect(changed).toHaveBeenCalledExactlyOnceWith(panel);
  expect(body.inert).toBe(true);
  expect(gap.style.width).toBe("56px");
  expect(gap.style.getPropertyValue("--sidebar-width")).toBe("320px");
  right.hidden=true;
  tick();
  expect(changed).toHaveBeenLastCalledWith(null);
  expect(body.inert).toBe(false);
  expect(body.style.visibility).toBe("");
  expect(gap.style.width).toBe("");
  right.hidden=false;
  tick(1100);
  expect(changed).toHaveBeenCalledTimes(2);
  tick(820);
  expect(changed).toHaveBeenCalledTimes(3);
  stop?.();
  expect(panel.style.width).toBe("");
  expect(body.style.width).toBe("");
  expect(body.inert).toBe(false);
});

it("does not steal sidebar focus or modify a split view, a collapsed sidebar or other plugins",()=>{
  const {body,timeline,panel,start,tick,changed}=shell();
  const button=body.querySelector("button")!;
  button.focus();
  const stop=start();
  tick();
  button.blur();
  const split=document.createElement("div");
  split.dataset.splitPaneId="second";
  timeline.append(split);
  tick();
  split.remove();
  panel.parentElement!.dataset.state="collapsed";
  tick();
  expect(changed).not.toHaveBeenCalled();
  stop?.();
  panel.parentElement!.dataset.state="expanded";
  button.className="";
  expect(start()).toBeUndefined();
  expect(body.style.visibility).toBe("");
});

it.each(["tabs","page"])("shows %s edge hints only where content remains",kind=>{
  const el=document.createElement("div");
  if(kind==="tabs")el.className="sp-project-strip";
  const size=kind==="tabs"?"Width":"Height";
  const offset=kind==="tabs"?"scrollLeft":"scrollTop";
  let extent=240;
  Object.defineProperty(el,"client"+size,{value:120});
  Object.defineProperty(el,"scroll"+size,{get:()=>extent});
  const edges=()=>[el.hasAttribute("data-sp-before"),el.hasAttribute("data-sp-after")];
  const move=(x:number)=>{el[offset]=x;el.dispatchEvent(new Event("scroll"));};
  const release=scrollEdges(el);
  expect(edges()).toEqual([false,true]);
  move(50);
  expect(edges()).toEqual([true,true]);
  move(120);
  expect(edges()).toEqual([true,false]);
  extent=120;
  move(0);
  expect(edges()).toEqual([false,false]);
  release?.();
  extent=240;
  move(45);
  expect(edges()).toEqual([false,false]);
});

it("keeps an expanded touch sidebar usable without reserving phone drawer space",async()=>{
  document.body.innerHTML='<div data-app-shell><div data-side="left" data-state="expanded" data-variant="sidebar">'+
    '<div data-sidebar="gap"></div><div data-sidebar="panel"></div></div><span></span></div>';
  const media=Object.assign(new EventTarget(),{matches:true});
  vi.stubGlobal("matchMedia",()=>media);
  let resize!:()=>void;
  vi.stubGlobal("ResizeObserver",class{constructor(fn:()=>void){resize=fn;}observe(){}disconnect(){}});
  const gap=document.querySelector<HTMLElement>('[data-sidebar="gap"]')!;
  const panel=document.querySelector<HTMLElement>('[data-sidebar="panel"]')!;
  Object.defineProperty(panel,"clientWidth",{value:280});
  let width=280;
  vi.spyOn(gap,"getBoundingClientRect").mockImplementation(()=>new DOMRect(0,0,width,640));
  const place=vi.fn();
  const stop=watchProjectInset(document.querySelector("span")!,place);
  expect(place).toHaveBeenLastCalledWith(280);
  width=312;resize();
  expect(place).toHaveBeenLastCalledWith(312);
  media.matches=false;
  media.dispatchEvent(new Event("change"));
  expect(place).toHaveBeenLastCalledWith(0);
  media.matches=true;
  gap.parentElement!.dataset.state="collapsed";
  await Promise.resolve();
  expect(place).toHaveBeenLastCalledWith(0);
  stop!();
  place.mockClear();
  window.dispatchEvent(new Event("resize"));
  expect(place).not.toHaveBeenCalled();
  expect(panel.getAttribute("style")).toBeNull();
});
