// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { ExperimentalSidebarNavigationItem } from "@get-bb/plugin-sdk/app";
import { mountPhoneSpacing } from "../components/phone-spacing";
import app from "../app";

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage", {key:null}));
});

const items: ExperimentalSidebarNavigationItem[] = Array.from({length: 10}, (_, i) => ({
  id:"nav-"+i, label:i===0 ? "New chat" : "Action "+i,
  icon:{kind:"host", name:i===0 ? "new-thread" : "search"},
  action:i===0 ? {kind:"new-thread"} : {kind:"open-plugin-panel", pluginId:"test", panelId:String(i)},
  isVisible:i<6,isLoading:i===3,isDisabled:i===4,badge:null,shortcut:null,pluginId:null,
}));

async function setup(phone=true,home=true) {
  const loaded = await loadPluginApp(app);
  return renderSlot(loaded.experimentalSidebarNavigations[0]!, {
    placement:"list", isCompactViewport:phone, experimental_Original:()=><div>Wide navigation</div>,
  }, { sidebarNavigation:{items, isHomeActive:home} });
}
describe("BB phone layout",()=>{
  it("delegates wide screens to the original navigation",async()=>{
    await setup(false);
    expect(screen.getByText("Wide navigation")).toBeTruthy();
    expect(screen.queryByRole("button",{name:"All destinations"})).toBeNull();
  });
  it("can switch a desktop to one row without changing touch preferences or split navigation", async () => {
    const v = await setup(false);
    const appSlots = await loadPluginApp(app);
    const section = appSlots.settingsSections.find(s => s.id === "phone-spacing")!;
    renderSlot(section, {});
    const control = screen.getByRole("switch", {name: "Compact desktop navigation"});
    expect((control as HTMLInputElement).checked).toBe(false);
    fireEvent.click(control);
    expect(localStorage.getItem("superpowers/desktop-shortcuts")).toBe("on");
    expect(localStorage.getItem("superpowers/phone-composer")).toBeNull();
    expect(screen.queryByText("Wide navigation")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "New chat"}), {metaKey:true});
    expect(v.inspection.sidebarNavigationCalls).toEqual([{method:"activate", itemId:"nav-0", target:"split"}]);
    fireEvent.click(screen.getByRole("button", {name: "All destinations"}));
    fireEvent.change(screen.getByRole("searchbox"), {target:{value:"action 9"}});
    fireEvent.keyDown(screen.getByRole("searchbox"), {key:"Enter"});
    expect(v.inspection.sidebarNavigationCalls[1]).toMatchObject({method:"activate", itemId:"nav-9", target:"current"});
    fireEvent.click(control);
    expect(screen.getByText("Wide navigation")).toBeTruthy();
    expect(screen.queryByRole("button", {name:"All destinations"})).toBeNull();
  });
  it("respects a saved desktop choice and never makes touch depend on that choice", async () => {
    const key = "superpowers/desktop-shortcuts";
    localStorage.setItem(key, "on");
    const v = await setup(false);
    expect(screen.getByRole("navigation", {name:"Shortcuts"}).hasAttribute("data-desktop")).toBe(true);
    localStorage.removeItem(key);
    fireEvent(window, new StorageEvent("storage", {key}));
    expect(screen.getByText("Wide navigation")).toBeTruthy();
    v.unmount();
    await setup(true);
    expect(screen.getByRole("navigation", {name:"Shortcuts"}).hasAttribute("data-desktop")).toBe(false);
  });
  it("keeps one shortcut line and can reach other BB panels",async()=>{
    const v = await setup();
    expect(screen.getAllByRole("button")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button",{name:"Action 3"}));
    expect(v.inspection.sidebarNavigationCalls).toEqual([]);
    fireEvent.click(screen.getByRole("button",{name:"All destinations"}));
    const search=screen.getByRole("searchbox");
    fireEvent.change(search,{target:{value:"action 8"}});
    fireEvent.click(screen.getByRole("button",{name:"Action 8"}));
    expect(v.inspection.sidebarNavigationCalls).toMatchObject([{method:"activate",itemId:"nav-8",target:"current"}]);
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"New chat"}),{metaKey:true});
    expect(v.inspection.sidebarNavigationCalls[1]).toMatchObject({method:"activate",itemId:"nav-0",target:"split"});
  });
  it("keeps focus within filtered shortcuts and accepts one deliberate keyboard activation",async()=>{
    const v=await setup();
    fireEvent.click(screen.getByRole("button",{name:"All destinations"}));
    const search=screen.getByRole("searchbox");
    const key=(el:Element,key:string,extra={})=>fireEvent.keyDown(el,{key,...extra});
    const filter=(value:string)=>fireEvent.change(search,{target:{value}});
    filter("action 4");
    key(search,"Enter");
    expect(v.inspection.sidebarNavigationCalls).toHaveLength(0);
    key(search,"Escape");
    expect((search as HTMLInputElement).value).toBe("");
    filter("8 action");
    key(search,"ArrowDown");
    const row=screen.getByRole("button",{name:"Action 8"});
    expect(document.activeElement).toBe(row);
    key(row,"ArrowUp");
    expect(document.activeElement).toBe(search);
    key(search,"Enter",{isComposing:true});
    expect(v.inspection.sidebarNavigationCalls).toHaveLength(0);
    key(search,"Enter",{ctrlKey:true});
    expect(v.inspection.sidebarNavigationCalls).toMatchObject([{method:"activate",itemId:"nav-8",target:"split"}]);
  });
  it("keeps the way back to chats and BB's customization entry",async()=>{
    const v = await setup(true,false);
    fireEvent.click(screen.getByRole("button",{name:"Back to chats"}));
    fireEvent.click(screen.getByRole("button",{name:"All destinations"}));
    fireEvent.click(screen.getByRole("button",{name:"Customize"}));
    expect(v.inspection.sidebarNavigationCalls.map(c=>c.method)).toEqual(["goHome","openCustomize"]);
  });
  it("lets this device opt out without changing zoom, send or voice controls",async()=>{
    const controller=new AbortController();
    const original=document.documentElement.style.fontSize;
    const css=()=>document.querySelector('style[data-superpowers="phone-composer"]');
    try {
      document.documentElement.style.fontSize="85%";
      mountPhoneSpacing({signal:controller.signal});
      expect(css()?.textContent).toContain('data-bb-plugin="bb--composer"');
      expect(css()?.textContent).toContain(':not([data-promptbox-voice-active])');
      await setup();
      fireEvent.click(screen.getByRole("button",{name:"All destinations"}));
      const control=screen.getByRole("switch",{name:"Phone composer spacing"});
      fireEvent.click(control);
      expect(css()).toBeNull();
      expect(localStorage.getItem("superpowers/phone-composer")).toBe("off");
      fireEvent.click(control);
      expect(css()).toBeTruthy();
      expect(document.documentElement.style.fontSize).toBe("85%");
    } finally {
      controller.abort();
      document.documentElement.style.fontSize=original;
    }
    expect(css()).toBeNull();
  });
});
