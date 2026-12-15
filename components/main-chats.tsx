import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { loadMainChats, mainCandidates, resolveMain, withMainChats } from "@/lib/main-chat";
import type { Chat } from "@/lib/model";
import { useT } from "./chat-context";

type Change = (row: Chat, next: string | null) => Promise<void>;
const ChangeContext = createContext<Change | null>(null);
export const MainChatProvider = ChangeContext.Provider;
export const useChangeMainChat = () => useContext(ChangeContext);

// Read the main ID and handoff protection in one bounded metadata pass.
// Archive review always verifies both again at the time of the action.
export function useMainChats(chats: Chat[], enabled: boolean) {
  const sdk = useSdk();
  const t = useT();
  const [state, setState] = useState<{ key: string; picks: Map<string, string>; protectedIds: Set<string> } | null>(null);
  const [revision, refresh] = useState(0);
  const editing = useRef(new Set<string>());
  const serial = useRef(0);
  const current = useRef(chats);
  current.current = chats;
  const key = useMemo(() => enabled
    ? JSON.stringify(chats.flatMap(row => {
        if (!mainCandidates(row).length) return [];
        return [row.thread.id, ...row.children.filter(t => !t.isHidden && !t.isArchived).map(t => t.id)];
      }).sort())
    : "[]", [enabled, chats]);

  useEffect(() => {
    if (key === "[]") return;
    const controller = new AbortController();
    const { signal } = controller;
    const read = () => {
      const token = ++serial.current;
      const protectedIds = new Set<string>();
      void loadMainChats(JSON.parse(key) as string[], threadIds =>
        sdk.threads.experimental_listPluginMetadata({ threadIds, signal }), signal, protectedIds,
      ).then(picks => {
        if (!signal.aborted && serial.current === token && !editing.current.size) setState({ key, picks, protectedIds });
      }).catch(() => {
        // A missing optional capability must never stop normal navigation.
      });
    };
    read();
    window.addEventListener("focus", read);
    return () => {
      controller.abort();
      window.removeEventListener("focus", read);
    };
  }, [sdk, key, revision]);

  const change: Change = useCallback(async (row, next) => {
    const threadId = row.thread.id;
    const latest = current.current.find(chat => chat.thread.id === threadId);
    if (!enabled || !latest || editing.current.has(threadId)) return;
    if (next !== null && !resolveMain(latest, next)) {
      toast.error(t("main.changed"));
      return;
    }
    editing.current.add(threadId);
    serial.current++;
    try {
      const data = await sdk.threads.getPluginMetadata({ threadId });
      if ((data.mainChatId ?? null) !== (state?.picks.get(threadId) ?? null)) {
        toast.error(t("main.changed"));
        return;
      }
      const live = current.current.find(chat => chat.thread.id === threadId);
      if (!live || (next !== null && !resolveMain(live, next))) return;
      const saved = await sdk.threads.updatePluginMetadata(next === null
        ? { threadId, remove: ["mainChatId"] }
        : { threadId, set: { mainChatId: next } });
      if ((saved.mainChatId ?? null) !== next) throw new Error("Unconfirmed main chat");
      setState(old => {
        if (!old || old.key !== key) return old;
        const picks = new Map(old.picks);
        if (next === null) picks.delete(threadId);
        else picks.set(threadId, next);
        return { ...old, picks };
      });
    } catch {
      toast.error(t("main.saveFailed"));
    } finally {
      editing.current.delete(threadId);
      if (!editing.current.size) refresh(value => value + 1);
    }
  }, [sdk, key, enabled, t, state]);

  return useMemo(() => enabled && state?.key === key
    ? { rows: withMainChats(chats, state.picks), change, protection: state }
    : { rows: chats, change: null, protection: enabled ? null : undefined }, [chats, enabled, state, key, change]);
}
