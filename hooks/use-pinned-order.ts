// Pinned chats in bb's manual order, reorderable by drag. The order is
// global across folders, so neighbours come from all pins; until bb sends the
// new order back, the list shows the one we asked for.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useRealtime, useRealtimeConnectionState, useRpc, useSdk } from "@get-bb/plugin-sdk/app";

import { EMPTY_PLACES, PIN_PLACES_CHANNEL, placePin, positionPins, type PinPlace, type PinPlaces } from "@/lib/pin-places";
import type { rpcContract } from "@/lib/rpc";
import { pinOwner } from "@/lib/provider-sessions";
import { pinNeighbors, type Chat } from "@/lib/model";

function useManualOrder(chats: readonly Chat[], failureMessage: string) {
  const sdk = useSdk();
  const pinnedOrder = useMemo(
    () => chats.filter((chat) => chat.thread.isPinned).map((chat) => chat.thread.id),
    [chats],
  );
  const [optimistic, setOptimistic] = useState<string[] | null>(null);
  const pinnedKey = pinnedOrder.join(",");
  useEffect(() => setOptimistic(null), [pinnedKey]);

  const ordered = useMemo(() => {
    if (optimistic === null) return chats;
    const rank = new Map(optimistic.map((id, index) => [id, index]));
    const pinned = chats
      .filter((chat) => chat.thread.isPinned)
      .sort((a, b) => (rank.get(a.thread.id) ?? 0) - (rank.get(b.thread.id) ?? 0));
    return [...pinned, ...chats.filter((chat) => !chat.thread.isPinned)];
  }, [chats, optimistic]);

  /** Move a pinned chat before or after another one. */
  const movePin = (dragged: string, target: string, place: "before" | "after") => {
    const plan = pinNeighbors(optimistic ?? pinnedOrder, dragged, target, place);
    if (plan === null) return;
    const slots = new Map(chats.map(chat => [chat.thread.id, pinOwner(chat.thread)]));
    const nativeId = (id: string | null) => id ? slots.get(id) ?? id : null;
    setOptimistic(plan.order);
    sdk.threads
      .reorderPinned({ threadId: nativeId(dragged)!, previousThreadId: nativeId(plan.previousThreadId), nextThreadId: nativeId(plan.nextThreadId) })
      .catch((cause: unknown) => {
        setOptimistic(null);
        toast.error(failureMessage, { description: cause instanceof Error ? cause.message : String(cause) });
      });
  };

  return { ordered, movePin };
}

// Keep custom A–Z positions separate from BB's manual pin order. A revision
// conflict restores the other device's order instead of overwriting it.
export function usePinnedOrder(chats: Chat[], alphabetical: boolean, locale: string, failure: string) {
  const manual = useManualOrder(chats, failure);
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const connection = useRealtimeConnectionState();
  const enabled = alphabetical && chats.some(chat => chat.thread.isPinned);
  const [saved, setSaved] = useState<PinPlaces>(EMPTY_PLACES);
  const [pending, setPending] = useState<PinPlace[] | null>(null);
  const saving = useRef(false);
  const accept = useCallback((value: PinPlaces) => {
    if (Array.isArray(value?.places)) setSaved(before => value.revision > before.revision ? value : before);
  }, []);
  const read = useCallback(async () => {
    if (!enabled) return;
    try { accept(await rpc.current.call("pin_places_get", null)); }
    catch { /* A failed read cannot overwrite a newer revision on save. */ }
  }, [enabled, accept]);
  useRealtime(PIN_PLACES_CHANNEL, read);
  useEffect(() => { void read(); }, [read, connection]);

  const save = async (places: PinPlace[]) => {
    if (saving.current) { toast.error(failure); return; }
    saving.current = true;
    setPending(places);
    try {
      const result = await rpc.current.call("pin_places_set", { revision: saved.revision, places });
      accept(result);
      if (!result.ok) toast.error(failure);
    } catch {
      toast.error(failure);
      void read();
    } finally {
      setPending(null);
      saving.current = false;
    }
  };

  const positions = useMemo(() => alphabetical
    ? positionPins(chats, locale, pending ?? saved.places) : null,
    [alphabetical, chats, locale, pending, saved.places]);
  const resetFor = (chat: Chat) => {
    if (!positions?.placed.has(chat.thread.id)) return undefined;
    const id = pinOwner(chat.thread);
    return () => void save(saved.places.filter(place => place.id !== id));
  };
  const movePin: typeof manual.movePin = (id, target, side) => {
    if (!positions) return manual.movePin(id, target, side);
    const places = placePin(positions, saved.places, id, target, side);
    if (places) void save(places);
  };
  return { ordered: positions?.ordered ?? manual.ordered, movePin, resetFor };
}
