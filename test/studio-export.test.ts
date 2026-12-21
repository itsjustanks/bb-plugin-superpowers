// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { emptyNotes } from "../lib/media-review";
import { initialStudio, type Studio } from "../lib/review-studio";
import { contrastColor, paintStudio } from "../lib/studio-canvas";
import { pngFilename, pngSize, renderPng } from "../lib/studio-export";

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const example: Studio = { ...initialStudio, text: "Review title", layers: { ...initialStudio.layers, guides: true } };
const notes = { ...emptyNotes(), saved: [1000, 3000].map((at, i) => ({
  id: i + 1, text: "Not part of a PNG", at,
  mark: { x: .5, y: .5, width: .2, height: .2 }, strokes: [[{ x: .2, y: .3 }]],
})) };

function setup(delay = false) {
  const el = document.body.appendChild(document.createElement("video"));
  el.src = "/clip?short-lived";
  el.pause = vi.fn();
  el.currentTime = 1;
  Object.defineProperties(el, { readyState: { value: 4 }, videoWidth: { value: 1920 }, videoHeight: { value: 1080 } });
  const ctx = {
    drawImage: vi.fn(), stroke: vi.fn(), beginPath: vi.fn(), strokeRect: vi.fn(), fillRect: vi.fn(), fill: vi.fn(),
    fillText: vi.fn(), strokeText: vi.fn(), arc: vi.fn(), setLineDash: vi.fn(), roundRect: vi.fn(),
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    measureText: (s: string) => ({ width: 48 * s.length }),
  };
  vi.stubGlobal("Path2D", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  let finish: (blob: Blob | null) => void = () => {};
  const png = new Blob(["test"], { type: "image/png" });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type) => {
    expect(type).toBe("image/png");
    finish = done;
    if (!delay) done(png);
  });
  return { ctx, el, url: el.src, png, end: (blob: Blob | null) => finish(blob) };
}

it("never enlarges the source and bounds either orientation", () => {
  expect(pngSize(960, 540, 1920)).toEqual({ w: 960, h: 540 });
  expect(pngSize(540, 960, 720)).toEqual({ w: 405, h: 720 });
  expect(pngSize(16384, 8192, 10000)).toEqual({ w: 4096, h: 2048 });
  expect(pngSize(0, 10, 1280)).toBeUndefined();
  expect(pngFilename("folder/b-roll.mov?signature=abc", "clean", 512)).toBe("b-roll-512ms-clean.png");
  expect(pngFilename("image.png", "marked")).toBe("image-marked.png");
});

it("renders only the current timestamp and visible layers with no note bodies or controls", async () => {
  const { ctx, el, url, png } = setup();
  const result = await renderPng(el, url, example, notes);
  expect(el.pause).toHaveBeenCalledOnce();
  expect(el.currentTime).toBe(1);
  expect(result).toEqual({ time: 1000, w: 1920, h: 1080, blob: png });
  expect(ctx.drawImage).toHaveBeenCalledWith(el, 0, 0, 1920, 1080);
  expect(ctx.stroke).toHaveBeenCalledTimes(3);
  expect(ctx.strokeRect).toHaveBeenCalledTimes(2);
  expect(ctx.fillText.mock.calls.map(c => c[0])).toEqual(["Review title", "1"]);
});

it("keeps clean PNGs free of every layer even when markup is enabled", async () => {
  const { ctx, el, url } = setup();
  await renderPng(el, url, { ...example, output: { mode: "clean", edge: 720 } }, notes);
  await renderPng(el, url, { ...example, layers: { ...example.layers, markup: false } }, notes);
  expect(ctx.drawImage).toHaveBeenCalledTimes(2);
  expect(ctx.stroke).not.toHaveBeenCalled();
  expect(ctx.strokeRect).not.toHaveBeenCalled();
  expect(ctx.fillText).not.toHaveBeenCalled();
});

it("shares caption fitting between preview and download, keeping wide and multi-line titles inside the frame", () => {
  const { ctx } = setup();
  const text = "A very long caption\n" + "🍿".repeat(82);
  const input = { ...example, text, pose: { ...example.pose, x: 0, y: 1, size: 20 } };
  const draw = (scale: number) => paintStudio(ctx as never, input, 0, 360 * scale, 640 * scale)!;
  const rect = draw(1);
  expect(rect).toEqual(draw(3));
  expect(rect.x - rect.width / 2).toBeGreaterThanOrEqual(-.0001);
  expect(rect.y + rect.height / 2).toBeLessThanOrEqual(1.0001);
  expect(rect.size).toBeLessThan(20);
  expect(contrastColor("#ffffff")).toBe("#090a0d");
  expect(contrastColor("#000000")).toBe("#ffffff");
});

it("refuses changed, detached, foreign, seeking or unloaded media", async () => {
  const { ctx, el, url } = setup();
  await expect(renderPng(el, url + "other", example, notes)).rejects.toThrow();
  el.src = "https://example.org/foreign";
  await expect(renderPng(el, el.src, example, notes)).rejects.toThrow();
  el.src = url;
  Object.defineProperty(el, "seeking", { value: true });
  await expect(renderPng(el, url, example, notes)).rejects.toThrow();
  el.remove();
  await expect(renderPng(el, url, example, notes)).rejects.toThrow();
  const image = document.body.appendChild(document.createElement("img"));
  image.src = "/image";
  await expect(renderPng(image, image.src, example, notes)).rejects.toThrow();
  expect(ctx.drawImage).not.toHaveBeenCalled();
});

it("discards an encoded PNG when the viewer changes during capture", async () => {
  const { el, url, end, png } = setup(true);
  const result = renderPng(el, url, example, notes);
  el.src = "/another";
  end(png);
  await expect(result).rejects.toThrow("Source changed");
});

it("reports canvas failure without attempting a second capture", async () => {
  const { el, url, end, ctx } = setup(true);
  const result = renderPng(el, url, example, notes);
  end(null);
  await expect(result).rejects.toThrow("No PNG");
  expect(ctx.drawImage).toHaveBeenCalledOnce();
});
