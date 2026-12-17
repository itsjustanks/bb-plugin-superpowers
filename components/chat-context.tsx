// Settings and the translator, read once at the top of the list and shared
// with every row through context.
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useSettings } from "@get-bb/plugin-sdk/app";

import { createTranslator, resolveLocale, type Translator } from "@/lib/i18n";
import { deviceLayout, type DeviceLayout } from "@/lib/device-toggle";
import { parseSettings, type ChatSettings } from "@/lib/settings";

interface ChatContextValue {
  settings: ChatSettings;
  layout: DeviceLayout;
  i18n: Translator;
}

const ChatContext = createContext<ChatContextValue | null>(null);

function browserLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { values } = useSettings();
  const layout = useSyncExternalStore(deviceLayout.subscribe, deviceLayout.get, deviceLayout.defaultValue);
  const value = useMemo(() => {
    const settings = parseSettings(values);
    // Adaptive respects the existing shared row preference. Explicit device
    // sizes override it only in this viewer, never rewriting host settings.
    if (layout !== "adaptive") settings.density = layout;
    return { layout, settings, i18n: createTranslator(resolveLocale(settings.language, browserLanguages())) };
  }, [values, layout]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  const value = useContext(ChatContext);
  if (value === null) throw new Error("useChat() must be used inside <ChatProvider>");
  return value;
}

export function useT(): Translator["t"] {
  return useChat().i18n.t;
}
