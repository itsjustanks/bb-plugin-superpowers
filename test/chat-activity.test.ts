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
  it("counts decisions once and keeps them ordered by attention across title and read updates", () => {
    const rows = [
      thread("a", { experimental_statusChangedAt:4, updatedAt:800, hasPendingInteraction:true }),
      thread("b", { latestAttentionAt:6, experimental_statusChangedAt:2, updatedAt:60, hasPendingInteraction:true }),
      thread("e", { status:"error", queuedWork:"failed" }),
      thread("d"), thread("s"),
    ];
    const data = chatActivity(buildChats(rows, []), new Set(), new Set(["a","d"]), new Set(["d","e","s"]));
    expect(data.counts).toEqual({reply:2, failed:1, draft:1, suggestion:1});
    expect(data.required).toBe(3);
    expect(data.needs.map(i=>i.thread.id)).toEqual(["b","a","e","d","s"]);
  });
  it("distinguishes a failed send or error from input and prioritises the live turn over its queue", () => {
    expect(reasonFor(thread("a", { queuedWork: "failed", isUnread: true }))).toBe("failed");
    expect(reasonFor(thread("b", { status: "error", indicator:"unread-error" }))).toBe("failed");
    expect(reasonFor(thread("c", { status: "active", queuedWork:"waiting" }))).toBe("working");
    expect(reasonFor(thread("d", { indicator:"runtime", hasPendingInteraction:true }))).toBe("reply");
    expect(reasonFor(thread("e", { indicator:"draft" }))).toBeNull();
  });
});
