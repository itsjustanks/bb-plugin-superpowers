// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { DraftOwner } from "../lib/composer-action";
import { emptyNotes, type ReviewTarget, saveNote } from "../lib/media-review";
import {
  decodeReview, editsForCut, fileAsset, imageAsset, initialAlignment, loadReview, mappedTime, originalsFor,
  persistReview, registerPreview, revise, unchanged, type Asset,
} from "../lib/review-book";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

const owner = { key: "draft-session", threadId: "thr_review", projectId: "proj_a", environmentId: "checkout",
  kind: "thread" } as DraftOwner;
const file: ReviewTarget = { path: "cuts/v2.mp4", kind: "video", tab: "tab", opener: "native" };

function example(item: Asset) {
  const before = loadReview(item).data;
  const after = revise(before, saveNote({ ...emptyNotes(),
    draft: { text: "caption", at: item.kind === "video" ? 800 : null, id: 0,
      mark: { x: .1, y: .3, width: .2, height: .4 }, strokes: [[{ x: .25, y: .45 }]] } }));
  expect(persistReview(item, before, after)).toBe("saved");
  return after;
}

it("keeps exact chat, host, source and media kind apart across reloads without writing preview URLs", async () => {
  const cut = fileAsset(owner, file)!;
  expect(fileAsset({ ...owner, key: "reload" }, { ...file, tab: "new" })).toEqual(cut);
  expect(fileAsset(undefined, file)).toBeUndefined();
  const stored = { kind: "thread-storage", projectId: "proj_a", environmentId: "checkout", threadId: "thr_review" } as const;
  expect(fileAsset(owner, { ...file, source: { ...stored, threadId:"thr_foreign" } })).toBeUndefined();
  expect(fileAsset(owner, { ...file, source: { ...stored, experimental_hostId: "other" } })?.id)
    .not.toBe(fileAsset(owner, { ...file, source: stored })?.id);
  const original = fileAsset(owner, { ...file, path: "cuts/v1.mp4" })!;
  const saved = example(original);
  registerPreview(original, "/preview?signature=gone");
  example(imageAsset(owner, 8, 1));
  for (const other of [{ projectId: "proj_b" }, { threadId: "thr_b" }, { environmentId: "env_other" }]) {
    example(fileAsset({ ...owner, ...other }, { ...file, path: "foreign.mp4" })!);
  }
  const list = originalsFor(cut);
  expect(list).toHaveLength(1);
  expect(list[0]?.url).toContain("signature=gone");
  expect(originalsFor(original)).toHaveLength(0);
  expect(JSON.stringify(localStorage)).not.toMatch(/preview|signature|draft-session/);
  vi.resetModules();
  const reloaded = await import("../lib/review-book");
  expect(reloaded.loadReview(original).data).toEqual(saved);
  expect(reloaded.originalsFor(cut)[0]?.url).toBeUndefined();
});

it("never reads a missing field, a timed image, oversized JSON or an invalid drawing as a valid record", () => {
  const a = imageAsset(owner, 42, 0);
  const stored = example(a);
  const corrupt = ["{", "x".repeat(700001), "{}", JSON.stringify({ ...stored, notes: { ...stored.notes, next: 1 } }),
    ...[{ strokes: [[{ x: -2, y: 3 }]] }, { at: 45 }, { mark: { x: .92, y: .05, width: .09, height: .1 } }].map(n =>
      JSON.stringify({ ...stored, notes: { ...stored.notes, saved: [{ ...stored.notes.saved[0], ...n }] } }))];
  for (const raw of corrupt) {
    expect(decodeReview(raw, "image")).toBeUndefined();
    localStorage.setItem(a.id, raw);
    expect(persistReview(a, stored, null)).toBe("conflict");
    expect(localStorage.getItem(a.id)).toBe(raw);
  }
});

it("keeps decisions per revision and invalidates them after the original comment changes", () => {
  const a = imageAsset(owner, 43, 0);
  const b = imageAsset(owner, 43, 1);
  const first = example(a), second = example(b);
  const original = originalsFor(b)[0]!;
  const decisions = revise(second, { ...initialAlignment(first.revision), fixed: [1] });
  expect(persistReview(b, second, decisions)).toBe("saved");
  expect(loadReview(b).data.pairs[0]?.fixed).toEqual([1]);
  expect(loadReview(a).data.pairs).toEqual([]);
  expect(loadReview(imageAsset(owner, 43, 2)).data.pairs).toEqual([]);
  const draft = revise(first, { ...first.notes, draft: { id: 0, text: "draft", at: null } });
  expect(persistReview(a, first, draft)).toBe("saved");
  expect(unchanged(original)).toBe(true);
  expect(persistReview(a, draft, revise(draft, saveNote(draft.notes)))).toBe("saved");
  expect(unchanged(original)).toBe(false);
  expect(originalsFor(b)[0]?.record.revision).not.toBe(decisions.pairs[0]?.original);
  expect(persistReview(b, decisions, null)).toBe("saved");
  expect(originalsFor(b)).toHaveLength(1);
});

it("refuses stale saves and clearing newer edits even after an over-quota write", () => {
  const a = imageAsset({ ...owner, threadId: "thr_quota" }, 43, 0);
  const v1 = example(a);
  const next = revise(v1, initialAlignment("original"));
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw Error("Quota"); });
  expect(persistReview(a, v1, next)).toBe("temporary");
  expect(loadReview(a)).toMatchObject({ data: next, status: "temporary" });
  expect(persistReview(a, v1, null)).toBe("conflict");
  localStorage.setItem(a.id, JSON.stringify(revise(v1, emptyNotes())));
  expect(persistReview(a, next, revise(next, emptyNotes()))).toBe("conflict");
  expect(persistReview(a, next, null)).toBe("conflict");
});

it("retimes only unresolved edits and requires an explicit fix for every out-of-range frame", () => {
  const saved = [1000, 5000, 9000].map((at, i) => ({ id: i+1, at, text: "Note " + i }));
  const original = { ...emptyNotes(), saved, next: 4 };
  const pair = { ...initialAlignment("v1"), offset: -2000 };
  expect(editsForCut(original, pair, undefined).outside).toEqual([1,2,3]);
  expect(editsForCut(original, pair, 6000)).toMatchObject({ outside: [1,3], ready: [] });
  const cut = { ...pair, adjustments: [{ id: 1, at: 0 }], fixed: [3] };
  expect(mappedTime(saved[0]!, cut)).toBe(0);
  expect(editsForCut(original, cut, 3000).ready.map(n => n.at)).toEqual([0,3000]);
  expect(saved.map(n => n.at)).toEqual([1000,5000,9000]);
  expect(editsForCut(original, { ...cut, fixed: [] }, 3000).ready).toEqual([]);
});
