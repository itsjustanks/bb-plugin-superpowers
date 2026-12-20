// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { PinnedOutputs } from "../components/pinned-outputs";
import { changeOutput, outputKey, outputTitle, readOutputs, reviewOutput, type OutputTarget } from "../lib/output-pins";
import type { DraftOwner } from "../lib/composer-action";

afterEach(cleanup);

function store() {
  const all: Record<string, Record<string, unknown>> = {};
  const current = (id: string) => all[id] ??= { mainChatId: "existing" };
  const getPluginMetadata = vi.fn(async ({ threadId }: { threadId: string }) => ({ ...current(threadId) }));
  const updatePluginMetadata = vi.fn(async ({ threadId, set, remove = [] }: {
    threadId: string; set?: Record<string,unknown>; remove?: string[];
  }) => {
    const meta = current(threadId);
    Object.assign(meta, set);
    for (const key of remove) delete meta[key];
    return { ...meta };
  });
  const threads = { getPluginMetadata, updatePluginMetadata } as never;
  return { current, threads, sdk: { threads }, getPluginMetadata, updatePluginMetadata };
}

const msg: OutputTarget = { kind: "message", role: "assistant", seq: 31 };
const file: OutputTarget = { kind: "workspace", path: "proof/final.mp4", environmentId: "env1" };
const stored: OutputTarget = { kind: "thread-storage", path: "designs/b.png" };

it("pins only explicit files in the review owner’s checkout or thread storage", () => {
  const owner = { kind: "thread", threadId: "abc", key: "draft", projectId: "project", environmentId: "env1" } as DraftOwner;
  const media = { kind: "video", path: "proof/final.mp4", tab: "t", opener: "file-manager" } as const;
  const source = { kind: "workspace", threadId: "abc", projectId: null, environmentId: "env1" } as const;
  expect(reviewOutput(owner, media)).toBeUndefined();
  expect(reviewOutput(owner, { ...media, source })).toEqual(file);
  expect(reviewOutput(owner, { ...media, source: { ...source, kind: "thread-storage" } })).toMatchObject({ kind: "thread-storage" });
  for (const bad of [{ threadId: "other" }, { environmentId: "env2" }, { projectId: "other" },
    { environmentId: null }, { experimental_hostId: "other" }, { kind: "host" as const }]) {
    expect(reviewOutput(owner, { ...media, source: { ...source, ...bad } })).toBeUndefined();
  }
});
function mount(h: ReturnType<typeof store>, compact = false, environmentId = "env1") {
  const preview = vi.fn(() => true);
  const leave = vi.fn();
  const view = renderSlot({ component: () =>
    <PinnedOutputs threadId="abc" environmentId={environmentId} leave={leave} card={compact} />
  }, {}, {
    sdk: h.sdk as never, openFilePreview: preview,
    conversationOutlines: { abc: { assistant: [
      { id: "original", messageSeq: 31, role: "assistant", preview: "**Cut approved** More information.", senderThreadId: null, attachmentSummary: null },
    ], user: [] } },
  });
  return { ...view, leave, preview };
}

it("uses a compact text label for Markdown previews, including clipped links", () => {
  expect(outputTitle("## [Release](https://example.org/releases/2)\nOther notes")).toBe("Release");
  expect(outputTitle("**[Approved](https://example.org/?token=example")).toBe("Approved");
  expect(outputTitle(" **Cut ready** now available. ")).toBe("Cut ready");
  expect(outputTitle("Final_result_v2")).toBe("Final_result_v2");
  expect(outputTitle("x".repeat(512))).toHaveLength(96);
});

it("pins a settled message once, preserving other metadata and storing no body or preview URL", async () => {
  const plugin = await loadPluginApp(app);
  const action = plugin.messageActions.find(a => a.id === "pin-output")!;
  expect(action.experimental_placement).toBe("menu");
  expect(plugin.threadContextItems.some(item => item.id === "pinned-outputs")).toBe(true);
  const h = store();
  const message = { threadId: "abc", role: "assistant", experimental_messageSeq: 31, experimental_settled: true,
    text: "private body", experimental_imageUrls: ["/picture?token=secret"] };
  const item = (patch = {}) => action.experimental_item!({ sdk: h.sdk, message: { ...message, ...patch } } as never);
  for (const patch of [{experimental_settled:false}, {experimental_messageSeq:0}, {experimental_messageSeq:2.3}, {role:"system"}])
    expect(item(patch)).toBeNull();
  const view = mount(h, true);
  expect(screen.queryByText("Pinned outputs")).toBeNull();
  await act(async () => { await item()!.run({} as never); await item()!.run({} as never); });
  expect(h.updatePluginMetadata).toHaveBeenCalledTimes(1);
  expect(h.current("abc").mainChatId).toBe("existing");
  expect(readOutputs(h.current("abc"))).toMatchObject([{ target: msg }]);
  expect(JSON.stringify(h.current("abc"))).not.toMatch(/private|token|secret/);
  expect(readOutputs(h.current("another"))).toEqual([]);
  fireEvent.click(await screen.findByText("Cut approved"));
  expect(view.inspection.navigateCalls).toEqual([{ method: "toThread", threadId: "abc", options: { messageSeq: 31 } }]);
  expect(view.composer.submits).toEqual([]);
});

it("renames and removes only the selected pin and keeps the thread file address across remounts", async () => {
  const h = store();
  await changeOutput(h.threads, "abc", { kind: "pin", target: stored });
  await changeOutput(h.threads, "abc", { kind: "pin", target: file });
  const view = mount(h);
  fireEvent.click(await screen.findByRole("button", { name: "Rename b.png" }));
  const input = screen.getByLabelText("Output label");
  fireEvent.change(input, { target: { value: "Shipped preview" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await screen.findByRole("button", { name: "Unpin Shipped preview" });
  fireEvent.click(screen.getByRole("button", { name: "Unpin final.mp4" }));
  await waitFor(() => expect(readOutputs(h.current("abc"))).toHaveLength(1));
  view.unmount();
  const reopened = mount(h);
  fireEvent.click(await screen.findByRole("button", { name: /Shipped preview.*This chat/ }));
  expect(reopened.preview).toHaveBeenCalledWith({ target: { ...stored, threadId: "abc" }, location: null });
  expect(reopened.leave).toHaveBeenCalledOnce();
  expect(h.current("abc").mainChatId).toBe("existing");
});

it("rejects cross-checkout opens, unsafe paths, stale unpins and unrelated metadata", async () => {
  const h = store();
  for (const path of ["/private", "../secret", "https://example.com", "file:local", "bad\\path"])
    expect(outputKey({ ...file, path })).toBeUndefined();
  h.current("abc")["pinned-output:broken"] = { at: 1 };
  await changeOutput(h.threads, "abc", { kind: "pin", target: file });
  const pin = readOutputs(h.current("abc"))[0]!;
  expect(await changeOutput(h.threads, "abc", { kind: "rename", pin, label: "Final" })).toBe("renamed");
  expect(await changeOutput(h.threads, "abc", { kind: "unpin", pin })).toBe("changed");
  expect(h.updatePluginMetadata).toHaveBeenCalledTimes(2);
  const view = mount(h, false, "env2");
  fireEvent.click(await screen.findByRole("button", { name: /Final.*Workspace/ }));
  expect(view.preview).not.toHaveBeenCalled();
  expect(view.leave).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toMatch(/different checkout/);
});

it("caps pins without deleting anything and keeps uncertain writes explicit", async () => {
  const h = store();
  const meta = h.current("abc");
  for (let seq=1; seq<=32; seq++) meta[outputKey({ ...msg, seq })!] = { at: seq };
  expect(await changeOutput(h.threads, "abc", { kind: "pin", target: file })).toBe("full");
  expect(readOutputs(meta)).toHaveLength(32);
  h.updatePluginMetadata.mockRejectedValueOnce(Error("uncertain"));
  expect(await changeOutput(h.threads, "abc", { kind: "unpin", pin: readOutputs(meta)[0]! })).toBe("unavailable");
  expect(h.updatePluginMetadata).toHaveBeenCalledTimes(1);
});
