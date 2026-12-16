import { useSyncExternalStore } from "react";
import { desktopChatTools, desktopShortcuts, historyLoading, phoneSpacing, threadMentionBadges, type DeviceToggle } from "@/lib/device-toggle";

function useDeviceToggle(toggle: DeviceToggle) {
  return useSyncExternalStore(toggle.subscribe, toggle.get, toggle.defaultValue);
}

export function useDesktopShortcuts() {
  return useDeviceToggle(desktopShortcuts);
}

export function useChatTools(touch: boolean) {
  return useDeviceToggle(touch ? phoneSpacing : desktopChatTools);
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

export function DeviceSettings() {
  return <div className="flex flex-col items-start">
    <DeviceSwitch toggle={desktopShortcuts} label="Compact desktop navigation" />
    <DeviceSwitch toggle={desktopChatTools} label="Chat tools in desktop composer" />
    <PhoneComposerSetting />
    <DeviceSwitch toggle={threadMentionBadges} label="Thread mention badges" />
    <DeviceSwitch toggle={historyLoading} label="Load older messages on scroll" />
  </div>;
}
