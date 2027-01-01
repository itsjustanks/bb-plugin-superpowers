import { useCallback, useEffect, useRef, useState, type TouchEvent as ReactTouch } from "react";

// A quick, intentional drag from the middle of a row reveals actions.
// The screen edge, vertical scroll, long press and drag handles belong to BB.
export function useRowSwipe(id:string, disabled:boolean) {
  const [shown,setShown]=useState<string>();
  const open=shown===id && !disabled;
  const cancel=useRef<()=>void>(undefined);
  const close=useCallback(()=>setShown(undefined),[]);
  useEffect(()=>{
    close();
    return ()=>cancel.current?.();
  },[id,disabled,close]);

  function start(e:ReactTouch<HTMLElement>) {
    if (disabled || open || e.defaultPrevented || e.touches.length!==1) return;
    const target=e.target as Element;
    const anchor=target.closest<HTMLElement>("[data-chat-anchor]");
    if (!anchor || target.closest("button,input,.sp-row-grip") || !e.currentTarget.contains(anchor)) return;
    const finger=e.touches[0]!;
    const x=finger.clientX, y=finger.clientY, start=performance.now();
    if (x<24 || x>window.innerWidth-20) return;
    const root=e.currentTarget;
    let distance=0, locked=false;
    const controller=new AbortController();
    const options={capture:true,signal:controller.signal};
    function stop() {
      controller.abort();
      root.removeAttribute("data-swiping");
      root.style.removeProperty("--sp-reveal");
      cancel.current=undefined;
    }
    function move(event:TouchEvent) {
      const point=event.touches[0];
      if (event.touches.length!==1 || !point || point.identifier!==finger.identifier || !root.isConnected) return stop();
      const dx=x-point.clientX, dy=Math.abs(y-point.clientY);
      if (!locked) {
        if (dy>9 || dx < -6 || performance.now()-start>240) return stop();
        if (dx<12 || dx<dy*1.6) return;
        locked=true;
        root.setAttribute("data-swiping","");
      }
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      distance=Math.max(0,dx);
      root.style.setProperty("--sp-reveal",Math.min(distance,128)+"px");
    }
    function end(event:TouchEvent) {
      stop();
      if (!locked || event.touches.length) return;
      if (event.cancelable) event.preventDefault();
      if (distance>=42 && root.isConnected) setShown(id);
      // WebKit may synthesize a click on release. Only a new press can
      // activate a revealed control, including after a short aborted swipe.
      const guard=new AbortController();
      const opts={capture:true,signal:guard.signal};
      const clear=()=>guard.abort();
      root.addEventListener("click",ev=>{
        if (ev instanceof MouseEvent && ev.detail===0) return;
        ev.preventDefault();ev.stopImmediatePropagation();clear();
      },opts);
      root.addEventListener("pointerdown",clear,opts);
      window.setTimeout(clear,450);
    }
    cancel.current?.();
    cancel.current=stop;
    window.addEventListener("touchmove",move,{...options,passive:false});
    window.addEventListener("touchend",end,{...options,passive:false});
    window.addEventListener("touchcancel",stop,options);
    window.addEventListener("touchstart",stop,options);
    window.addEventListener("blur",stop,{signal:controller.signal});
    window.addEventListener("contextmenu",stop,options);
  }
  return {open,close,bind:{"data-swipe-open":open || undefined, onTouchStartCapture:start}};
}
