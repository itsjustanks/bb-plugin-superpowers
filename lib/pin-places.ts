// Manual order belongs to BB. In A–Z, only pins deliberately moved by the
// user occupy slots. The rest fill the gaps in the current locale's order.
import { alphabetizePins } from "./main-chat";
import { pinNeighbors, type Chat } from "./model";
import { pinOwner } from "./provider-sessions";

export type PinPlace = { id: string; pinnedAt: number | null; index: number };
export type PinPlaces = { revision: number; places: PinPlace[] };
export const EMPTY_PLACES: PinPlaces = { revision: 0, places: [] };
export const PIN_PLACES_CHANNEL = "pin-places-changed";
export const MAX_PLACES = 1000;

export function positionPins(chats: Chat[], locale: string, places: readonly PinPlace[]) {
  const sorted = alphabetizePins(chats, locale);
  const saved = new Map(places.map(place => [place.id, place]));
  const fixed: { chat: Chat; index: number }[] = [];
  let count = 0;
  const ordered = sorted.filter(chat => {
    if (!chat.thread.isPinned) return true;
    count++;
    const place = saved.get(pinOwner(chat.thread));
    if (!place || place.pinnedAt !== (chat.thread.pinnedAt ?? null)) return true;
    fixed.push({ chat, index: place.index });
    return false;
  });
  fixed.sort((a, b) => a.index - b.index);
  // Leave space for later overrides if a pin vanished or the list shrank.
  let next = 0;
  fixed.forEach(({ chat, index }, i) => {
    const slot = Math.max(next, Math.min(index, count - fixed.length + i));
    ordered.splice(slot, 0, chat);
    next = slot + 1;
  });
  return { ordered, placed: new Set(fixed.map(({ chat }) => chat.thread.id)) };
}

export function placePin(
  current: ReturnType<typeof positionPins>, saved: readonly PinPlace[],
  id: string, target: string, side: "before" | "after",
): PinPlace[] | null {
  const pins = current.ordered.filter(row => row.thread.isPinned);
  const plan = pinNeighbors(pins.map(row => row.thread.id), id, target, side);
  if (!plan) return null;
  const byId = new Map(pins.map(({ thread }) => [thread.id, thread]));
  const known = new Set(current.ordered.map(({ thread }) => pinOwner(thread)));
  // A filtered host can omit other pins. Never erase their saved positions.
  const result = saved.filter(place => !known.has(place.id));
  plan.order.forEach((displayId, index) => {
    if (displayId !== id && !current.placed.has(displayId)) return;
    const thread = byId.get(displayId)!;
    result.push({ id: pinOwner(thread), pinnedAt: thread.pinnedAt ?? null, index });
  });
  return result;
}
