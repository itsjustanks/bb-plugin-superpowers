// @vitest-environment jsdom
import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import type { ExperimentalComposerActionContext, PluginComposerApi } from "@get-bb/plugin-sdk/app";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import app from "../app";
import { subthreadMenu as action, sendSeparately } from "../lib/subthread-send";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());

const pick = {
  providerId: "provider", model: "model", permissionMode: "auto", reasoningLevel: "high", serviceTier: "default",
} as const;
const parent = {
  id: "thr_parent", projectId: "proj_p", environmentId: "env_here" as string | null,
  providerId: "provider", canSpawnChild: true, archivedAt: null, deletedAt: null, visibility: "visible",
};
const child = { ...parent, id: "thr_child", parentThreadId: parent.id };
const text = "🙂 @work and @A  \n";
function fixture() {
  const get = vi.fn(async () => ({ ...parent }));
  const spawn = vi.fn(async () => ({ ...child }));
  const submit = vi.fn();
  const toThread = vi.fn();
  const scope = { kind: "thread", threadId: parent.id, projectId: parent.projectId, environmentId: parent.environmentId };
  let draft: PluginComposerApi["draft"] = {
    text,
    mentions: [
      { from: 3, to: 8, kind: "plugin", label: "Work", provider: "source", pluginId: "example", id: "a:b" },
      { from: 13, to: 15, kind: "thread", label: "A", threadId: "thr_a", projectId: "proj_p" },
    ],
    attachments: [
      { type: "localImage", sourceProjectId: "proj_a", path: "a.png", name: "A" },
      { type: "localFile", hostId: "host_1", path: "/tmp/file", name: "file", mimeType: "text/plain", sizeBytes: 13 },
    ],
  };
  const replace = vi.fn((next: (now: typeof draft) => typeof draft) => {
    draft = next({ ...draft }); // BB supplies the unwrapped snapshot
  });
  const composer = {
    scope, key: "draft", isSubmitting: false, isEmpty: false, isSubmittingBlocked: false,
    replace, submit, get draft() { return draft; }, selection: { ...pick },
  };
  const ctx = { composer, sdk: { threads: { get, spawn } }, navigate: { toThread } } as unknown as ExperimentalComposerActionContext;
  return {
    composer, get, replace, spawn, submit, toThread, ctx,
    edit: (change: Partial<typeof draft>) => { draft = { ...draft, ...change }; },
    run: async () => action.run(ctx),
  };
}
describe("the Send menu", () => {
  it("contributes only to ordinary thread drafts, leaving the host's default submit alone", async () => {
    const loaded = await loadPluginApp(app);
    const hosts = loaded.composerCustomizations.filter(c => c.sendMenu?.some(i => i.id === action.id));
    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.scopes).toEqual(["thread"]);
    expect(hosts[0]?.sendMenu?.[0]?.label).toBe("Send as new subthread");
  });

  it("starts one child using the selected settings and native mention and file shapes", async () => {
    const f = fixture();
    const file = f.composer.draft.attachments[1];
    await Promise.all([f.run(), f.run()]);
    expect(f.spawn).toHaveBeenCalledTimes(1);
    expect(f.spawn).toHaveBeenCalledWith({
      parentThreadId: parent.id, projectId: parent.projectId, parentNotifications: "auto", visibility: "visible",
      environment: { type: "reuse", environmentId: parent.environmentId }, ...pick,
      input: [
        { text, type: "text", mentions: [
          { start: 3, end: 8, resource: { kind: "plugin", pluginId: "example", itemId: "source:a:b", label: "Work" } },
          { start: 13, end: 15, resource: { kind: "thread", threadId: "thr_a", projectId: "proj_p", label: "A" } },
        ] },
        { type: "localImage", sourceProjectId: "proj_a", path: "a.png" }, file,
      ],
    });
    expect(f.submit).not.toHaveBeenCalled();
    expect(f.composer.draft).toEqual({ text: "", mentions: [], attachments: [] });
    expect(f.toThread).not.toHaveBeenCalled();
    const linkAction = vi.mocked(toast.success).mock.calls[0]![1]?.action;
    if (!linkAction || typeof linkAction !== "object" || !("onClick" in linkAction)) throw new Error("Missing action");
    linkAction.onClick({} as React.MouseEvent<HTMLButtonElement>);
    expect(f.toThread).toHaveBeenCalledWith(child.id);
  });

  it.each(["new-thread", "threads", "queued-message", "sent-message"])("ignores %s", async kind => {
    const f = fixture();
    f.composer.scope.kind = kind;
    expect(typeof action.disabled === "function" && action.disabled(f.ctx.composer)).toBe(true);
    await f.run();
    expect(f.get).not.toHaveBeenCalled();
  });

  it.each([{isSubmitting:true}, {isSubmittingBlocked:true}, {isEmpty:true}, {selection:null},
    {selection:{...pick, permissionMode:undefined}}, {selection:{...pick, model:undefined}}])("rejects incomplete drafts %#", async changes => {
    const f = fixture();
    Object.assign(f.composer, changes);
    await f.run();
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.replace).not.toHaveBeenCalled();
  });

  it.each(["draft","selection","key","environment","parent","archive","hidden","thread storage"])("does not send after a change to %s", async kind => {
    const f = fixture();
    if (kind === "thread storage") f.edit({mentions: [{from:3, to:8, kind:"path", path:"work", label:"work", entryKind:"file", source:"thread-storage"}]});
    if (kind === "parent") f.get.mockResolvedValue({ ...parent, id: "thr_other" });
    if (kind === "archive") f.get.mockResolvedValue({ ...parent, archivedAt: 5 as never });
    if (kind === "hidden") f.get.mockResolvedValue({ ...parent, visibility: "hidden" });
    const request = f.run();
    if (kind === "draft") f.edit({text:"new"});
    if (kind === "selection") f.composer.selection = { ...pick };
    if (kind === "key") f.composer.key = "other";
    if (kind === "environment") f.composer.scope.environmentId = "env_other";
    await request;
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.replace).not.toHaveBeenCalled();
  });

  it("keeps new edits and attachments while the child is starting", async () => {
    const f = fixture();
    f.spawn.mockImplementation(async () => {
      f.edit({ text:"next draft", mentions:[] });
      return child;
    });
    await f.run();
    expect(f.composer.draft.text).toBe("next draft");
    expect(f.composer.draft.attachments).toHaveLength(2);
    expect(f.replace).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalled();
  });

  it("starts a separate root with no parent, preserving the chosen provider and workspace", async () => {
    const f = fixture();
    f.spawn.mockResolvedValue({...child, parentThreadId:null as never});
    await Promise.all([sendSeparately(f.ctx, "root"), f.run()]);
    expect(f.spawn).toHaveBeenCalledOnce();
    const sent = vi.mocked(f.ctx.sdk.threads.spawn).mock.calls[0]![0];
    expect(sent).toMatchObject({...pick,projectId:parent.projectId,environment:{type:"reuse",environmentId:parent.environmentId}});
    expect(sent).not.toHaveProperty("parentThreadId");
    expect(sent).not.toHaveProperty("parentNotifications");
    expect(f.replace).toHaveBeenCalledOnce();
    expect(f.submit).not.toHaveBeenCalled();
  });
  it("preserves the draft on an unexpected parent and refuses automatic retries",async()=>{
    const f=fixture();
    await sendSeparately(f.ctx,"root");
    await sendSeparately(f.ctx,"root");
    expect(f.spawn).toHaveBeenCalledOnce();
    expect(f.replace).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Check your chats"));
  });

  it("does not attempt a spawn or lock the draft if BB limits nesting", async () => {
    const f = fixture();
    f.get.mockResolvedValueOnce({ ...parent, canSpawnChild: false });
    await f.run();
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.replace).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("nest another"));
    await f.run();
    expect(f.spawn).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("accepts a server-run child, parent workspace present %s", async hasWorkspace => {
    const f = fixture();
    if (!hasWorkspace) {
      f.composer.scope.environmentId = null;
      f.get.mockResolvedValue({ ...parent, environmentId: null });
    }
    f.spawn.mockResolvedValue({ ...child, environmentId: null });
    await f.run();
    expect(f.spawn).toHaveBeenCalledWith(expect.objectContaining({
      environment: hasWorkspace ? { type: "reuse", environmentId: parent.environmentId } : { type: "project-default" },
    }));
    expect(f.replace).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledOnce();
  });

  it("never guesses a workspace when changing providers from an unbound parent", async () => {
    const f = fixture();
    f.composer.scope.environmentId = null;
    f.get.mockResolvedValue({ ...parent, environmentId: null, providerId: "different" });
    await f.run();
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.replace).not.toHaveBeenCalled();
  });

  it.each(["lost reply","other parent","other checkout","other provider"])("keeps the draft without retrying on %s", async reason => {
    const f = fixture();
    if (reason === "lost reply") f.spawn.mockRejectedValue(new Error("dropped"));
    if (reason === "other parent") f.spawn.mockResolvedValue({...child,parentThreadId:"other"});
    if (reason === "other checkout") f.spawn.mockResolvedValue({...child,environmentId:"other"});
    if (reason === "other provider") f.spawn.mockResolvedValue({...child,providerId:"other"});
    await f.run();
    await f.run();
    expect(f.replace).not.toHaveBeenCalled();
    expect(f.spawn).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Check child threads"));
  });
});
