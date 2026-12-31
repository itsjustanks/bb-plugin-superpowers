import { readStored, writeStored } from "./storage";

// Settings, the sidebar and the composer have separate React roots. Notify
// this window immediately and let storage events keep other windows in sync.
function devicePreference<T extends boolean | string>(name: string, initial: T, parse: (raw: string) => T | undefined) {
  const key = "superpowers/" + name;
  const changed = "superpowers:" + name;
  let temporary: T | undefined;
  const get = () => temporary ?? readStored(key, parse, initial);
  const set = (enabled: T) => {
    writeStored(key, typeof enabled === "string" ? enabled : enabled ? "on" : "off");
    // A private window may deny writes. Keep that choice for this session.
    temporary = undefined;
    if (get() !== enabled) temporary = enabled;
    window.dispatchEvent(new Event(changed));
  };
  const subscribe = (refresh: () => void) => {
    const sync = (event: StorageEvent) => {
      if (event.key !== null && event.key !== key) return;
      temporary = undefined;
      refresh();
    };
    window.addEventListener(changed, refresh);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(changed, refresh);
      window.removeEventListener("storage", sync);
    };
  };
  return { get, set, subscribe, defaultValue: () => initial };
}

function deviceToggle(name: string, initial: boolean) {
  return devicePreference(name, initial, raw =>
    raw === "on" ? true : raw === "off" ? false : undefined);
}

export const layouts = ["adaptive", "comfortable", "compact"] as const;
export type DeviceLayout = typeof layouts[number];
export const deviceLayout = devicePreference<DeviceLayout>("layout", "adaptive",
  raw => layouts.find(layout => layout === raw));
// A view is local to one browser. Keep BB's project setting (and the folders
// derived from it) intact, even when the shared layout is headers or folders.
export type SidebarView = "default" | "projects" | "threads";
export const sidebarView = devicePreference<SidebarView>("sidebar-view", "default",
  raw => raw === "projects" || raw === "threads" ? raw : undefined);
export const focusTabs = deviceToggle("focus-tabs", true);
export const topicGuide = deviceToggle("topic-guide", true);
export const botComposer = deviceToggle("bot-composer", true);
export const phoneChatTools = deviceToggle("phone-chat-tools", true);
export const composerActivity = deviceToggle("composer-activity", true);
export const workSoFar = deviceToggle("work-so-far", true);
export const teamPins = deviceToggle("team-pins", false);
export const returnBrief = deviceToggle("return-brief", true);

export type DeviceToggle = ReturnType<typeof deviceToggle>;
export const phoneSpacing = deviceToggle("phone-composer", true);
export const desktopShortcuts = deviceToggle("desktop-shortcuts", false);
export const desktopChatTools = deviceToggle("desktop-chat-tools", false);
export const threadMentionBadges = deviceToggle("thread-mention-badges", true);
export const historyLoading = deviceToggle("history-loading", true);
export const browserWide = deviceToggle("browser-wide", true);
