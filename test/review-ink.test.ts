import { describe, expect, it, vi } from "vitest";
import type { PluginComposerApi } from "@get-bb/plugin-sdk/app";
import {
  appendMarkedReview, currentNotes, emptyNotes, formatNotes, remember, saveNote,
  type Note, type Point,
} from "../lib/media-review";
import { extendStroke, inkBounds, maxPoints, strokePath } from "../lib/review-ink";
import { markedTimes, maxFrames, sheetSize } from "../lib/marked-frames";
import { fingers, fitView, followFingers, zoomFrame } from "../lib/review-zoom";

const strokes = [[{ x: .35, y: .25 }, { x: .4, y: .215 }, { x: .55, y: .4 }], [{ x: .54, y: .71 }]];
const pen: Note = { id: 0, text: "", at: 1250, strokes };

describe("Red pen", () => {
  it("keeps separate strokes in one comment and gives a bounded location without coordinates for each sample", () => {
    const review = saveNote({ ...emptyNotes(), draft: pen });
    expect(review.saved).toEqual([{ ...pen, id: 1 }]);
    expect(review.draft.strokes).toBeUndefined();
    const feedback = formatNotes(review.saved);
    expect(feedback).toContain("[00:01.250] Red pen");
    expect(feedback).toContain("(35%, 21.5%) to (55%, 71%)");
    expect(feedback).not.toMatch(/54%|40%,|blob:|data:/);
    expect(inkBounds([[{ x: 0, y: 0 }, { x: 0, y: 1 }]])).toEqual({ x: 0, y: 0, width: 0, height: 1 });
    expect(inkBounds([])).toBeUndefined();
    expect(formatNotes([{ ...pen, strokes: [[{ x: 0, y: 0 }, { x: 0, y: 1 }]] }])).toContain("(0%, 0%) to (0%, 100%)");
  });

  it("preserves the original when a drawing is edited, and restores unsaved ink only in its tab", () => {
    const original = saveNote({ ...emptyNotes(), draft: pen });
    const revised = saveNote({ ...original, draft: { ...original.saved[0]!, strokes: strokes.slice(1), text: " Align " } });
    expect(revised.saved).toHaveLength(1);
    expect(revised.saved[0]).toMatchObject({ id: 1, at: 1250, text: "Align", strokes: [strokes[1]] });
    expect(original.saved[0]?.strokes).toHaveLength(2);
    const item = { ...emptyNotes(), draft: pen };
    remember("tab one", item);
    expect(currentNotes("tab one")).toEqual(item);
    expect(currentNotes("tab two")).toEqual(emptyNotes());
    remember("tab one", emptyNotes());
    expect(currentNotes("tab one")).toEqual(emptyNotes());
  });

  it("bounds long gestures, drops subpixel jitter and keeps the ends", () => {
    const path: Point[] = [{ x: 0, y: 0 }];
    const size = { width: 360, height: 640 };
    extendStroke(path, { x: .00001, y: .00001 }, size);
    expect(path).toHaveLength(1);
    for (let i = 0; i < 10000; i++) extendStroke(path, { x: i % 2, y: i / 10000 }, size);
    expect(path.length).toBeLessThanOrEqual(maxPoints);
    expect(path.at(0)).toEqual({ x: 0, y: 0 });
    expect(path.at(-1)).toEqual({ x: 1, y: .9999 });
    expect(strokePath(path)).not.toMatch(/NaN|Infinity/);
    expect(strokePath(strokes[0]!, 100, 200)).toBe("M35 50Q40 43 47.5 61.5L55 80");
    expect(strokePath(strokes[1]!)).toMatch(/^M540 710l/);
  });

  it("groups exact matching timestamps and limits the optional attachment size", () => {
    expect(markedTimes([pen, { ...pen, at: 1251 }, pen, { ...pen, at: 3000, strokes: [] }])).toEqual([1250, 1251]);
    expect(markedTimes([{ ...pen, at: null }, { ...pen, at: null }])).toEqual([null]);
    for (const [w, h] of [[3000, 4000], [7680, 4320], [256, 256]] as const) {
      const sheet = sheetSize(w, h, maxFrames);
      expect(sheet.width).toBeLessThanOrEqual(2401);
      expect(sheet.height).toBeLessThanOrEqual(2504);
      expect(sheet.w / sheet.h).toBeCloseTo(w / h, 2);
    }
    expect(sheetSize(390, 844, 1)).toMatchObject({ width: 390, height: 844, caption: 0 });
    expect(() => sheetSize(1920, 1080, maxFrames + 1)).toThrow();
    expect(() => sheetSize(0, 0, 1)).toThrow();
  });
});

describe("Pinch and pan", () => {
  const size = { width: 320, height: 200, viewportWidth: 320, viewportHeight: 360 };
  it("centres letterboxed media and keeps the point beneath a moving pinch", () => {
    expect(zoomFrame(size, fitView)).toEqual({ left: 0, top: 80, width: 320, height: 200 });
    const start = fingers([{ x: 50, y: 180 }, { x: 150, y: 180 }])!;
    const end = fingers([{ x: 20, y: 180 }, { x: 220, y: 180 }])!;
    const zoom = followFingers(size, fitView, start, end);
    const frame = zoomFrame(size, zoom);
    expect(zoom.scale).toBe(2);
    expect((end.x - frame.left) / frame.width).toBeCloseTo(100 / 320);
    expect((end.y - frame.top) / frame.height).toBe(.5);
    expect(followFingers(size, zoom, end, start)).toEqual(fitView);
  });
  it("clamps zoom and one-finger movement to the actual image", () => {
    const start = { x: 100, y: 100, distance: 1 };
    const zoom = followFingers(size, fitView, start, { ...start, distance: 24 });
    expect(zoom.scale).toBe(4);
    const move = followFingers(size, zoom, start, { x: -9999, y: 10000, distance: 1 });
    const frame = zoomFrame(size, move);
    expect(frame.left + frame.width).toBeCloseTo(size.viewportWidth);
    expect(frame.top).toBe(0);
    expect(zoomFrame({ ...size, viewportHeight: 900 }, move).top).toBe(50);
  });
});

const owner = { kind: "thread", threadId: "thr_preview", projectId: "proj_a", environmentId: "env_a", key: "draft" } as const;
const file = { type: "localImage", path: "images/review.jpg", name: "review.jpg" } as const;
it("adds one marked image atomically, preserving BB mentions, emoji offsets and existing files", () => {
  const old = {
    text: "🐋 @thread:thr_demo", mentions: [{ from: 3, to: 19, kind: "thread", threadId: "thr_demo", label: "Demo" }],
    attachments: [{ ...file, path: "before.jpg" }]
  };
  const replace = vi.fn(), submit = vi.fn();
  const composer = { ...owner, scope: owner, replace, submit } as unknown as PluginComposerApi;
  const feedback = formatNotes([pen]);
  expect(appendMarkedReview(composer, owner, feedback, file, { source: "thread-storage", path: "New cut.mp4" })).toBe(true);
  expect(replace).toHaveBeenCalledTimes(1);
  const next = replace.mock.calls[0]![0](old);
  expect(next.text).toBe(old.text + "\n\nMedia review — @thread-storage:New cut.mp4\n" + feedback);
  expect(next.attachments).toEqual([...old.attachments, file]);
  expect(next.mentions[0]).toEqual(old.mentions[0]);
  const second = next.mentions[1];
  expect(next.text.slice(second.from, second.to)).toBe("@thread-storage:New cut.mp4");
  expect(appendMarkedReview(composer, { ...owner, key: "moved" }, feedback, file)).toBe(false);
  expect(appendMarkedReview(composer, owner, feedback, { ...file, sourceProjectId: "another" })).toBe(false);
  expect(appendMarkedReview(composer, owner, feedback, { ...file, hostId: "foreign" })).toBe(false);
  expect(replace).toHaveBeenCalledTimes(1);
  expect(submit).not.toHaveBeenCalled();
});
