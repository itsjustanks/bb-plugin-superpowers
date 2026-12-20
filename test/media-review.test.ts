// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { ExperimentalPanelTabs, PluginComposerApi, PluginFileOpenerSource } from "@get-bb/plugin-sdk/app";
import {
  addReview, describeMark, emptyNotes, fitFrame, formatNotes, markBetween, matchesOwner,
  maxNotes, mediaKey, mediaKind, parseTimecode, relativePoint, saveNote, selectedMedia, timecode,
} from "../lib/media-review";
import { findPreview, localPreviewUrl } from "../lib/media-preview";

const owner = { kind: "thread" as const, threadId: "thr_owner", environmentId: "worktree", projectId: "p", key: "draft" };
const source: PluginFileOpenerSource = { kind: "workspace", threadId: owner.threadId, environmentId: "worktree", projectId: null };
function tabs(pluginId = "file-manager", id = "file-opener:preview", origin: unknown = source): ExperimentalPanelTabs {
  return { open: true, selectedKey: "tab", tabs: [{
    key: "tab", title: "Title", status: null, closable: true,
    detail: { kind: "plugin", pluginId, tab: { id, context: { kind: "thread" }, availability: "action" },
      params: { path: "assets/First cut.MP4", source: origin as never } },
  }] };
}
const target = selectedMedia(tabs())!;
const example = { id: 1, at: 12345, text: "Move this title", mark: { x: .125, y: .25, width: .5, height: .4 } };

describe("Review coordinates and timecodes", () => {
  it("keeps the media's own aspect when a portrait clip is letterboxed", () => {
    expect(fitFrame(1000, 640, 9 / 16)).toEqual({ width: 360, height: 640 });
    expect(fitFrame(320, 400, 16 / 9)).toEqual({ width: 320, height: 180 });
    expect(fitFrame(0, 400, 1)).toBeUndefined();
    expect(fitFrame(320, 240, NaN)).toBeUndefined();
  });
  it("normalizes reverse drags, clamps past the frame and preserves tap positions", () => {
    const rect = { left: 180, top: 120, width: 400, height: 200 };
    const start = relativePoint(480, 170, rect);
    const end = relativePoint(90, 600, rect);
    expect(markBetween(start, end, rect)).toEqual({ x: 0, y: .25, width: .75, height: .75 });
    expect(describeMark(markBetween(start, relativePoint(481, 171, rect), rect))).toBe("Point (75%, 25%)");
  });
  it("keeps milliseconds without rounding a carry into 60 seconds", () => {
    expect([0, 59999.8, 3600012, 360000000, NaN].map(timecode)).toEqual(
      ["00:00.000", "01:00.000", "01:00:00.012", "100:00:00.000", "00:00.000"]);
  });
  it("adds and edits in place without losing the original mark, with no timecode on stills", () => {
    const first = saveNote({ ...emptyNotes(), draft: { ...example, id: 0 } });
    const updated = saveNote({ ...first, draft: { ...first.saved[0]!, text: "  Align left  " } });
    expect(updated.saved).toEqual([{ ...example, text: "Align left" }]);
    expect(formatNotes(updated.saved)).toContain("[00:12.345] Box (12.5%, 25%) to (62.5%, 65%) — Align left");
    const photo = formatNotes([{ id: 2, at: null, text: "Brighten" }]);
    expect(photo).not.toContain("[");
    expect(photo).not.toContain("Positions");
  });
  it("doesn't save empty comments or append beyond the limit", () => {
    const full = { ...emptyNotes(), saved: Array(maxNotes).fill(example) };
    expect(saveNote(full)).toBe(full);
    expect(saveNote({ ...full, draft: { ...example, id: 0 } }).saved).toHaveLength(maxNotes);
  });
});

it("uses exact millisecond positions and rejects malformed or out-of-video jumps", () => {
  for (const time of [0, 1, 100, 3456, 60000, 3600000, 3699999, 987654321]) {
    expect(parseTimecode(timecode(time), time)).toBe(time);
  }
  expect(parseTimecode(" 01:02.5 ", 70000)).toBe(62500);
  expect(parseTimecode("62,05", 70000)).toBe(62050);
  for (const input of ["", "-1", "1:60", "0:79:00", "1e3", "2.0001", "0:01.001", "1:2", "1."]) {
    expect(parseTimecode(input, 1000)).toBeUndefined();
  }
});

describe("Preview scope", () => {
  it("recognizes native files, the exact File Manager preview and Superpowers only", () => {
    expect(target.kind).toBe("video");
    expect(selectedMedia(tabs("other"))).toBeUndefined();
    expect(selectedMedia(tabs("file-manager", "file-opener:location"))).toBeUndefined();
    expect(selectedMedia(tabs("superpowers", "file-opener:media-review"))?.opener).toBe("superpowers");
    const native = { ...tabs(), tabs: [{ ...tabs().tabs[0]!, detail: { kind: "file" as const, path: "photo.PNG" } }] };
    expect(selectedMedia(native)?.kind).toBe("image");
    expect(selectedMedia({ ...native, open: false })).toBeUndefined();
    expect(selectedMedia({ ...native, selectedKey: "different" })).toBeUndefined();
    expect(selectedMedia(tabs("file-manager", "file-opener:preview", { kind: "workspace" }))).toBeUndefined();
    expect(["https://example.org/x.jpg", "demo.mp4\n", "photo.svg", "x.png?token=secret"].map(mediaKind))
      .toEqual([undefined, undefined, undefined, undefined]);
  });
  it("binds notes to the correct project, file, tab, thread and worktree", () => {
    for (const patch of [{ projectId: "other" }, { environmentId: "other" }, { threadId: "other" }]) {
      expect(matchesOwner({ ...target, source: { ...source, ...patch } }, owner)).toBe(false);
    }
    expect(matchesOwner({ ...target, source: { ...source, kind: "thread-storage", threadId: null } }, owner)).toBe(false);
    const key = mediaKey(target, owner);
    expect(mediaKey({ ...target, tab: "another-preview" }, owner)).not.toBe(key);
    expect(mediaKey({ ...target, path: "assets/test.mp4" }, owner)).not.toBe(key);
    expect(mediaKey(target, { ...owner, key: "another draft" })).not.toBe(key);
  });
  it("ignores embedded chat videos, remote URLs, hidden panels and ambiguous previews", () => {
    const root = document.createElement("div");
    root.innerHTML = '<span></span><video title="assets/First cut.MP4" src="/files/1"></video><aside data-surface-tone="sidebar">' +
      '<div><span data-testid="fm-opener-folder" title="assets/First cut.MP4"></span><button data-testid="fm-open-location"></button></div>' +
      '<div data-testid="fm-opener-body"><video src="/files/2" title="assets/First cut.MP4"></video></div></aside>';
    document.body.append(root);
    try {
      const marker = root.firstElementChild as HTMLElement;
      const aside = root.querySelector("aside")!;
      const player = aside.querySelector("video")!;
      expect(findPreview(marker, target)?.element).toBe(player);
      aside.setAttribute("inert", "");
      expect(findPreview(marker, target)).toBeUndefined();
      aside.removeAttribute("inert");
      const other = aside.cloneNode(true);
      root.append(other);
      expect(findPreview(marker, target)).toBeUndefined();
      root.removeChild(other);
      player.src = "https://external.invalid/media/2";
      expect(findPreview(marker, target)).toBeUndefined();
      expect(localPreviewUrl("data:text/html,anything")).toBeUndefined();
      expect(localPreviewUrl("javascript:alert(1)")).toBeUndefined();
    } finally { root.remove(); }
  });
});

function editor() {
  const insert = vi.fn(), submit = vi.fn(), replace = vi.fn();
  const composer = { key: owner.key, scope: { ...owner }, text: "Current draft  ", insert, submit, replace,
    isSubmitting: false } as unknown as PluginComposerApi;
  return { composer, insert, submit, replace };
}
it("appends a single real file mention and keeps existing text, attachments and selection", () => {
  const { composer, insert, submit, replace } = editor();
  expect(addReview(composer, owner, target, tabs(), [example])).toBe(true);
  expect(insert).toHaveBeenCalledTimes(1);
  expect(insert).toHaveBeenCalledWith(["\n\nMedia review — ", {
    kind: "path", source: "workspace", path: target.path, label: target.path, from: 0, to: 0, entryKind: "file",
  }, "\n" + formatNotes([example])], { at: "end" });
  expect(submit).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
});
it("never appends to a stale composer or different preview", () => {
  const { composer, insert } = editor();
  for (const modified of [{ isSubmitting: true }, { key: "different" }, { scope: { ...owner, threadId: "foreign" } }]) {
    expect(addReview({ ...composer, ...modified }, owner, target, tabs(), [example])).toBe(false);
  }
  expect(addReview(composer, owner, target, { ...tabs(), open: false }, [example])).toBe(false);
  expect(addReview(composer, owner, target, tabs("superpowers", "file-opener:media-review"), [example])).toBe(false);
  expect(addReview(composer, owner, target, tabs(), [])).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});
