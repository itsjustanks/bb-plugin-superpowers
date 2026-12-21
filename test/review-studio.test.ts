// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { emptyNotes, openComments, saveNote, type Note } from "../lib/media-review";
import { decodeReview, imageAsset, loadReview, persistReview, revise } from "../lib/review-book";
import type { DraftOwner } from "../lib/composer-action";
import {
  applyPreset, captionRequest, initialStudio, layerVisibility, makePreset, maxKeys, maxPresets, notesAt, poseAt,
  readPresets, removeKey, setPose, studioSchema, writePresets,
} from "../lib/review-studio";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

const studio = { ...initialStudio, text: "A private project" };
const start = setPose(studio, 2000, { x: .2, y: .8, size: 5, opacity: 0 }, true);
const track = setPose(start, 4000, { x: .8, y: .4, size: 10, opacity: 1 });
const note: Note = { id: 1, text: "Check title", at: 2000 };

it("supports an editable static caption, sorted keys and stable animation on reverse seeks", () => {
  expect(setPose(studio, 0, { x: .25 }).keys).toHaveLength(0);
  expect(poseAt(track, 0)).toMatchObject({ x: .2, size: 5 });
  expect(poseAt(track, 12000)).toMatchObject({ x: .8, size: 10 });
  const midway = poseAt(track, 3000);
  expect(midway.x).toBe(.5);
  expect(midway.opacity).toBe(.5);
  expect(midway.size).toBe(7.5);
  const adjusted = setPose(setPose(track, 3000, { y: .1 }), 3000, { x: .7 });
  expect(adjusted.keys.map(k => k.at)).toEqual([2000, 3000, 4000]);
  expect(poseAt(adjusted, 3000)).toEqual({ x: .7, y: .1, size: 7.5, opacity: .5 });
  expect(poseAt(removeKey(adjusted, 3000), 3000)).toEqual(midway);
  expect(poseAt(removeKey(start, 2000), 0)).toEqual(poseAt(start, 2000));
});

it("supports smooth and held keyframes including exact boundaries", () => {
  expect(poseAt({ ...track, easing: "hold" }, 3999).opacity).toBe(0);
  expect(poseAt({ ...track, easing: "hold" }, 4000).opacity).toBe(1);
  const eased = { ...track, easing: "smooth" } as const;
  expect(poseAt(eased, 2500).opacity).toBeLessThan(.25);
  expect(poseAt(eased, 3500).opacity).toBeGreaterThan(.75);
  expect(poseAt(eased, 3000).opacity).toBeCloseTo(.5);
});

it("keeps the largest allowed caption size valid when saving an interpolated pose", () => {
  const from = setPose(studio, 0, { size: 20 }, true);
  const largest = setPose(from, 1000, { x: .7 });
  for (const at of [21, 27, 41, 57, 89, 111, 143]) {
    expect(makePreset("Large", largest, at).size).toBe(20);
    expect(studioSchema.safeParse(setPose(largest, at, { y: .5 })).success).toBe(true);
  }
});

it("bounds the track, and only updates the selected key at capacity", () => {
  let value = studio;
  for (let i = maxKeys; i; i--) value = setPose(value, i, { x: i / maxKeys }, true);
  expect(value.keys).toHaveLength(maxKeys);
  expect(setPose(value, maxKeys + 1, { y: 0 })).toBe(value);
  expect(setPose(value, maxKeys, { y: 0 }).keys.at(-1)?.y).toBe(0);
  expect(studioSchema.safeParse({ ...track, keys: track.keys.slice().reverse() }).success).toBe(false);
  expect(studioSchema.safeParse({ ...track, keys: [...track.keys, track.keys.at(-1)] }).success).toBe(false);
  expect(studioSchema.safeParse({ ...track, look: { ...track.look, font: "url(file)" } }).success).toBe(false);
  expect(studioSchema.safeParse({ ...studio, pose: { ...studio.pose, x: NaN } }).success).toBe(false);
});

it("hides the group without changing individual layer choices", () => {
  const layers = { ...studio.layers, guides: true, pins: false };
  const hidden = layerVisibility({ ...layers, markup: false });
  for (const id of ["markup", "guides", "ink", "caption", "pins"] as const) expect(hidden(id)).toBe(false);
  const restored = layerVisibility(layers);
  expect(restored("pins")).toBe(false);
  expect(restored("ink")).toBe(true);
  expect(restored("guides")).toBe(true);
});

it("shows a note replacement only once on its own frame, including the unsaved drawing", () => {
  const other = { ...note, id: 2, at: 3000 };
  const draft = { ...note, at: 3000, text: "Update" };
  expect(notesAt([note, other], draft, 2000)).toHaveLength(0);
  expect(notesAt([note, other], draft, 3050)).toEqual([{ note: other, label: "2" }, { note: draft, label: "+" }]);
  expect(notesAt([note], draft, 3051)).toHaveLength(0);
});

it("retains a fixed note and reopens it on edit without losing the studio", () => {
  const n = { ...emptyNotes(), saved: [note], next: 2, fixed: [1], studio: track };
  expect(openComments(n)).toHaveLength(0);
  const changed = saveNote({ ...n, draft: { ...note, text: "Correction" } });
  expect(openComments(changed)).toMatchObject([{ text: "Correction" }]);
  expect(changed.studio).toEqual(track);
});

it("persists exact chat-scoped edits without changing comparisons or mixing images", () => {
  const owner = { threadId: "thr_sample", projectId: "p", environmentId: "e" } as DraftOwner;
  const asset = imageAsset(owner, 1, 1);
  const original = loadReview(asset).data;
  const next = revise(original, { ...original.notes, studio });
  expect(next.revision).toBe(original.revision);
  expect(persistReview(asset, original, next)).toBe("saved");
  expect(loadReview(asset).data.notes.studio).toEqual(studio);
  expect(loadReview(imageAsset(owner, 1, 2)).data.notes.studio).toBeUndefined();
  expect(loadReview(imageAsset({ ...owner, threadId: "thr_other" }, 1, 1)).data.notes.studio).toBeUndefined();
  expect(decodeReview(JSON.stringify(revise(original, { ...original.notes, studio: track })), "image")).toBeUndefined();
  expect(decodeReview(JSON.stringify(revise(original, { ...original.notes, fixed: [1] })), "image")).toBeUndefined();
});

it("saves only reusable settings, honours captures with active motion and refuses stale preset edits", () => {
  const p = makePreset(" Title ", track, 3000);
  expect(p.name).toBe("Title");
  expect(writePresets([], [{ ...p, text: "leak", url: "signed", keys: track.keys } as typeof p])).toBe(true);
  const data = localStorage.getItem(localStorage.key(0)!)!;
  expect(data).not.toMatch(/private|leak|signed|keys|2000|4000/);
  expect(readPresets()).toEqual([p]);
  expect(writePresets([], [])).toBe(false);
  expect(applyPreset(initialStudio, p)).toMatchObject({ text: "", pose: { size: 7.5, opacity: .5 } });
  expect(applyPreset(track, p).keys).toBe(track.keys);
  expect(writePresets([p], Array(maxPresets + 1).fill(p))).toBe(false);
  expect(writePresets([p], [])).toBe(true);
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error(); });
  expect(readPresets()).toBeUndefined();
  expect(writePresets([], [p])).toBe(false);
});

it("can report actual clamped placement and fitted size without silently sharing other notes", () => {
  const text = captionRequest(track, 3000, { x: .65, y: .2, size: 6.3 });
  expect(text).toContain("65% across, 20% down");
  expect(text).toContain("6.3% of short edge, 50% opacity");
  expect(text).not.toContain("Check title");
});
