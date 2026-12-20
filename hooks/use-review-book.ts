import { useEffect, useRef, useState } from "react";
import { currentNotes, remember, type Notes } from "@/lib/media-review";
import { currentVersion, loadReview, persistReview, revise, type Alignment, type Asset, type StorageState } from "@/lib/review-book";

// The entry is keyed by the live viewer. The notebook's stable identity is
// independent of tab, composer instance and BB's short-lived preview URL.
export function useReviewBook(item: Asset | undefined, viewerKey: string) {
  const [initial] = useState(() => item && loadReview(item));
  const committed = useRef(initial?.data);
  const latest = useRef(initial?.data);
  const [notes, setNotes] = useState(() => initial?.data.notes ?? currentNotes(viewerKey));
  const [status, setStatus] = useState<StorageState>(initial?.status ?? "temporary");
  const [, update] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = () => {
    clearTimeout(timer.current);
    if (!item || !committed.current || !latest.current || committed.current === latest.current) return;
    const next = latest.current;
    const result = persistReview(item, committed.current, next);
    if (result !== "conflict") committed.current = next;
    setStatus(result);
  };

  useEffect(() => {
    if (!item) return;
    const background = () => { if (document.hidden) flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", background);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", background);
      flush();
    };
  }, [item?.id]);

  function change(value: Notes) {
    setNotes(value);
    if (!item || !latest.current) {
      remember(viewerKey, value);
      return;
    }
    const editing = latest.current.notes.saved === value.saved;
    latest.current = revise(latest.current, value);
    clearTimeout(timer.current);
    if (editing) timer.current = setTimeout(flush, 300);
    else flush();
  }

  function align(pair: Alignment) {
    if (!latest.current) return;
    latest.current = revise(latest.current, pair);
    flush();
    update(v => v + 1);
  }

  function current() {
    if (item && committed.current && currentVersion(item, committed.current)) return true;
    setStatus("conflict");
    return false;
  }

  function clear() {
    if (!item || !committed.current) return;
    clearTimeout(timer.current);
    const result = persistReview(item, committed.current, null);
    if (result !== "saved") { setStatus(result); return; }
    committed.current = latest.current = loadReview(item).data;
    setStatus("saved");
    setNotes(latest.current.notes);
    update(v => v + 1);
    return true;
  }

  const book = item && latest.current ? {
    item, pairs: latest.current.pairs, align, status, clear, flush, current,
  } : undefined;
  return { notes, change, book };
}

export type ReviewBook = NonNullable<ReturnType<typeof useReviewBook>["book"]>;
