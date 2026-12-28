import { useLayoutEffect, useState } from "react";
import type { ProjectGroup } from "@/lib/model";
import { parseStringArray, readStored, writeStored } from "@/lib/storage";

const key = "superpowers/open-channels";
const initial = () => new Set(readStored(key, parseStringArray, ["pinned"]));

// Open the current chat's project even when BB navigates from a search result,
// notification or another pane. A deliberate collapse wins until that selection
// changes. Only manual expansions persist across visits.
export function useProjectChannels(groups: ProjectGroup[], threadId: string | null, projectId: string | null) {
  const [open, setOpen] = useState(initial);
  const [dismissed, dismiss] = useState<string>();
  const current = threadId ? groups.find(group =>
    group.main?.thread.id === threadId || group.main?.children.some(t => t.id === threadId) ||
    group.chats.some(row => row.thread.id === threadId || row.children.some(child => child.id === threadId)))?.key : projectId;
  const reveal = current ?? (groups.length === 1 ? groups[0]?.key : undefined);
  const selected = JSON.stringify([threadId, projectId, reveal]);
  useLayoutEffect(() => { dismiss(undefined); }, [threadId,projectId]);
  useLayoutEffect(() => {
    const revealPlaced = (event:Event) => {
      const id=(event as CustomEvent<unknown>).detail;
      if (typeof id!=="string" || !/^proj_[a-zA-Z0-9_-]{1,128}$/.test(id))return;
      change(id,true);
    };
    window.addEventListener("superpowers:reveal-channel",revealPlaced);
    return ()=>window.removeEventListener("superpowers:reveal-channel",revealPlaced);
  },[open,reveal,selected]);
  const closed = new Set(groups.filter(group =>
    !open.has(group.key) && (group.key !== reveal || dismissed === selected)).map(group => group.key));
  function change(id: string, value: boolean) {
    const next = new Set(open);
    if (value) next.add(id);
    else next.delete(id);
    if (id === reveal) dismiss(value ? undefined : selected);
    setOpen(next);
    writeStored(key, JSON.stringify([...next]));
  }
  return { closed, change };
}
