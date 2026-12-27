import { useEffect, useRef, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { canHavePage, catalogue, readShelf, type CatalogueChat, type Shelf } from "@/lib/artefacts";
import { observeOutputs, readOutputs, type OutputPin } from "@/lib/output-pins";

// Short-lived, page-local metadata. Never enumerate storage on plugin startup
// or in an idle composer. At most two chat lookups run at a time.
export function useArtefacts(selected: readonly CatalogueChat[], allIds: readonly string[], shown: boolean) {
  const client = useSdk();
  const sdk = useRef(client);
  sdk.current = client;
  const [revision, refresh] = useState(0);
  const [shelves, setShelves] = useState<ReadonlyMap<string,Shelf>>(new Map());
  const [pages, setPages] = useState<"checking" | "ready" | "unavailable">("checking");
  const [visible, setVisible] = useState(!document.hidden);
  // A new answer may be the page the user just requested. Check that
  // chat again without polling or rescanning on renames and draft edits.
  const identity = JSON.stringify(selected.map(chat => [
    chat.id, canHavePage(chat) ? chat.latestAttentionAt : null,
  ]).sort());
  const library = JSON.stringify([...allIds].sort());
  const pins = useRef(new Map<string,OutputPin[]>());
  const cache = useRef(new Map<string,Shelf>());
  const checkedAt = useRef(new Map<string,number | null>());
  const reset = () => {
    pins.current.clear();
    cache.current.clear();
    checkedAt.current.clear();
    setShelves(new Map());
    setPages("checking");
    refresh(n => n + 1);
  };

  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange",update);
    return () => document.removeEventListener("visibilitychange",update);
  }, []);

  // A pin can change in file review while the library is off screen.
  // Invalidate in memory now and defer the actual read until it is visible.
  useEffect(()=>observeOutputs(id=>{
    pins.current.delete(id);
    cache.current.delete(id);
    checkedAt.current.delete(id);
    setShelves(previous=>{
      if (!previous.has(id)) return previous;
      const next=new Map(previous);
      next.delete(id);
      return next;
    });
    refresh(n=>n+1);
  }),[]);
  const foreground = shown && visible && selected.length > 0;
  useEffect(() => {
    if (!foreground || pages !== "checking") return;
    const controller = new AbortController();
    const { signal } = controller;
    const detect = async () => {
      try {
        const {plugins} = await sdk.current.plugins.list({signal});
        if (!signal.aborted) setPages(plugins.some(plugin =>
          plugin.id === "thread-pages" && plugin.enabled && plugin.status === "running")
          ? "ready" : "unavailable");
      } catch {
        if (!signal.aborted) setPages("unavailable");
      }
    };
    const timer = setTimeout(() => void detect(),120);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [foreground,pages]);

  useEffect(() => {
    if (!foreground) return;
    const controller = new AbortController();
    const { signal } = controller;
    const current: [string,number | null][] = JSON.parse(identity);
    const allowedIds: string[] = JSON.parse(library);
    const missing = current.filter(([id,stamp]) => !cache.current.has(id) || checkedAt.current.get(id)!==stamp);
    // One bulk metadata read can show pins from even the oldest active chat,
    // without listing that chat’s storage until its batch is requested.
    function publish() {
      const result = new Map(cache.current);
      for (const [id,outputs] of pins.current) {
        if (!result.has(id) && outputs.length) result.set(id,{
          items:catalogue([],outputs), partial:false, truncated:false, pinsOnly:true,
        });
      }
      setShelves(result);
    }
    async function readPins() {
      const ids = allowedIds.filter(id => !pins.current.has(id));
      const {threads} = sdk.current;
      if (allowedIds.length <= 1 || !threads.experimental_listPluginMetadata) return;
      for (let i=0; i<ids.length && !signal.aborted; i+=200) {
        const threadIds = ids.slice(i,i+200);
        try {
          const result = await threads.experimental_listPluginMetadata({threadIds,signal});
          if (signal.aborted) return;
          const batch = new Map(threadIds.map(id=>[id,[] as OutputPin[]]));
          for (const row of result.threads) {
            if (batch.has(row.threadId)) batch.set(row.threadId,readOutputs(row.metadata));
          }
          for (const [id,outputs] of batch) pins.current.set(id,outputs);
          publish();
        } catch { return; } // Fall back to per-chat reads for the visible batch.
      }
    }
    async function next() {
      while (!signal.aborted) {
        const item = missing.shift();
        if (!item) break;
        const [id,stamp] = item;
        const data = await readShelf(sdk.current.threads,id,signal,pins.current.get(id),stamp !== null);
        if (signal.aborted) return;
        checkedAt.current.set(id,stamp);
        cache.current.set(id,data);
        publish();
      }
    }
    // Skip transient tabs and project / chat filter updates while typing.
    const timer = setTimeout(() => {
      void readPins().then(()=>{ void next(); void next(); });
    },120);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [identity, library, revision, foreground]);
  return { shelves, pages, reset };
}
