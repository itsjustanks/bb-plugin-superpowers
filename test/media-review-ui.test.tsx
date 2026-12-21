// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useComposer, type PluginComposerApi } from "@get-bb/plugin-sdk/app";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { MediaInPanel } from "../components/media-opener";
import { imageReview } from "../components/message-images";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(threadId: string, file?: string, upload = vi.fn()) {
  const close = vi.fn(() => true);
  let composer: PluginComposerApi;
  function Pane() {
    composer = useComposer();
    return <div data-pane-content="">
      <MediaInPanel threadId={threadId} />
      {file && <aside data-surface-tone="sidebar">
        <div data-file-preview-scroll-container="">
          {file.endsWith(".mp4") ? <video title={file} src="/movie?signature=private" /> :
            <button aria-label="Preview"><img alt={file} src="/preview?signature=private" /></button>}
        </div>
      </aside>}
    </div>;
  }
  const view = renderSlot({ component: Pane }, {}, {
    sdk: { projects: { attachments: { upload } } } as never,
    composer: {
      text: "Preserve me", attachmentCount: 1,
      scope: { kind: "thread", threadId, projectId: "project", environmentId: "test" },
    },
    experimental_panel: { close },
    experimental_panelTabs: { open: !!file, selectedKey: file ? "tab" : null,
      tabs: file ? [{ key:"tab", status:null, title:file, closable:true, detail:{kind:"file", path:file} }] : [] },
  });
  function action(overrides = {}) {
    return imageReview.experimental_item!({
      composer, message: { threadId, experimental_messageSeq: 25, experimental_settled: true,
        experimental_imageUrls: ["/one?signature=private", "/two?signature=private"], ...overrides },
    } as never);
  }
  return { ...view, close, action };
}

const edit = (value: string) => fireEvent.change(screen.getByLabelText("Edit request"), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("starts at BB's playhead, supports exact jumps and retains the first typed timestamp", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const view = mount("thr_time", "assets/launch.mp4");
  const original = view.container.querySelector("video")!;
  original.currentTime = 2.728;
  Object.defineProperty(original, "readyState", { value: 4 });
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const player = screen.getByRole("dialog", { name: "launch.mp4" }).querySelector("video")!;
  Object.defineProperties(player, {
    duration: { value: 36 }, readyState: { value: 4 },
    videoHeight: { value: 720 }, videoWidth: { value: 1280 },
  });
  fireEvent.loadedMetadata(player);
  expect(player.currentTime).toBe(2.728);
  const field = screen.getByLabelText("Jump to time");
  const jump = (value: string, key = "Enter") => {
    act(() => field.focus());
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key });
  };
  jump("20.125");
  expect(player.currentTime).toBe(20.125);
  expect(document.activeElement).toBe(screen.getByLabelText("Video position"));
  edit("Fade here");
  jump("31.2", "Escape");
  expect(player.currentTime).toBe(20.125);
  jump("0:30.45");
  expect(player.currentTime).toBe(30.45);
  click("Add comment");
  edit("End credits");
  click("Add to chat");
  expect(view.composer.text).toContain("[00:20.125] Fade here");
  expect(view.composer.text).toContain("[00:30.450] End credits");
  expect(view.composer.text).not.toContain("signature");
  expect(view.composer.submits).toEqual([]);
  expect(original.currentTime).toBe(30.45);
});

it("keeps annotations on dismiss and appends once to the originating draft", async () => {
  const view = mount("thr_preview", "assets/landing.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  edit("Increase contrast");
  fireEvent.keyDown(screen.getByLabelText("Edit request"), { key: "Enter", ctrlKey: true });
  click("Close review");
  expect(view.composer.text).toBe("Preserve me");
  const resume = await screen.findByRole("button", { name: "Review (1)" });
  await waitFor(() => expect(document.activeElement).toBe(resume));
  fireEvent.click(resume);
  click("Edit comment 1");
  edit("Increase contrast on the title.");
  click("Save changes");
  edit("Leave the rest alone");
  click("Add comment");
  click("Delete comment 2");
  click("Add to chat");
  expect(view.composer.text).toContain("Preserve me\n\nMedia review");
  expect(view.composer.text).toContain("assets/landing.png");
  expect(view.composer.text.match(/Increase contrast on the title\./g)).toHaveLength(1);
  expect(view.composer.text).not.toMatch(/signature|Leave the rest/);
  expect(view.composer.attachmentCount).toBe(1);
  expect(view.composer.submits).toEqual([]);
  expect(view.close).toHaveBeenCalledTimes(1);
});

it("allows settled local images in this chat, retains each draft and includes the original image index", () => {
  const view = mount("thr_gallery");
  expect(view.action({ threadId: "thr_other" })).toBeNull();
  expect(view.action({ experimental_settled: false })).toBeNull();
  expect(view.action({ experimental_imageUrls: ["https://example.org/one.jpg"] })).toBeNull();
  const menu = view.action()!;
  expect(menu.label).toBe("Annotate images");
  act(() => { void menu.run({} as never); });
  edit("First edit");
  const choose = (value: string) => fireEvent.change(screen.getByLabelText("Choose image"), { target:{ value } });
  choose("1");
  expect((screen.getByLabelText("Edit request") as HTMLTextAreaElement).value).toBe("");
  edit("Second edit");
  choose("0");
  expect((screen.getByLabelText("Edit request") as HTMLTextAreaElement).value).toBe("First edit");
  choose("1");
  click("Add to chat");
  expect(view.composer.text).toContain("Image 2 in @thread:thr_gallery#msg=25");
  expect(view.composer.text).toContain("Second edit");
  expect(view.composer.text).not.toMatch(/First edit|signature|private/);
  expect(view.composer.submits).toEqual([]);
  expect(view.close).not.toHaveBeenCalled();
});

function measureFrame() {
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    if (this.matches(".sp-review-canvas, .sp-review-surface")) return new DOMRect(10, 20, 400, 200);
    return original.call(this);
  });
}

function prepareImage() {
  const image = screen.getByRole("dialog").querySelector("img")!;
  Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 400 } });
  measureFrame();
  fireEvent.load(image);
  const surface = document.querySelector<HTMLButtonElement>(".sp-review-surface")!;
  surface.setPointerCapture = vi.fn();
  const pointer = (x: number, y: number, id = 1) =>
    ({ clientX: x + 10, clientY: y + 20, pointerId: id, pointerType: "touch", isPrimary: id === 1, button: 0 });
  function draw(cancel = false) {
    fireEvent.pointerDown(surface, pointer(100, 50));
    fireEvent.pointerMove(surface, pointer(170, 120));
    if (cancel) fireEvent.pointerCancel(surface, pointer(200, 150));
    else fireEvent.pointerUp(surface, pointer(200, 150));
  }
  return { image, surface, draw, pointer };
}
const lines = () => document.querySelectorAll(".sp-review-stroke").length;
const file = { type: "localImage", name: "review-markup.jpg", path: "attachments/review.jpg", sizeBytes: 3 };
function mockCapture() {
  vi.stubGlobal("Path2D", class { });
  const context = {
    drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), stroke: vi.fn(),
    clip: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), rect: vi.fn()
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  return vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback =>
    callback(new Blob(["abc"], { type: "image/jpeg" })));
}

it("draws in source coordinates, ignores cancellations, and can undo, redo and send text alone", async () => {
  const upload = vi.fn();
  const view = mount("thr_pen", "board.png", upload);
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const { surface, draw, pointer } = prepareImage();
  click("Red pen");
  draw(true);
  expect(lines()).toBe(0);
  draw();
  expect(lines()).toBe(1);
  expect(document.activeElement).not.toBe(screen.getByLabelText("Edit request"));
  const attach = screen.getByRole("checkbox", { name: "Attach drawing" }) as HTMLInputElement;
  expect(attach.checked).toBe(false);
  click("Expand media");
  expect(screen.getByRole("dialog").dataset.expanded).toBe("true");
  fireEvent.pointerDown(surface, pointer(30, 30));
  fireEvent.pointerUp(surface, pointer(40, 40));
  expect(lines()).toBe(2);
  click("Undo stroke");
  expect(lines()).toBe(1);
  click("Redo stroke");
  expect(lines()).toBe(2);
  click("Return to review");
  fireEvent.keyDown(surface, { key: "z", ctrlKey: true });
  expect(lines()).toBe(1);
  click("Add comment");
  expect((screen.getByRole("button", { name: "Undo stroke" }) as HTMLButtonElement).disabled).toBe(true);
  click("Add to chat");
  expect(view.composer.text).toContain("Red pen · Box (25%, 25%) to (50%, 75%)");
  expect(view.composer.text).not.toContain("signature");
  expect(upload).not.toHaveBeenCalled();
  expect(view.composer.submits).toEqual([]);
});

it("keeps a drawing on its own video frame until the user moves it", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => { });
  const view = mount("thr_player", "assets/reel.mp4");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  measureFrame();
  const video = screen.getByRole("dialog").querySelector("video")!;
  Object.defineProperties(video, {
    duration: { value: 12 }, readyState: { value: 4 },
    videoHeight: { value: 360 }, videoWidth: { value: 720 },
  });
  fireEvent.loadedMetadata(video);
  video.currentTime = 2.5;
  fireEvent.timeUpdate(video);
  click("Red pen");
  const surface = document.querySelector<HTMLButtonElement>(".sp-review-surface")!;
  fireEvent.click(surface);
  expect(lines()).toBe(1);
  video.currentTime = 5.25;
  fireEvent.timeUpdate(video);
  expect(lines()).toBe(0);
  expect(surface.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /Return to drawing/ }));
  expect(video.currentTime).toBe(2.5);
  expect(lines()).toBe(1);
  video.currentTime = 5.25;
  fireEvent.timeUpdate(video);
  click("Use playhead");
  expect(lines()).toBe(1);
  click("Add to chat");
  expect(view.composer.text).toContain("[00:05.250] Red pen");
  expect(view.composer.submits).toEqual([]);
});

it("returns from saved notes to the editor and keeps the drawing editable", async () => {
  mount("thr_revise", "poster.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const { draw } = prepareImage();
  click("Red pen");
  draw();
  click("Add comment");
  click("Notes (1)");
  expect(screen.getByRole("dialog").dataset.comments).toBe("true");
  click("Edit comment 1");
  expect(screen.getByRole("dialog").dataset.comments).toBe("false");
  expect(document.activeElement).toBe(screen.getByLabelText("Edit request"));
  click("Undo stroke");
  expect(lines()).toBe(0);
  click("Cancel");
  expect(lines()).toBe(1);
  click("Notes (1)");
  click("Delete comment 1");
  expect(lines()).toBe(0);
  expect(screen.queryByRole("checkbox", { name: "Attach drawing" })).toBeNull();
  expect(screen.getByRole("dialog").dataset.comments).toBe("false");
});

it("cancels the initial stroke on pinch and never adds a mark while panning", async () => {
  mount("thr_pinching", "pinch.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const { surface, pointer, draw } = prepareImage();
  surface.closest<HTMLElement>(".sp-review-canvas")!.setPointerCapture = vi.fn();
  click("Red pen");
  fireEvent.pointerDown(surface, pointer(100, 100));
  fireEvent.pointerDown(surface, pointer(200, 100, 2));
  fireEvent.pointerMove(surface, pointer(300, 100, 2));
  fireEvent.pointerUp(surface, pointer(300, 100, 2));
  fireEvent.pointerUp(surface, pointer(100, 100));
  expect(lines()).toBe(0);
  expect(document.querySelector<HTMLElement>(".sp-review-frame")!.style.width).toBe("800px");
  click("Pan media");
  draw();
  expect(lines()).toBe(0);
  click("Red pen");
  draw();
  const path = () => document.querySelector(".sp-review-stroke path")?.getAttribute("d");
  const d = path();
  click("Fit media");
  expect(path()).toBeTruthy();
  expect(path()).toBe(d);
});

it("attaches one marked still only when explicitly selected, preserving the original draft", async () => {
  const capture = mockCapture(), upload = vi.fn(async () => file);
  const view = mount("thr_attach", "receipt.png", upload);
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const { draw } = prepareImage();
  click("Red pen");
  draw();
  edit("Make this total larger");
  expect(screen.getByText("Text only")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Attach drawing" }));
  expect(screen.getByText("Full image")).toBeTruthy();
  expect(capture).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
  const add = screen.getByRole("button", { name: "Add to chat" });
  fireEvent.click(add);
  fireEvent.click(add);
  await waitFor(() => expect(view.close).toHaveBeenCalledTimes(1));
  expect(upload).toHaveBeenCalledTimes(1);
  expect(upload).toHaveBeenCalledWith({
    projectId: "project", clientFile: expect.any(Blob),
    filename: "review-markup.jpg", mimeType: "image/jpeg"
  });
  expect(view.composer.draft.attachments.at(-1)).toMatchObject(file);
  expect(view.composer.text).toContain("Preserve me");
  expect(view.composer.text).toContain("Make this total larger");
  expect(view.composer.text).not.toContain("signature");
  expect(view.composer.submits).toEqual([]);
});

it("keeps a failed attachment editable and can add notes alone without retrying the upload", async () => {
  mockCapture();
  const upload = vi.fn(async () => { throw new Error("signed URL suppressed"); });
  const view = mount("thr_upload_failure", "receipt.png", upload);
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const { draw } = prepareImage();
  click("Red pen");
  draw();
  edit("Check it");
  fireEvent.click(screen.getByRole("checkbox", { name: "Attach drawing" }));
  click("Add to chat");
  expect((await screen.findByRole("alert")).textContent).not.toContain("signed URL");
  expect(view.composer.text).toBe("Preserve me");
  expect(lines()).toBe(1);
  fireEvent.click(screen.getByRole("checkbox", { name: "Attach drawing" }));
  click("Add to chat");
  expect(upload).toHaveBeenCalledTimes(1);
  expect(view.composer.text).toContain("Check it");
});

it("does not add a late image upload after closing a chat image review", async () => {
  mockCapture();
  let finish!: (attachment: typeof file) => void;
  const result = new Promise<typeof file>(resolve => { finish = resolve; });
  const upload = vi.fn(() => result);
  const view = mount("thr_late", undefined, upload);
  act(() => { void view.action()!.run({} as never); });
  const { draw } = prepareImage();
  click("Red pen");
  draw();
  fireEvent.click(screen.getByRole("checkbox", { name: "Attach drawing" }));
  click("Add to chat");
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  click("Close review");
  await act(async () => { finish(file); await result; });
  expect(view.composer.text).toBe("Preserve me");
  expect(view.composer.submits).toEqual([]);
  act(() => { void view.action()!.run({} as never); });
  expect((screen.getByRole("checkbox", { name: "Attach drawing" }) as HTMLInputElement).checked).toBe(false);
});

it("wipes chat images, retains fixed decisions and appends only the open comments to the revision", () => {
  const view = mount("thr_revisions");
  const menu = view.action()!;
  const open = () => act(() => { void menu.run({} as never); });
  const choose = (index: string) => fireEvent.change(screen.getByLabelText("Choose image"), { target: { value: index } });
  open();
  click("Compare");
  expect(screen.getByText("Compare two versions")).toBeTruthy();
  click("Annotate");
  edit("Move the badge");
  click("Add comment");
  edit("Tighten spacing");
  click("Add comment");
  choose("1");
  edit("Separate unsaved revision note");
  click("Compare");
  const slider = screen.getByRole("slider", { name: "Compare original and revision" });
  expect(slider.getAttribute("aria-valuetext")).toBe("50% original");
  click("Original");
  expect(slider.getAttribute("aria-valuetext")).toBe("100% original");
  fireEvent.change(slider, { target: { value: "36" } });
  expect(document.querySelector<HTMLElement>(".sp-cut-origin")?.style.clipPath).toContain("64%");
  click("Mark fixed 1");
  expect(screen.getByText("1 open · 1 fixed")).toBeTruthy();
  click("Close review");
  open();
  choose("1");
  expect((screen.getByLabelText("Edit request") as HTMLTextAreaElement).value).toBe("Separate unsaved revision note");
  click("Compare");
  click("Reopen comment 1");
  click("Mark fixed 2");
  click("Add open to chat");
  expect(view.composer.text).toContain("Image 2 in @thread:thr_revisions#msg=25");
  expect(view.composer.text).toContain("Move the badge");
  expect(view.composer.text).not.toMatch(/Tighten|Separate|signature/);
  expect(view.composer.attachmentCount).toBe(1);
  expect(view.composer.submits).toEqual([]);
  open();
  expect(screen.getByRole("list", { name: "Saved comments" }).children).toHaveLength(2);
  choose("1");
  expect((screen.getByLabelText("Edit request") as HTMLTextAreaElement).value).toBe("Separate unsaved revision note");
  click("Compare");
  click("Clear review…");
  click("Clear this review");
  expect((screen.getByLabelText("Edit request") as HTMLTextAreaElement).value).toBe("");
  choose("0");
  expect(screen.getByRole("list", { name: "Saved comments" }).children).toHaveLength(2);
});

it("shifts an entire cut, flags a trim and accepts one replacement time without changing original notes", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  function metadata(el: HTMLVideoElement, duration: number) {
    Object.defineProperties(el, { videoHeight: { value: 540 }, videoWidth: { value: 960 },
      duration: { value: duration }, readyState: { value: 4 } });
    fireEvent.loadedMetadata(el);
  }
  const original = mount("thr_clips", "cuts/rough.mp4");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const player = screen.getByRole("dialog").querySelector("video")!;
  metadata(player, 24);
  player.currentTime = 3;
  edit("Fix type");
  click("Add comment");
  player.currentTime = 8;
  edit("Move title");
  click("Add comment");
  click("Close review");
  original.unmount();
  const view = mount("thr_clips", "cuts/second.mp4");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  click("Compare");
  const current = screen.getByLabelText("Revision", { selector: "video" }) as HTMLVideoElement;
  const prior = screen.getByLabelText("Original", { selector: "video" }) as HTMLVideoElement;
  metadata(current, 6);
  metadata(prior, 24);
  expect(prior.currentTime).toBe(3);
  const field = screen.getByLabelText("Revision time");
  fireEvent.change(field, { target: { value: "2" } });
  expect(current.currentTime).toBe(2);
  click("Align all");
  expect(screen.queryByRole("button", { name: "Add open to chat" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Move title/ }));
  expect(prior.currentTime).toBe(8);
  fireEvent.change(field, { target: { value: "15.1" } });
  expect((screen.getByRole("button", { name: "Just this note" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(field, { target: { value: "5.65" } });
  click("Just this note");
  click("Add open to chat");
  expect(view.composer.text).toContain("cuts/second.mp4");
  expect(view.composer.text).toContain("[00:02.000] Fix type");
  expect(view.composer.text).toContain("[00:05.650] Move title");
  expect(view.composer.text).not.toMatch(/rough|signature/);
  expect(view.composer.submits).toEqual([]);
});

it("restores a saved review after remount and blocks comparison if its source changed elsewhere", async () => {
  const original = mount("thr_remount", "a.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  edit("Use the new logo");
  click("Add comment");
  click("Close review");
  original.unmount();
  const again = mount("thr_remount", "a.png");
  expect(await screen.findByRole("button", { name: "Review (1)" })).toBeTruthy();
  again.unmount();
  const view = mount("thr_remount", "b.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  click("Compare");
  const old = Object.keys(localStorage).find(k => k.includes("thr_remount") && k.includes("a.png"))!;
  localStorage.removeItem(old);
  click("Add open to chat");
  expect(screen.getByRole("alert").textContent).toContain("original changed");
  expect(view.composer.text).toBe("Preserve me");
});

it("refuses to append stale open edits after the revision was fixed in another tab", async () => {
  const source = mount("thr_fixes", "original.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  edit("Remove the border");
  click("Add comment");
  click("Close review");
  source.unmount();
  const revised = mount("thr_fixes", "revised.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  click("Compare");
  click("Mark fixed 1");
  const key = Object.keys(localStorage).find(k => k.includes("thr_fixes") && k.includes("revised.png"))!;
  const fixed = localStorage.getItem(key)!;
  click("Reopen comment 1");
  localStorage.setItem(key, fixed);
  click("Add open to chat");
  expect(screen.getByRole("alert").textContent).toContain("changed elsewhere");
  expect(localStorage.getItem(key)).toBe(fixed);
  expect(revised.composer.text).toBe("Preserve me");
  expect(revised.close).not.toHaveBeenCalled();
});

it.each([true,false])("checks the exact preview capability after BB remounts the folded pane (same URL %s)", async same => {
  const view = mount(same ? "thr_fold" : "thr_replaced", "a.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  edit("Keep the note");
  click("Add comment");
  const old = view.container.querySelector("img")!;
  const replacement = old.cloneNode() as HTMLImageElement;
  if (!same) replacement.src = "/different.png";
  old.replaceWith(replacement);
  click("Add to chat");
  if (same) {
    expect(view.composer.text).toContain("Keep the note");
    expect(view.close).toHaveBeenCalledOnce();
  } else {
    expect(view.composer.text).toBe("Preserve me");
    expect(view.close).not.toHaveBeenCalled();
    click("Compare");
    expect(screen.getByRole("alert").textContent).toContain("preview or chat changed");
  }
  expect(view.composer.submits).toEqual([]);
});

const studioTab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
const titleText = (value: string) => fireEvent.change(screen.getByLabelText("Caption text"), { target: { value } });
function mockOverlay() {
  const context = {
    clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    fillText: vi.fn(), measureText: (s: string) => ({ width: s.length * 40 }),
    strokeRect: vi.fn(), roundRect: vi.fn(), beginPath: vi.fn(), fill: vi.fn(), setLineDash: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  return context;
}

it("keeps a pending note intact while dragging and nudging a caption, with explicit handoff to the draft", async () => {
  const capture = mockOverlay();
  const upload = vi.fn();
  const view = mount("thr_caption", "title.png", upload);
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  click("Studio");
  titleText("CHAPTER 1");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add as comment" }).disabled).toBe(true);
  click("Back to comments");
  const { draw, surface } = prepareImage();
  edit("Keep this note");
  click("Zoom in");
  click("Studio");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Caption" }));
  click("Fit to frame");
  expect(screen.queryByText("Fit to frame")).toBeNull();
  expect(screen.queryByRole("tab", { name: "Motion" })).toBeNull();
  expect(screen.getByLabelText<HTMLTextAreaElement>("Caption text").value).toBe("CHAPTER 1");
  expect(capture.fillText).toHaveBeenCalled();
  click("Top centre");
  draw();
  expect(lines()).toBe(0);
  expect(surface.getAttribute("data-positioning")).toBe("true");
  fireEvent.keyDown(surface, { key: "ArrowUp", shiftKey: true });
  click("Use #96f2ce");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add as comment" }).disabled).toBe(true);
  click("Back to comments");
  expect(screen.getByLabelText<HTMLTextAreaElement>("Edit request").value).toBe("Keep this note");
  click("Add comment");
  click("Studio");
  click("Add as comment");
  expect(screen.getByText(/CHAPTER 1/).textContent).toContain("50% across, 70% down");
  click("Mark note fixed 1");
  expect(screen.getByText("1 open")).toBeTruthy();
  expect(view.composer.text).toBe("Preserve me");
  click("Add to chat");
  expect(view.composer.text).toContain("CHAPTER 1");
  expect(view.composer.text).toContain("#96f2ce");
  expect(view.composer.text).not.toContain("Keep this note");
  expect(upload).not.toHaveBeenCalled();
  expect(view.composer.submits).toEqual([]);
});

it("keeps caption text and markup bound to each message image, including across close and reopen", () => {
  const view = mount("thr_studio_images");
  act(() => { void view.action()!.run({} as never); });
  click("Studio");
  titleText("Photo one");
  const choose = (value: string) => fireEvent.change(screen.getByLabelText("Choose image"), { target: { value } });
  choose("1");
  click("Studio");
  expect(screen.getByLabelText<HTMLTextAreaElement>("Caption text").value).toBe("");
  titleText("Photo two");
  studioTab("Layers");
  const markup = screen.getByRole("switch", { name: "All markup" });
  const guides = screen.getByRole<HTMLButtonElement>("switch", { name: /Safe area/ });
  fireEvent.click(guides);
  fireEvent.click(markup);
  expect(guides.disabled).toBe(true);
  fireEvent.click(markup);
  expect(guides.getAttribute("aria-checked")).toBe("true");
  click("Close review");
  act(() => { void view.action()!.run({} as never); });
  click("Studio");
  expect(screen.getByLabelText<HTMLTextAreaElement>("Caption text").value).toBe("Photo one");
  studioTab("Layers");
  expect(screen.getByRole("switch", { name: /Safe area/ }).getAttribute("aria-checked")).toBe("false");
  choose("1");
  click("Studio");
  expect(screen.getByLabelText<HTMLTextAreaElement>("Caption text").value).toBe("Photo two");
  expect(view.composer.text).toBe("Preserve me");
});

it("loops the chosen comment, steps from the final frame, disarms outside the loop and jumps between keys", async () => {
  mockOverlay();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  mount("thr_studio_motion", "film.mp4");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  measureFrame();
  const player = screen.getByRole("dialog").querySelector("video")!;
  Object.defineProperties(player, { duration: { value: 11.8 }, readyState: { value: 4 },
    videoHeight: { value: 540 }, videoWidth: { value: 960 } });
  fireEvent.loadedMetadata(player);
  const go = (ms: number) => fireEvent.change(screen.getByLabelText("Video position"), { target: { value: ms } });
  go(5800);
  edit("Cut here");
  click("Add comment");
  go(11200);
  edit("Pause");
  click("Add comment");
  click("Comment 1 at 00:05.800");
  click("Loop around selected comment");
  expect(player.currentTime).toBe(4.3);
  expect(player.play).toHaveBeenCalledOnce();
  click("Comment 2 at 00:11.200");
  expect(player.currentTime).toBe(11.2);
  expect(screen.getByText("9.7–11.8 s")).toBeTruthy();
  go(1000);
  expect(screen.getByRole("button", { name: "Loop around playhead" }).getAttribute("aria-pressed")).toBe("false");
  go(3600);
  click("Loop around playhead");
  expect(player.currentTime).toBe(2.1);
  click("Stop looping");
  click("Set frame rate");
  fireEvent.change(screen.getByRole("combobox", { name: "Frame rate" }), { target: { value: "10" } });
  go(11800);
  click("Previous frame");
  expect(player.currentTime).toBe(11.6);
  click("Next frame");
  expect(player.currentTime).toBe(11.7);
  studioTab("Caption");
  titleText("Movement");
  click("Top left");
  studioTab("Motion");
  click("Add keyframe");
  go(3000);
  studioTab("Caption");
  click("Bottom right");
  studioTab("Motion");
  expect(screen.queryByRole("group", { name: "Comment markers" })).toBeNull();
  click("Timeline keyframe at 00:11.700");
  expect(player.currentTime).toBe(11.7);
  click("Timeline keyframe at 00:03.000");
  expect(player.currentTime).toBe(3);
  click("Go to keyframe 00:11.700");
  expect(player.currentTime).toBe(11.7);
  click("Remove keyframe");
  expect(screen.queryByRole("button", { name: "Go to keyframe 00:11.700" })).toBeNull();
  expect(screen.getByRole("button", { name: "Go to keyframe 00:03.000" })).toBeTruthy();
  click("Back to comments");
  expect(screen.getByRole("group", { name: "Comment markers" })).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Motion markers" })).toBeNull();
});

it("lets clean mode hide every layer and cancels a pending PNG on close", async () => {
  mockOverlay();
  const view = mount("thr_studio_download", "photo.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const { image, draw } = prepareImage();
  Object.defineProperty(image, "complete", { value: true });
  click("Red pen");
  draw();
  expect(lines()).toBe(1);
  click("Studio");
  titleText("Hidden for clean");
  studioTab("Export");
  expect(lines()).toBe(1);
  click("Clean");
  expect(lines()).toBe(0);
  expect(document.querySelector(".sp-studio-overlay")).toBeNull();
  const context = { drawImage: vi.fn() };
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(context as never);
  let finish!: BlobCallback;
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(cb => { finish = cb; });
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  click("Download clean PNG");
  expect(context.drawImage).toHaveBeenCalledOnce();
  click("Close review");
  await act(async () => { finish(new Blob(["example"], { type: "image/png" })); });
  expect(download).not.toHaveBeenCalled();
  expect(view.composer.text).toBe("Preserve me");
});
