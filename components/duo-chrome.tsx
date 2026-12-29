import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  experimental_SidebarNavigationIcon as NavIcon, experimental_usePanelTabs as usePanelTabs,
  experimental_useSidebarNavigation as useNavigation, useBbNavigate,
} from "@get-bb/plugin-sdk/app";
import { compactUsage, watchSidebar } from "@/lib/duo-chrome";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { useMediaQuery } from "./ui/hooks/use-media-query";
import { Icon } from "./ui/icon";
import "./duo-chrome.css";

export function DuoChrome() {
  const touch=useMediaQuery("(pointer: coarse) and (max-width: 1100px)");
  return touch ? <TouchChrome/> : null;
}

function TouchChrome() {
  const marker=useRef<HTMLSpanElement>(null);
  const tablet=useMediaQuery("(min-width: 768px)");
  const {open}=usePanelTabs();
  useLayoutEffect(()=>{
    const header=marker.current?.closest("[data-thread-header-rows]")?.previousElementSibling;
    if(header?.matches("header") && typeof MutationObserver!=="undefined")return compactUsage(header);
  },[]);
  return <>
    <span hidden ref={marker}/>
    {tablet && open && <SidebarRail/>}
  </>;
}

function SidebarRail() {
  const marker=useRef<HTMLSpanElement>(null);
  const [expanded,expand]=useState(false);
  const [target,place]=useState<HTMLElement|null>(null);
  const scope=usePortalScopeProps();
  useLayoutEffect(()=>{
    if(!marker.current || expanded || typeof ResizeObserver==="undefined" || typeof MutationObserver==="undefined")return;
    return watchSidebar(marker.current,place);
  },[expanded]);
  return <>
    <span hidden ref={marker}/>
    {target && !expanded && createPortal(<div {...scope} data-bb-plugin-scope-superpowers="">
      <Shortcuts expand={()=>{
        expand(true);
        requestAnimationFrame(()=>target.querySelector<HTMLElement>(
          '[data-sidebar="content"] button:not(:disabled)')?.focus({preventScroll:true}));
      }}/>
    </div>,target)}
  </>;
}

function Shortcuts({expand}:{expand:()=>void}) {
  const nav=useNavigation();
  const route=useBbNavigate();
  const items=nav.items.filter(item=>item.isVisible && !item.isLoading && !item.isDisabled).slice(0,4);
  return <nav className="sp-chat-rail" aria-label="Compact sidebar">
    <button type="button" aria-label="Show chats" title="Show chats" onClick={expand}>
      <Icon name="MessageSquare"/>
    </button>
    <button type="button" aria-label="Projects" title="Projects" onClick={()=>route.toPluginPanel("project")}>
      <Icon name="Folder"/>
    </button>
    {items.map(item=><button key={item.id} type="button" title={item.label}
      aria-label={item.badge?item.label+", "+item.badge.label:item.label}
      onClick={()=>nav.actions.activate(item.id,{target:"current"})}>
      <NavIcon icon={item.icon}/>{item.badge && <i aria-hidden/>}
    </button>)}
  </nav>;
}
