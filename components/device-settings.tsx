import { useState, useSyncExternalStore } from "react";
import { useSettings } from "@get-bb/plugin-sdk/app";
import { SidebarViewPicker } from "./sidebar-view";
import { useSidebarView } from "@/hooks/use-sidebar-view";
import { parseSettings } from "@/lib/settings";
import {
  botComposer, browserWide, composerActivity, desktopChatTools, desktopShortcuts, deviceLayout, sidebarView, focusTabs, historyLoading, layouts,
  phoneChatTools, phoneSpacing, returnBrief, workSoFar, threadMentionBadges, topicGuide, type DeviceLayout, type DeviceToggle,
} from "@/lib/device-toggle";
import { Icon } from "./ui/icon";

export function useDeviceToggle(toggle: DeviceToggle) {
  return useSyncExternalStore(toggle.subscribe, toggle.get, toggle.defaultValue);
}

export function useDesktopShortcuts() {
  return useDeviceToggle(desktopShortcuts);
}

export function useChatTools(touch: boolean) {
  return useDeviceToggle(touch ? phoneChatTools : desktopChatTools);
}

function DeviceSwitch({ toggle, label }: { toggle: DeviceToggle; label: string }) {
  const active = useDeviceToggle(toggle);
  return <label className="sp-phone-choice">
    <input type="checkbox" role="switch" checked={active}
      onChange={event => toggle.set(event.currentTarget.checked)} />
    {label}
  </label>;
}

export function PhoneComposerSetting() {
  return <DeviceSwitch toggle={phoneSpacing} label="Phone composer spacing" />;
}

const sizeNames = { adaptive: "Adaptive", comfortable: "Comfortable", compact: "Compact" };
const explanations = {
  adaptive: "Follows your shared row size and adjusts detail to the space available.",
  comfortable: "Keeps the second line for project and activity.",
  compact: "Fits more conversations by showing one line per chat.",
};

function LayoutSample({ layout, focus, projects }: { layout: DeviceLayout; focus: boolean; projects:boolean }) {
  return <div className="sp-layout-sample" aria-hidden data-size={layout} data-projects={projects||undefined}>
    <div><b>All</b>{focus ? <><span>Needs you <em>1</em></span><span>Activity</span></> :
      <><span>Attention</span><span>Archive</span></>}<Icon name="Settings" className="size-4" /></div>
    {projects && <div className="sp-sample-group"><Icon name="Folder"/><b>Northstar</b><Icon name="ChevronDown"/></div>}
    <div><span className="sp-sample-avatar">N</span>
      <span><b>{projects?"Release notes":"Checkout review"}</b><small>{projects?"Codex":"Northstar"}</small></span><span>3 ›</span></div>
    {focus && <div className="sp-sample-wait"><Icon name="CornerDownRight" className="size-3.5"/><b>Receipt copy</b><span>Needs you</span></div>}
    {projects ? <div className="sp-sample-group"><Icon name="Folder"/><b>Studio</b><Icon name="ChevronRight"/></div> :
      <div><span className="sp-sample-avatar">S</span>
        <span><b>Accessibility pass</b><small>Studio</small></span><span>3m</span></div>}
  </div>;
}

export function LayoutControls({ preview = false, changed }: { preview?:boolean; changed?:()=>void }) {
  const size = useSyncExternalStore(deviceLayout.subscribe, deviceLayout.get, deviceLayout.defaultValue);
  const focus = useDeviceToggle(focusTabs);
  const { values } = useSettings();
  const { projects, density, folderLayout } = parseSettings(values);
  const { grouping } = useSidebarView(projects);
  return <div className="sp-layout-config" data-preview={preview||undefined}>
    <div>
      <h3>Sidebar view</h3>
      <SidebarViewPicker shared={projects} onChange={changed}/>
      <h3>Row size</h3>
      <div className="sp-size-choices" role="group" aria-label="Row size on this device">
        {layouts.map(mode => <button key={mode} type="button" aria-pressed={size === mode}
          onClick={() => { changed?.(); deviceLayout.set(mode); }}>{sizeNames[mode]}</button>)}
      </div>
      <p aria-live="polite">{explanations[size]}</p>
    </div>
    {preview && <LayoutSample layout={size === "adaptive" ? density : size}
      focus={focus && folderLayout!=="rail"} projects={grouping==="channels"} />}
  </div>;
}

export function DeviceSettings() {
  const [reset, setReset] = useState(false);
  return <div className="sp-device-settings" onChange={() => setReset(false)}>
    <div data-sp-overview=""><LayoutControls preview changed={()=>setReset(false)}/></div>
    <div className="sp-device-sections">
      <details data-sp-options="navigation needs you and activity tabs folders compact desktop shortcuts sidebar">
        <summary><Icon name="Layers"/>Navigation<Icon name="ChevronDown"/></summary>
        <fieldset aria-label="Navigation">
          <DeviceSwitch toggle={focusTabs} label="Needs you and Activity tabs" />
          <small>Folders stay under View options. Turn this off to keep the original folder tabs.</small>
          <DeviceSwitch toggle={desktopShortcuts} label="Compact desktop navigation" />
        </fieldset>
      </details>
      <details data-sp-options="chat tools call and brief shortcuts in bot chats topic suggest a separate thread phone mobile desktop composer spacing">
        <summary><Icon name="MessageSquare"/>Chat tools<Icon name="ChevronDown"/></summary>
        <fieldset aria-label="Chat tools">
          <DeviceSwitch toggle={botComposer} label="Call and brief shortcuts in bot chats" />
          <DeviceSwitch toggle={topicGuide} label="Suggest a separate thread" />
          <small>In ordinary chats, compare your draft with the title and recent prompts on this device. Only you can send it elsewhere.</small>
          <DeviceSwitch toggle={phoneChatTools} label="Chat tools in phone composer" />
          <PhoneComposerSetting />
          <DeviceSwitch toggle={desktopChatTools} label="Chat tools in desktop composer" />
        </fieldset>
      </details>
      <details data-sp-options="project threads working activity reading history browser load older messages work so far above the desktop composer since your last visit thread mention badges on scroll open browser full width">
        <summary><Icon name="Clock"/>Reading and history<Icon name="ChevronDown"/></summary>
        <fieldset aria-label="Reading and history">
          <DeviceSwitch toggle={composerActivity} label="Thread activity above the composer" />
          <small>See project threads and their live status. Open All working to check other projects.</small>
          <DeviceSwitch toggle={workSoFar} label="Work so far above the desktop composer" />
          <small>Expand for the current step and source messages. Phones use Since your last visit and Recent activity.</small>
          <DeviceSwitch toggle={returnBrief} label="Since your last visit" />
          <small>Remember visit times on this device. Recent messages and saved recaps load only when you open the summary.</small>
          <DeviceSwitch toggle={threadMentionBadges} label="Thread mention badges" />
          <DeviceSwitch toggle={historyLoading} label="Load older messages on scroll" />
          <DeviceSwitch toggle={browserWide} label="Open Browser full width" />
          <small>Use the whole chat area for a single Browser pane. Back to chat keeps the page open.</small>
        </fieldset>
      </details>
    </div>
    <div className="sp-setup-actions" data-sp-overview="">
      <button type="button" onClick={() => {
        sidebarView.set(sidebarView.defaultValue());
        deviceLayout.set(deviceLayout.defaultValue());
        for (const t of [focusTabs, botComposer, topicGuide, desktopShortcuts, phoneChatTools, phoneSpacing, desktopChatTools,
          returnBrief, composerActivity, workSoFar, threadMentionBadges, historyLoading, browserWide]) t.set(t.defaultValue());
        setReset(true);
      }}>Reset this device</button>
      {reset && <span role="status">Device defaults restored.</span>}
    </div>
  </div>;
}
