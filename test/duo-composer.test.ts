// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { mountPhoneSpacing } from "../components/phone-spacing";
import { touchQuery } from "../hooks/use-touch-layout";

let plugin: AbortController | undefined;
afterEach(() => {
  plugin?.abort();
  document.body.replaceChildren();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const viewport = Object.assign(new EventTarget(), { scale: 1 });
  vi.stubGlobal("visualViewport", viewport);
  let touch = true;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: touch && query === touchQuery }));
  const frames = new Set<FrameRequestCallback>();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { frames.add(cb); return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { frames.clear(); });
  const flush = () => { for (const cb of frames) { frames.delete(cb); cb(0); } };

  document.body.innerHTML = `<div data-bb-plugin="bb--composer">
    <form data-promptbox><div data-promptbox-editor-scroll>
      <div tabindex="0" contenteditable="true">Keep this draft</div>
    </div></form></div>`;
  const form = document.querySelector("form")!;
  const editor = document.querySelector<HTMLElement>("[contenteditable]")!;
  const area = editor.parentElement!;
  Object.defineProperty(editor, "isContentEditable", { value: true });
  Object.defineProperties(area, { clientHeight: { value: 80 }, scrollHeight: { value: 400 } });
  area.getBoundingClientRect = () => new DOMRect(0, 100, 200, 80);
  editor.focus();
  const selection = document.getSelection()!;
  selection.collapse(editor.firstChild, 3);
  let cursorTop = 200;
  selection.getRangeAt(0).getBoundingClientRect = () => new DOMRect(0, cursorTop, 1, 20);

  plugin = new AbortController();
  mountPhoneSpacing({ signal: plugin.signal });
  const resize = () => {
    window.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("resize"));
  };
  return { editor, area, form, selection, frames, resize, flush, viewport,
    toMouse() { touch = false; }, cursorAbove() { cursorTop = 90; } };
}

it("coalesces keyboard and window resize, keeping the insertion point in the editor", () => {
  const { resize, flush, frames, editor, area, selection, cursorAbove } = setup();
  resize();
  expect(frames.size).toBe(1);
  flush();
  expect(area.scrollTop).toBe(46);
  cursorAbove();
  resize();
  flush();
  expect(area.scrollTop).toBe(30);
  expect(document.activeElement).toBe(editor);
  expect(selection.anchorOffset).toBe(3);
  expect(editor.textContent).toBe("Keep this draft");
  expect(document.body.scrollTop).toBe(0);
});

it("leaves ranges, composition, zoom, stock compact and recording controls alone", () => {
  const { resize, flush, area, editor, form, selection, viewport } = setup();
  for (const attr of ["data-promptbox-voice-active", "data-promptbox-compact"]) {
    form.setAttribute(attr, "");
    resize();
    flush();
    form.removeAttribute(attr);
  }
  viewport.scale = 1.4;
  resize();
  flush();
  viewport.scale = 1;
  resize();
  editor.dispatchEvent(new Event("compositionstart", { bubbles: true }));
  flush();
  editor.dispatchEvent(new Event("compositionend", { bubbles: true }));
  selection.selectAllChildren(editor);
  resize();
  flush();
  expect(selection.toString()).toBe("Keep this draft");
  expect(area.scrollTop).toBe(0);
});

it("takes no action on desktop, in a different composer, or after the preference turns off", () => {
  const { resize, flush, area, form, frames, toMouse } = setup();
  const root = form.parentElement!;
  root.dataset.bbPlugin = "other-composer";
  resize();
  expect(frames.size).toBe(0);
  root.dataset.bbPlugin = "bb--composer";
  resize();
  toMouse();
  flush();
  resize();
  expect(frames.size).toBe(0);
  expect(area.scrollTop).toBe(0);
});

it("cancels pending adjustments on opt-out and reload", () => {
  const { resize, flush, area, frames } = setup();
  resize();
  const key = "superpowers/phone-composer";
  localStorage.setItem(key, "off");
  window.dispatchEvent(new StorageEvent("storage", { key }));
  flush();
  expect(area.scrollTop).toBe(0);
  localStorage.setItem(key, "on");
  window.dispatchEvent(new StorageEvent("storage", { key }));
  resize();
  expect(frames.size).toBe(1);
  plugin!.abort();
  resize();
  expect(frames.size).toBe(0);
  expect(document.querySelector("style[data-superpowers]")).toBeNull();
});
