import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { EMPTY_PLACES, PIN_PLACES_CHANNEL, type PinPlaces } from "./pin-places";
import { pinPlaceState } from "./rpc";

export function createPinPlaceStore(bb: BbPluginApi) {
  const key = (user: string) => "pin-places:" + user;
  const get = async (user: string) =>
    pinPlaceState.parse(await bb.storage.kv.get(key(user)) ?? EMPTY_PLACES);
  let pending = Promise.resolve();
  const set = (user: string, input: PinPlaces) => {
    const update = pending.then(async () => {
      const current = await get(user);
      if (current.revision !== input.revision) return { ...current, ok: false };
      const next = pinPlaceState.parse({ revision: current.revision + 1, places: input.places });
      await bb.storage.kv.set(key(user), next);
      // The event is shared. Devices read their own user's positions.
      bb.realtime.publish(PIN_PLACES_CHANNEL, null);
      return { ...next, ok: true };
    });
    pending = update.then(() => {}, () => {});
    return update;
  };
  return { get, set };
}
