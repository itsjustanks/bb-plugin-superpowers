import { useState, useSyncExternalStore } from "react";
import { useSettings } from "@get-bb/plugin-sdk/app";
import { parseSettings } from "@/lib/settings";
import {
  botComposer, browserWide, desktopChatTools, desktopShortcuts, deviceLayout, focusTabs, historyLoading, layouts,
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

function LayoutSample({ layout, focus }: { layout: DeviceLayout; focus: boolean }) {
  return <div className="sp-layout-sample" aria-hidden data-size={layout}>
    <div><b>All</b>{focus ? <><span>Needs you <em>1</em></span><span>Activity</span></> :
      <><span>Attention</span><span>Archive</span></>}<Icon name="Settings" className="size-4" /></div>
    <div><span className="sp-sample-avatar">N</span>
      <span><b>Checkout review</b><small>Northstar</small></span><span>3 ›</span></div>
    {focus && <div className="sp-sample-wait"><span>↳</span><b>Receipt copy</b><span>Needs you</span></div>}
    <div><span className="sp-sample-avatar">S</span>
      <span><b>Accessibility pass</b><small>Studio</small></span><span>3m</span></div>
  </div>;
}

export function DeviceSettings() {
  const size = useSyncExternalStore(deviceLayout.subscribe, deviceLayout.get, deviceLayout.defaultValue);
  const focus = useDeviceToggle(focusTabs);
  const { values } = useSettings();
  const [reset, setReset] = useState(false);
  return <div className="sp-device-settings" onChange={() => setReset(false)}>
    <div className="sp-size-choices" role="group" aria-label="Row size on this device">
      {layouts.map(mode => <button key={mode} type="button" aria-pressed={size === mode}
        onClick={() => { setReset(false); deviceLayout.set(mode); }}>{sizeNames[mode]}</button>)}
    </div>
    <LayoutSample layout={size === "adaptive" ? parseSettings(values).density : size} focus={focus} />
    <p aria-live="polite">{explanations[size]}</p>
    <fieldset><legend>Sidebar</legend>
      <DeviceSwitch toggle={focusTabs} label="Needs you and Activity tabs" />
      <small>Folders stay under View options. Turn this off to keep the original folder tabs.</small>
      <DeviceSwitch toggle={desktopShortcuts} label="Compact desktop navigation" />
    </fieldset>
    <fieldset><legend>Chat tools</legend>
      <DeviceSwitch toggle={botComposer} label="Call and brief shortcuts in bot chats" />
      <DeviceSwitch toggle={topicGuide} label="Suggest a separate thread" />
      <small>In ordinary chats, compare your draft with the title and recent prompts on this device. Only you can send it elsewhere.</small>
      <DeviceSwitch toggle={phoneChatTools} label="Chat tools in phone composer" />
      <PhoneComposerSetting />
      <DeviceSwitch toggle={desktopChatTools} label="Chat tools in desktop composer" />
      <DeviceSwitch toggle={workSoFar} label="Work so far above the desktop composer" />
      <small>Expand for the current step and source messages. Phones use Since your last visit and Recent activity.</small>
      <DeviceSwitch toggle={returnBrief} label="Since your last visit" />
      <small>Remember visit times on this device. Recent messages and saved recaps load only when you open the summary.</small>
      <DeviceSwitch toggle={threadMentionBadges} label="Thread mention badges" />
      <DeviceSwitch toggle={historyLoading} label="Load older messages on scroll" />
      <DeviceSwitch toggle={browserWide} label="Open Browser full width" />
      <small>Use the whole chat area for a single Browser pane. Back to chat keeps the page open.</small>
    </fieldset>
    <div className="sp-setup-actions">
      <button type="button" onClick={() => {
        deviceLayout.set(deviceLayout.defaultValue());
        for (const t of [focusTabs, botComposer, topicGuide, desktopShortcuts, phoneChatTools, phoneSpacing, desktopChatTools,
          returnBrief, workSoFar, threadMentionBadges, historyLoading, browserWide]) t.set(t.defaultValue());
        setReset(true);
      }}>Reset this device</button>
      {reset && <span role="status">Device defaults restored.</span>}
    </div>
  </div>;
}
