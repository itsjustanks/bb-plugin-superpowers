// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { renderMarkedFrames } from "../lib/marked-frames";
import type { Note } from "../lib/media-review";

const notes: Note[] = [1200, 4500, 1200].map((at, id) => ({
  id: id + 1, at, text: "Check", strokes: [[{ x: .25, y: .5 }]],
}));

function setup() {
  vi.stubGlobal("Path2D", class { });
  const player = document.body.appendChild(document.createElement("video"));
  player.pause = vi.fn();
  let time = 5.5;
  Object.defineProperties(player, {
    videoWidth: { value: 390 }, videoHeight: { value: 844 }, readyState: { value: 4 },
    currentTime: {
      get: () => time,
      set: (value: number) => {
        time = value;
        queueMicrotask(() => player.dispatchEvent(new Event("seeked")));
      },
    },
  });
  const captured: number[] = [];
  const context = {
    drawImage: () => captured.push(player.currentTime),
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), stroke: vi.fn(), fillText: vi.fn(),
    clip: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), rect: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback =>
    callback(new Blob(["mock JPEG"], { type: "image/jpeg" })));
  return { player, context, captured, encode };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("exports one annotated still per distinct timecode, then puts the player back", async () => {
  const { player, context, captured, encode } = setup();
  const file = await renderMarkedFrames(player, notes, new AbortController().signal);
  expect(captured).toEqual([1.2, 4.5]);
  expect(context.fillText.mock.calls.map(args => args[0])).toEqual(["00:01.200", "00:04.500"]);
  expect(context.stroke).toHaveBeenCalledTimes(6); // Three strokes with contrasting outlines.
  expect(file.type).toBe("image/jpeg");
  expect(encode).toHaveBeenCalledTimes(1);
  expect(player.currentTime).toBe(5.5);
});

it("stops a cancelled seek before copying a video frame", async () => {
  const { player, captured, encode } = setup();
  const controller = new AbortController();
  const task = renderMarkedFrames(player, notes, controller.signal);
  controller.abort();
  await expect(task).rejects.toThrow();
  expect(captured).toEqual([]);
  expect(encode).not.toHaveBeenCalled();
  expect(player.currentTime).toBe(5.5);
});

it("restores the original position when the browser cannot encode the drawing", async () => {
  const { player, encode } = setup();
  encode.mockImplementationOnce(callback => callback(null));
  await expect(renderMarkedFrames(player, notes, new AbortController().signal)).rejects.toThrow();
  expect(player.currentTime).toBe(5.5);
});
