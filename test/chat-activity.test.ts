import { describe, expect, it } from "vitest";
import { chatActivity, reasonFor } from "../lib/chat-activity";
import { buildChats } from "../lib/model";
import { thread } from "./fixtures";

describe("One badge, one reachable chat", () => {
  const sample = [thread("parent"), thread("working", { parentThreadId: "parent", status: "active" }),
    thread("waiting", { parentThreadId: "parent", hasPendingInteraction: true, isUnread: true }),
    thread("queue", { parentThreadId: "parent", queuedWork: "waiting" }),
    thread("unread", { isUnread: true }), thread("bot", { isPinned: true, indicator: "runtime" }),
    thread("worker", { indicator: "runtime", isUnread: true }),
    thread("archived", { hasPendingInteraction: true, isArchived: true }),
    thread("hidden", { hasPendingInteraction: true, isHidden: true })];

  it.each([false, true])("splits mixed work from requests with folding %s", foldChildren => {
    const x = chatActivity(buildChats(sample, [], { foldChildren }), new Set());
    expect(x.needs.map(i => i.thread.id)).toEqual(["waiting"]);
    expect(x.needs[0]!.parent?.id).toBe("parent");
    expect(x.previews.size).toBe(Number(foldChildren));
    expect(x.totals).toEqual({ working: 3, queued: 1, unread: 1 });
    expect(x.activity).toHaveLength(5);
  });
  it("filters parent and child mutes, preserving the actual deep link and parent", () => {
    const data = [...sample, thread("deep", { parentThreadId: "working", indicator: "waiting-for-input" })];
    const result = chatActivity(buildChats(data, []), new Set(["waiting"]));
    expect(result.needs.map(i => i.thread.id)).toEqual(["deep"]);
    expect(result.needs[0]?.parent?.id).toBe("working");
    expect(result.previews.get("parent")?.[0]?.thread.id).toBe("deep");
    expect(chatActivity(buildChats(data, []), new Set(["parent"])).needs).toHaveLength(0);
  });
  it("distinguishes a failed send or error from input and prioritises the live turn over its queue", () => {
    expect(reasonFor(thread("a", { queuedWork: "failed", isUnread: true }))).toBe("failed");
    expect(reasonFor(thread("b", { status: "error", indicator:"unread-error" }))).toBe("failed");
    expect(reasonFor(thread("c", { status: "active", queuedWork:"waiting" }))).toBe("working");
    expect(reasonFor(thread("d", { indicator:"runtime", hasPendingInteraction:true }))).toBe("reply");
    expect(reasonFor(thread("e", { indicator:"draft" }))).toBeNull();
  });
});
