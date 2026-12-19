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

function mount(threadId: string, file?: string) {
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
