// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ExperimentalPanelTabs, PluginFileOpenerSource } from "@get-bb/plugin-sdk/app";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { MediaInPanel, MediaOpener } from "../components/media-opener";
import { COMPACT_VIEWPORT_QUERY } from "../components/ui/hooks/use-compact-viewport";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const clip = "assets/sample.mp4";
const scope = { kind: "thread" as const, threadId: "thr_fold", projectId: "project", environmentId: "work" };
const source: PluginFileOpenerSource = { ...scope, kind: "workspace" };
const src = "/file?private-preview=1";
type Opener = "native" | "file-manager" | "superpowers";

function mount(opener: Opener, path = clip) {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const query = new EventTarget();
  vi.stubGlobal("matchMedia", (key: string) => key === COMPACT_VIEWPORT_QUERY ? query : new EventTarget());
  const tab = { key: "preview", title: "Sample", status: null, closable: true };
  const state: ExperimentalPanelTabs = { open: true, selectedKey: tab.key, tabs: [{ ...tab, detail: opener === "native" ?
    { kind: "file", path } : { kind: "plugin", pluginId: opener, params: { path, source } as never,
      tab: { id: opener === "file-manager" ? "file-opener:preview" : "file-opener:media-review",
        context: { kind: "thread" }, availability: "action" } } }] };
  let update: (showing: boolean) => void;
  const close = vi.fn(() => true);
  function Original() {
    return <div data-file-preview-scroll-container="">
      {path.endsWith(".png") ? <button aria-label="Full size"><img src={src} alt={path} /></button> :
        <video src={src} title={path} />}
    </div>;
  }
  function Pane() {
    const [visible, setVisible] = useState(true);
    update = setVisible;
    return <div data-pane-content="">
      <MediaInPanel threadId={scope.threadId} />
      {visible && <aside data-surface-tone="sidebar">
        {opener === "superpowers" ? <MediaOpener path={path} source={source} Original={Original} /> :
          opener === "native" ? <Original /> :
          <><div><button data-testid="fm-open-location" /></div>
          <div data-testid="fm-opener-body"><video src={src} title={path} /></div></>}
      </aside>}
    </div>;
  }
  const view = renderSlot({ component: Pane }, {}, {
    composer: { text: "First line", scope },
    experimental_panel: { close },
    experimental_panelTabs: state,
  });
  function panel(visible: boolean, resize = true) {
    act(() => {
      if (resize) query.dispatchEvent(new Event("change"));
      state.open = visible;
      update(visible);
    });
  }
  return { ...view, panel, close, state };
}

async function review() {
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const dialog = screen.getByRole("dialog");
  const player = dialog.querySelector("video")!;
  Object.defineProperties(player, {
    readyState: {value: 4}, duration: {value: 12}, videoHeight: {value: 540}, videoWidth: {value: 960},
  });
  fireEvent.loadedMetadata(player);
  player.currentTime = 2.75;
  fireEvent.timeUpdate(player);
  change("Edit request", "Keep the reaction");
  return { dialog, player };
}

it.each(["native", "file-manager", "superpowers"] as const)(
  "keeps one %s review and the same player, note and caption across drawer remounts", async opener => {
    const view = mount(opener);
    const { dialog, player } = await review();
    click("Studio");
    change("Caption text", "Two seconds later");
    for (const visible of [false, true, false, true]) {
      view.panel(visible);
      expect(screen.getByRole("dialog")).toBe(dialog);
      expect(dialog.querySelector("video")).toBe(player);
      expect(player.currentTime).toBe(2.75);
      expect(screen.getByLabelText<HTMLTextAreaElement>("Caption text").value).toBe("Two seconds later");
    }
    click("Back to comments");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Edit request").value).toBe("Keep the reaction");
    const reattached = view.container.querySelector("aside video") as HTMLVideoElement;
    Object.defineProperty(reattached, "readyState", {value:4});
    click("Add to chat");
    expect(reattached.currentTime).toBe(2.75);
    expect(view.composer.text).toContain("Keep the reaction");
    expect(view.composer.text).not.toContain("private-preview");
    expect(view.composer.submits).toEqual([]);
    expect(view.close).toHaveBeenCalledOnce();
  },
);

it("can add open edits while BB keeps the same tab selected behind the folded viewer", async () => {
  const view = mount("superpowers");
  await review();
  view.panel(false);
  click("Add to chat");
  expect(view.composer.text).toContain("Keep the reaction");
  expect(view.composer.text).toMatch(/^First line/);
  expect(view.composer.submits).toEqual([]);
  expect(view.close).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  view.panel(true);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("preserves an image and its draft when folding a chat with a still open", async () => {
  const view = mount("superpowers", "assets/frame.png");
  fireEvent.click(await screen.findByRole("button", { name: "Annotate" }));
  const image = screen.getByRole("dialog").querySelector("img")!;
  Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 400 } });
  fireEvent.load(image);
  change("Edit request", "Leave room for the headline");
  view.panel(false);
  expect(screen.getByRole("dialog").querySelector("img")).toBe(image);
  click("Add to chat");
  expect(view.composer.text).toContain("Leave room for the headline");
  expect(view.composer.text).not.toContain("private-preview");
  expect(view.composer.submits).toEqual([]);
  expect(view.close).not.toHaveBeenCalled();
});

it.each(["no resize", "other tab", "tab closed", "other preview", "changed player", "changed source"] as const)(
  "leaves a copyable review without writing on a stale binding (%s)", async reason => {
    const view = mount("superpowers");
    const original = view.container.querySelector("video")!;
    const { player } = await review();
    view.panel(false, reason !== "no resize");
    if (reason === "other tab") view.state.selectedKey = "another";
    if (reason === "tab closed") view.state.tabs = [];
    if (reason === "other preview") view.state.tabs = [{ ...view.state.tabs[0]!, detail: {kind:"file", path: clip} }];
    if (reason === "changed player") player.src = "/another";
    if (reason === "changed source") original.src = "/another";
    click("Add to chat");
    expect(screen.getByText(/Preview changed/)).toBeTruthy();
    expect(screen.getByRole("button", { name:"Copy review" })).toBeTruthy();
    expect(screen.queryByRole("button", { name:"Add to chat" })).toBeNull();
    expect(view.composer.text).toBe("First line");
    expect(view.composer.submits).toEqual([]);
    expect(view.close).not.toHaveBeenCalled();
  },
);
