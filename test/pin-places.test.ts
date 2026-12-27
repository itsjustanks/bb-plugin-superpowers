import { describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { buildChats } from "../lib/model";
import { projectSessions } from "../lib/provider-sessions";
import { EMPTY_PLACES, MAX_PLACES, PIN_PLACES_CHANNEL, placePin, positionPins, type PinPlace } from "../lib/pin-places";
import { createPinPlaceStore } from "../lib/pin-place-store";
import { pinPlaceState } from "../lib/rpc";
import { thread } from "./fixtures";

const pin = (id: string, pinnedAt = 7) => thread(id, { isPinned: true, pinnedAt, title: id });
const pins = ["Zebra", "Maple", "Cedar", "Ocean"].map(id => pin(id));
const chats = buildChats([...pins, thread("ordinary")], []);
const show = (places: PinPlace[], list = chats) => positionPins(list, "en", places);
const ids = (state: ReturnType<typeof show>) => state.ordered.map(row => row.thread.id);
const first = [{ id: "Zebra", pinnedAt: 7, index: 0 }];

describe("Alphabetical pins with individual positions", () => {
  it("stores just the moved pin and leaves BB's source order untouched", () => {
    const before = chats.map(c => c.thread.id);
    expect(ids(show([]))).toEqual(["Cedar", "Maple", "Ocean", "Zebra", "ordinary"]);
    const moved = placePin(show([]), [], "Zebra", "Cedar", "before");
    expect(moved).toEqual(first);
    expect(ids(show(first, buildChats([pin("Atlas"), ...pins], []))))
      .toEqual(["Zebra", "Atlas", "Cedar", "Maple", "Ocean"]);
    expect(chats.map(c => c.thread.id)).toEqual(before);
  });

  it("keeps unaffected pins sorted when two placements cross and one is released", () => {
    const next = placePin(show(first), first, "Ocean", "Zebra", "before")!;
    expect(next).toEqual([{ id:"Ocean", pinnedAt:7, index:0 }, { ...first[0], index:1 }]);
    expect(ids(show(next))).toEqual(["Ocean","Zebra","Cedar","Maple","ordinary"]);
    const down = placePin(show(next), next, "Ocean", "Maple", "after")!;
    expect(ids(show(down))).toEqual(["Zebra","Cedar","Maple","Ocean","ordinary"]);
    expect(down).toHaveLength(2);
    expect(ids(show(down.filter(p => p.id !== "Zebra")))).toEqual(["Cedar","Maple","Zebra","Ocean","ordinary"]);
  });

  it("ignores a re-pinned chat and handles missing pins without moving any ordinary chats", () => {
    const list = buildChats([pin("Zebra", 9), pin("Cedar"), thread("ordinary")], []);
    expect(show(first, list).placed.size).toBe(0);
    const compact = show([{ id:"Cedar", pinnedAt:7, index:99 }, { id:"Zebra", pinnedAt:9, index:88 }], list);
    expect(ids(compact)).toEqual(["Zebra", "Cedar", "ordinary"]);
    expect(placePin(compact, [], "Zebra", "Cedar", "before")).toBeNull();
    expect(placePin(compact, [], "Zebra", "ordinary", "after")).toBeNull();
    expect(placePin(compact, [], "Missing", "Cedar", "after")).toBeNull();
  });

  it("uses the real pin of a grouped provider session, preserving out-of-view positions", () => {
    const environment = {id:"env_test", name:"Test", path:null, branchName:null, isWorktree:false, providerId:null, workspaceDisplayKind:null};
    const before = { ...pin("thr_prior"), environment, createdAt: 2 };
    const after = thread("thr_next", { providerId:"codex", environment, createdAt:3, title:"Zulu" });
    const grouped = projectSessions([before, after, pin("Cedar")], [{from:before.id, to:after.id, separate:false}]);
    const rows = buildChats(grouped, []);
    const moved = placePin(show(first, rows), first, "thr_next","Cedar","before")!;
    expect(moved).toEqual([...first, { id: "thr_prior", index: 0, pinnedAt: 7 }]);
    expect(ids(show(moved, rows))[0]).toBe("thr_next");
  });
});

describe("Per-user pin storage", () => {
  function fixture() {
    const data = new Map<string,unknown>();
    const set = vi.fn(async (key:string,value:unknown) => { data.set(key,value); });
    const publish = vi.fn();
    const store = createPinPlaceStore({storage:{kv:{get:(key:string) => data.get(key),set}},
      realtime:{publish}} as unknown as BbPluginApi);
    return { store, set, publish };
  }
  it("serializes simultaneous devices, rejects stale writes and publishes no IDs", async () => {
    const { store, set, publish } = fixture();
    const save = { places:first, revision:0 };
    const [won,lost] = await Promise.all([store.set("one",save),store.set("one",EMPTY_PLACES)]);
    expect(won).toEqual({ ok:true, places:first, revision:1 });
    expect(lost).toEqual({ ...won, ok:false });
    expect(set).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls).toEqual([[PIN_PLACES_CHANNEL,null]]);
    expect(await store.get("other")).toEqual(EMPTY_PLACES);
    expect(await store.set("one",{revision:1,places:[]})).toEqual({ok:true,revision:2,places:[]});
  });
  it("recovers from a failed write without reporting a change", async () => {
    const { store, set, publish } = fixture();
    set.mockRejectedValueOnce(Error("unavailable"));
    await expect(store.set("one",{places:first,revision:0})).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
    expect((await store.set("one",{places:first,revision:0})).ok).toBe(true);
  });
  it("rejects duplicate, invalid and unbounded placements", () => {
    for (const places of [[...first,...first],[{...first[0], index:-1}],[{...first[0], id:"/path"}],
      [{...first[0], title:"extra"}], Array.from({length:MAX_PLACES + 1},(_,i) => ({...first[0],id:String(i)}))])
      expect(pinPlaceState.safeParse({ revision:0, places }).success).toBe(false);
  });
});
