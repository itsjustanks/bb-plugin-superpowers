// @vitest-environment jsdom
import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import type { ExperimentalMessageActionItemInput } from "@get-bb/plugin-sdk/app";
import { expect, it, vi } from "vitest";
import plugin from "../app";

const errors = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: errors } }));

async function fixture() {
  const loaded = await loadPluginApp(plugin);
  const registration = loaded.messageActions.find(a => a.id === "interactive-reply")!;
  const message = {
    id: "answer", role: "assistant", text: "Private payload stays here",
    threadId: "thread_one", experimental_messageSeq: 53, experimental_settled: true,
  };
  const composer = {
    key: "thread-draft", text: "Keep this  ", isSubmitting: false,
    scope: { kind:"thread", threadId: "thread_one", projectId: "p", environmentId:"local" },
    insert: vi.fn(), focus: vi.fn(), submit: vi.fn(), replace: vi.fn(),
  };
  function get(target: typeof composer | null = composer) {
    return registration.experimental_item!({ composer: target, message } as unknown as ExperimentalMessageActionItemInput<undefined>);
  }
  return { registration, message, composer, get };
}

it("offers a menu action only for a settled reply in this chat", async () => {
  const { registration, message, composer, get } = await fixture();
  expect(registration.experimental_placement).toBe("menu");
  expect(registration.experimental_surfaces).toEqual(["thread-view"]);
  expect(get(null)).toBeNull();
  for (const patch of [{role:"user"}, {experimental_settled:false}, {experimental_messageSeq:0},
    {threadId:"other"}, {experimental_messageSeq:1.2}, {text:""}]) {
    const prior = {...message};
    Object.assign(message,patch);
    expect(get()).toBeNull();
    Object.assign(message,prior);
  }
  composer.scope.kind = "queued-message";
  expect(get()).toBeNull();
  expect(composer.insert).not.toHaveBeenCalled();
});

it("targets the exact message without copying its body, opening a server or submitting", async () => {
  const { composer, get } = await fixture();
  const item = get()!;
  const confirm = vi.fn();
  expect(composer.insert).not.toHaveBeenCalled();
  item.run({invokedFrom:"menu",confirm});
  expect(composer.insert).toHaveBeenCalledOnce();
  const [prompt,options] = composer.insert.mock.calls[0]!;
  expect(options).toEqual({at:"end"});
  expect(prompt).toMatch(/^\n\n/);
  expect(prompt).toContain("@thread:thread_one#msg=53");
  expect(prompt).toContain("mcp-result");
  expect(prompt.indexOf("Gen UI card")).toBeLessThan(prompt.indexOf("mcp-result"));
  expect(prompt).toContain("Slashy");
  expect(prompt).toContain("without opening links or creating pages");
  expect(prompt).toContain("Don’t call tools");
  expect(prompt).not.toContain("Private payload");
  expect(composer.submit).not.toHaveBeenCalled();
  expect(composer.replace).not.toHaveBeenCalled();
  expect(confirm).toHaveBeenCalledOnce();
});

it("requests in-chat evidence for a mixed status update without copying its private links",async()=>{
  const {composer,message,get}=await fixture();
  message.text="Roles checked. [Preview](https://preview.example/login) [Saved draft](https://mail.example/edit?item=private)";
  get()!.run({invokedFrom:"menu",confirm:vi.fn()});
  const [prompt]=composer.insert.mock.calls[0]!;
  expect(prompt).toContain("@thread:thread_one#msg=53");
  expect(prompt).toContain("Skip login links");
  expect(prompt).toContain("Open in Slashy for a verified matching open_in_slashy");
  expect(prompt).toContain("Copy draft");
  expect(prompt).toContain("confirmed sign-in");
  expect(prompt).toContain("missing");
  expect(prompt).not.toMatch(/https:|preview\.example|mail\.example|item=private/);
  expect(composer.submit).not.toHaveBeenCalled();
});

it("does nothing in a stale pane, changed environment, new draft or closed editor", async () => {
  const { composer, get } = await fixture();
  const item = get()!;
  const confirm = vi.fn();
  const run = () => item.run({invokedFrom:"menu",confirm});
  for (const patch of [{threadId:"other"}, {projectId:"other"}, {kind:"queued-message"}, {environmentId:"moved"}]) {
    const prior = {...composer.scope};
    Object.assign(composer.scope,patch);
    run();
    Object.assign(composer.scope,prior);
  }
  composer.key = "another"; run();
  composer.key = "thread-draft"; composer.isSubmitting = true; run();
  expect(composer.insert).not.toHaveBeenCalled();
  composer.isSubmitting = false;
  composer.insert.mockImplementationOnce(() => {throw Error("closed")});
  run();
  expect(errors).toHaveBeenCalled();
  expect(composer.focus).not.toHaveBeenCalled();
  expect(composer.submit).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});
