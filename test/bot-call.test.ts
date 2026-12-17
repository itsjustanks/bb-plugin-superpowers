import { describe, expect, it, vi } from "vitest";
import { checkBot, sendToBot, spokenExcerpt, waitForBot, type CallThreads } from "../lib/bot-call";

const bot = { id: "thr_team", providerId: "codex", projectId: "proj_demo", environmentId: "env_demo" };
const live = { ...bot, status: "idle", visibility: "visible", parentThreadId: null, lifecycleOwnerThreadId: null,
  archivedAt: null, deletedAt: null, queuedMessageCount: 0 };
const completed = { threadId: bot.id, type: "turn/completed", seq: 83, scope: { kind: "turn", turnId: "abc" },
  data: { status: "completed" } };
const user = { threadId: bot.id, turnId: "abc", kind: "conversation", messageSeq: 72,
  role: "user", text: "Morning", turnRequest: { isGrouped: false, kind: "message" } };
const reply = { ...user, messageSeq: 82, role: "assistant", text: "Hello." };
const signal = new AbortController().signal;

function harness(change = {}) {
  const send = vi.fn(async () => ({ ok: true, messageSequence: 72, delivery: "sent" }));
  const get = vi.fn(async () => ({ ...live, ...change }));
  const list = vi.fn<() => Promise<unknown[]>>(async () => []);
  const events = vi.fn<() => Promise<unknown[]>>(async () => []);
  const wait = vi.fn<() => Promise<unknown>>(async () => completed);
  const timeline = vi.fn<() => Promise<{ rows: unknown[] }>>(async () => ({ rows: [user, reply] }));
  const threads = { get, send, timeline, interactions: { list }, events: { wait, list: events } } as unknown as CallThreads;
  return { send, get, list, wait, events, timeline, threads };
}

describe("Bot voice messages", () => {
  const upcoming = () => ({threadId:bot.id, state:"scheduled", waitingOn:{kind:"time"}, sendAt:Date.now()+300_000});
  function scheduled(rows: unknown[], count=rows.length) {
    const h=harness({queuedMessageCount:count});
    const list=vi.fn(async()=>rows);
    Object.assign(h.threads,{queuedMessages:{list}});
    return {...h,queued:list};
  }
  it("allows a call around future scheduled posts and checks the schedule again before send", async()=>{
    const h=scheduled([upcoming(),upcoming(),upcoming()]);
    expect(await checkBot(h.threads,bot,signal)).toBe(true);
    expect(await sendToBot(h.threads,bot,"Morning",signal)).toEqual({status:"sent",seq:72});
    expect(h.queued).toHaveBeenCalledTimes(2);
    expect(h.queued).toHaveBeenLastCalledWith({threadId:bot.id,signal});
    expect(h.send).toHaveBeenCalledOnce();
  });
  it("keeps the transcript on review when a scheduled entry becomes due", async()=>{
    const entry=upcoming();
    const h=scheduled([entry]);
    expect(await checkBot(h.threads,bot,signal)).toBe(true);
    entry.sendAt=Date.now();
    expect(await sendToBot(h.threads,bot,"Morning",signal)).toEqual({status:"blocked",problem:"queue"});
    expect(h.send).not.toHaveBeenCalled();
  });
  it.each([
    {state:"claimed"},{state:"queued"},{state:"waiting"},{state:"failed_exhausted"},
    {waitingOn:{kind:"interaction"}},{waitingOn:null},{threadId:"thr_different"},{sendAt:null},{sendAt:0},
  ])("still blocks a mixed queue with %j",async change=>{
    const h=scheduled([upcoming(),{...upcoming(),...change}]);
    expect(await checkBot(h.threads,bot,signal)).toBe(false);
  });
  it("refuses unverifiable queues",async()=>{
    const h=scheduled([upcoming()],2);
    expect(await checkBot(h.threads,bot,signal)).toBe(false);
    h.queued.mockRejectedValueOnce(Error("offline"));
    expect(await checkBot(h.threads,bot,signal)).toBe(false);
  });
  it("starts a plain message in the chosen existing chat without overriding its setup", async () => {
    const h = harness();
    expect(await sendToBot(h.threads, bot, " Morning ", signal)).toEqual({ status: "sent", seq: 72 });
    expect(h.send.mock.calls).toEqual([[{ threadId: bot.id, mode: "start",
      input: [{ text: "Morning", type: "text", mentions: [] }] }]]);
    expect(h.timeline).not.toHaveBeenCalled();
  });

  it.each([
    { id: "thr_other" }, { providerId: "different" }, { environmentId: null }, { projectId: "another" },
    { visibility: "hidden" }, { parentThreadId: "owner" }, { lifecycleOwnerThreadId: "system" },
    { archivedAt: 2 }, { deletedAt: 0 }, { status: "active" }, { status: "error" }, { queuedMessageCount: 1 },
  ])("keeps a changed or busy bot untouched when %j", async change => {
    const h = harness(change);
    expect(await sendToBot(h.threads, bot, "Morning", signal)).toEqual({ status: "blocked", problem: change.status === "active" ? "busy" : change.status === "error" ? "error" : change.queuedMessageCount ? "unknown" : "changed" });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("guards pending questions, cancellation during preflight and unavailable checks", async () => {
    const h = harness();
    h.list.mockResolvedValueOnce([{ question: "Proceed?" }]);
    expect(await checkBot(h.threads, bot, signal)).toBe(false);
    const ctrl = new AbortController();
    const pending = sendToBot(h.threads, bot, "Morning", ctrl.signal);
    ctrl.abort();
    expect(await pending).toEqual({ status: "blocked", problem: "changed" });
    h.get.mockRejectedValueOnce(new Error("transport"));
    expect(await sendToBot(h.threads, bot, "Morning", signal)).toEqual({ status: "blocked", problem: "unknown" });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("stops on queued, untracked and uncertain delivery without replaying", async () => {
    const h = harness();
    h.send.mockResolvedValueOnce({ ok: true, delivery: "queued", messageSequence: 0 })
      .mockResolvedValueOnce({ ok: true, delivery: "sent", messageSequence: null } as never)
      .mockRejectedValueOnce(new Error("timeout"));
    for (const status of ["queued", "untracked", "uncertain"])
      expect(await sendToBot(h.threads, bot, "Test", signal)).toEqual({ status });
    expect(h.send).toHaveBeenCalledTimes(3);
    expect(h.wait).not.toHaveBeenCalled();
  });

  it("waits on a completion once and reads only the matching top-level answer", async () => {
    const h = harness();
    h.wait.mockResolvedValueOnce(null);
    h.timeline.mockResolvedValue({ rows: [
      { ...reply, turnId: "past" }, user, { ...reply, messageSeq: 74, text: "Progress" },
      { ...reply, kind: "work", text: "tool logs" }, reply,
      { ...reply, threadId: "thr_child", text: "Child" }, { ...reply, turnId: "another", text: "More" },
      { kind: "turn", children: [{ ...reply, text: "Hidden" }] },
    ] });
    expect(await waitForBot(h.threads, bot.id, 72, signal)).toBe(reply.text);
    expect(h.wait).toHaveBeenCalledWith({ type: "turn/completed", threadId: bot.id, afterSeq: 72, waitMs: 12_000, signal });
    expect(h.timeline).toHaveBeenCalledExactlyOnceWith({ threadId: bot.id, signal,
      segmentLimit: 2, deferContent: true, includeNestedRows: false });
  });

  it.each([ { type: "turn/started" }, { scope: { kind: "thread" } }, { seq: 70 },
    { threadId: "thr_other" }, { data: { status: "failed" } }, { data: { status: "interrupted" } } ])(
    "doesn't read messages on an unrelated or failed completion %j", async change => {
      const h = harness();
      h.wait.mockResolvedValueOnce({ ...completed, ...change });
      expect(await waitForBot(h.threads, bot.id, 72, signal)).toBeNull();
      expect(h.timeline).not.toHaveBeenCalled();
    });

  it.each([
    [reply], [reply, user], [user, { ...reply, messageSeq: 81, threadId: "wrong" }],
    [user, { ...reply, turnId: "other" }], [user, { ...reply, messageSeq: 84 }],
    [{ ...user, messageSeq: 70 }, reply], [{ ...user, turnRequest: { isGrouped: true } }, reply],
    [user, { ...user, messageSeq: 78 }, reply],
  ].map(rows => ({ rows })))("stays silent on an ambiguous transcript %#", async ({ rows }) => {
    const h = harness();
    h.timeline.mockResolvedValue({ rows });
    expect(await waitForBot(h.threads, bot.id, 72, signal)).toBeNull();
  });

  it("links a session opener only via its exact request id and accepted turn", async () => {
    const h = harness();
    h.timeline.mockResolvedValue({ rows: [{ ...user, turnId: null }, reply] });
    const req = { threadId: bot.id, seq: 72, type: "client/turn/requested",
      data: { requestId: "req", target: { kind: "thread-start" } } };
    const ack = { threadId: bot.id, type: "turn/input/accepted", data: { clientRequestId: "req" }, scope: completed.scope };
    for (const mismatch of [[], [{...ack, scope: { kind: "turn", turnId:"other" }}], [ack,ack],
      [{ ...ack, data: { clientRequestId: "different" } }]]) {
      h.events.mockResolvedValueOnce([req]).mockResolvedValueOnce(mismatch);
      expect(await waitForBot(h.threads, bot.id, 72, signal)).toBeNull();
    }
    h.events.mockResolvedValueOnce([req]).mockResolvedValueOnce([ack]);
    expect(await waitForBot(h.threads, bot.id, 72, signal)).toBe(reply.text);
  });

  it("allows a slow active bot to complete after two minutes, but leaves questions in BB", async () => {
    const h = harness({ status: "active" });
    for (let i = 0; i < 10; i++) h.wait.mockResolvedValueOnce(null);
    expect(await waitForBot(h.threads, bot.id, 72, signal)).toBe(reply.text);
    expect(h.wait).toHaveBeenCalledTimes(11);
    h.wait.mockResolvedValue(null);
    h.list.mockResolvedValueOnce([{ question: "Pick an account" }]);
    expect(await waitForBot(h.threads, bot.id, 72, signal)).toBeNull();
    expect(h.wait).toHaveBeenCalledTimes(21);
  });

  it("ends a long wait and ignores a late reply after hang-up", async () => {
    const h = harness();
    h.wait.mockResolvedValue(null);
    expect(await waitForBot(h.threads, bot.id, 72, signal)).toBeNull();
    expect(h.wait).toHaveBeenCalledTimes(10);
    const c = new AbortController();
    h.wait.mockResolvedValue(completed);
    h.timeline.mockImplementation(async () => { c.abort(); return { rows: [user, reply] }; });
    expect(await waitForBot(h.threads, bot.id, 72, c.signal)).toBeNull();
  });

  it("leaves code, cards, images and addresses in the text chat and bounds long replies", () => {
    expect(spokenExcerpt("**Done.** [View notes](https://example.org)\n![picture](pic)\n```ui\ncard\n```\n@thread:thr_demo")).toBe("Done. View notes");
    expect(spokenExcerpt("~~~js\nx()\n~~~")).toBe("");
    const long = spokenExcerpt("paragraph ".repeat(5000));
    expect(long.length).toBeLessThan(480);
    expect(long.endsWith("More in the chat.")).toBe(true);
  });
});
