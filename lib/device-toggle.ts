import { readStored, writeStored } from "./storage";

// Settings, the sidebar and the composer have separate React roots. Notify
// this window immediately and let storage events keep other windows in sync.
function deviceToggle(name: string, initial: boolean) {
  const key = "superpowers/" + name;
  const changed = "superpowers:" + name;
  let temporary: boolean | undefined;
  const get = () => temporary ?? readStored(key, raw =>
    raw === "on" ? true : raw === "off" ? false : undefined, initial);
  const set = (enabled: boolean) => {
    writeStored(key, enabled ? "on" : "off");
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

export type DeviceToggle = ReturnType<typeof deviceToggle>;
export const phoneSpacing = deviceToggle("phone-composer", true);
export const desktopShortcuts = deviceToggle("desktop-shortcuts", false);
export const desktopChatTools = deviceToggle("desktop-chat-tools", false);
export const threadMentionBadges = deviceToggle("thread-mention-badges", true);
export const historyLoading = deviceToggle("history-loading", true);
