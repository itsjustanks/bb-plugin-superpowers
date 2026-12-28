import { describe, expect, it, vi } from "vitest";
import { createSwitchStore } from "../lib/provider-store";
import type { Switches } from "../lib/provider-sessions";
import { thread } from "./fixtures";

const from = "thr_switchOld",
  to = "thr_switchNew";
const pair = { from, to };
const edge = { ...pair, separate: false };
const automatic = { ...pair, mode: "automatic" as const, providerId: "codex", arrivalTitle: null };
function setup() {
  const now = Date.now(),
    header = "Continue from @thread:" + from;
  const make = (id: string, seq: number) => ({
    ...thread(id, { createdAt: now - 1000 + seq, providerId: seq ? "codex" : "claude-code" }),
    visibility: "visible",
    archivedAt: null as number | null,
    deletedAt: null,
    environmentId: "env_test",
  });
  const before = { ...make(from, 0), title: "Northstar" };
  const after = { ...make(to, 1), title: null as string | null, status: "active" };
  const rows = [before, after, make("thr_other", 2)];
  const byId = (id: string) => rows.find((t) => t.id === id)!;
  const list = vi.fn(async (args: { threadIds?: string[]; offset?: number; limit: number }) =>
    structuredClone(
      rows
        .filter((t) => !args.threadIds || args.threadIds.includes(t.id))
        .slice(args.offset ?? 0, (args.offset ?? 0) + args.limit),
    ),
  );
  const events = vi.fn(async () => [
    {
      type: "client/turn/requested",
      data: {
        source: "spawn",
        initiator: "user",
        target: { kind: "thread-start" },
        input: [
          {
            type: "text",
            text: header + "\n\nGo",
            mentions: [
              {
                start: 14,
                end: header.length,
                resource: { kind: "thread", threadId: from, projectId: before.projectId },
              },
            ],
          },
        ],
      },
    },
  ]);
  const ack = (id: string) => {
    const { title, pinnedAt } = byId(id);
    return { id, title, pinnedAt };
  };
  const pin = vi.fn(async ({ threadId }: { threadId: string }) => {
    Object.assign(byId(threadId), { pinnedAt: now, pinSortKey: "0" });
    return ack(threadId);
  });
  const unpin = vi.fn(async ({ threadId }: { threadId: string }) => {
    Object.assign(byId(threadId), { pinnedAt: null, pinSortKey: null });
    return ack(threadId);
  });
  const update = vi.fn(async ({ threadId, title }: { threadId: string; title: string | null }) => {
    byId(threadId).title = title;
    return ack(threadId);
  });
  const reorderPinned = vi.fn(
    async ({
      threadId,
      previousThreadId,
    }: {
      threadId: string;
      previousThreadId: string | null;
      nextThreadId: string | null;
    }) => {
      byId(threadId).pinSortKey = previousThreadId === from ? "c" : "a";
      return structuredClone(rows.filter((t) => t.pinnedAt !== null));
    },
  );
  let state: Switches | undefined = { revision: 1, links: [edge] };
  const kv = {
    get: async () => state,
    set: vi.fn(async (_: string, v: Switches) => {
      state = v;
    }),
  };
  const listeners = new Map<string, (data: unknown) => unknown>();
  const flags = { enabled: true, automatic: true };
  const inherit = vi.fn(async () => {});
  const api = createSwitchStore(
    {
      storage: { kv },
      realtime: { publish: vi.fn() },
      sdk: { threads: { list, update, pin, unpin, reorderPinned, events: { list: events } } },
      events: { on: (name: string, fn: (v: unknown) => unknown) => listeners.set(name, fn) },
    } as never,
    async () => flags.enabled,
    async () => flags.automatic,
    inherit,
  );
  const discover = async (duringStart?: () => void) => {
    state = undefined;
    listeners.get("thread.created")!({ thread: { ...after, status: "pending" } });
    duringStart?.();
    await listeners.get("thread.active")!({ thread: after });
  };
  const review = async () => ({ ...pair, mode: "confirmed" as const, key: (await api.preview(pair)).key });
  return {
    api,
    inherit,
    rows,
    events,
    kv,
    flags,
    review,
    discover,
    before,
    after,
    update,
    pin,
    unpin,
    reorderPinned,
    list,
    byId,
  };
}
function pinned(row: { pinnedAt: number | null; pinSortKey: string | null }, key: string) {
  Object.assign(row, { pinnedAt: 10, pinSortKey: key });
}

describe("replace a verified provider pair", () => {
  it.each([false, true])(
    "moves the native name and pin into the old slot, destination already pinned %s",
    async (currentPinned) => {
      const h = setup();
      pinned(h.before, "b");
      pinned(h.byId("thr_other"), "d");
      if (currentPinned) pinned(h.after, "f");
      h.after.title = "New generated title";
      const plan = await h.api.preview(pair);
      expect(plan).toMatchObject({
        title: "Northstar",
        earlierTitle: "Northstar · Claude Code",
        pinned: true,
        currentPinned,
      });
      expect(h.update).not.toHaveBeenCalled();
      const before = structuredClone(h.before);
      const updated = await h.api.replace({ ...pair, key: plan.key, mode: "confirmed" });
      expect(h.after).toMatchObject({
        title: before.title,
        providerId: "codex",
        status: "active",
        pinSortKey: "c",
      });
      expect(h.before).toEqual({ ...before, title: plan.earlierTitle, pinnedAt: null, pinSortKey: null });
      expect(h.pin).toHaveBeenCalledTimes(currentPinned ? 0 : 1);
      expect(h.reorderPinned).toHaveBeenCalledWith({
        threadId: to,
        previousThreadId: from,
        nextThreadId: "thr_other",
      });
      expect(h.reorderPinned.mock.invocationCallOrder[0]).toBeLessThan(h.unpin.mock.invocationCallOrder[0]!);
      expect(updated.links).toEqual([{ ...edge, replaced: true }]);
      expect(JSON.stringify(updated)).not.toContain(before.title);
      expect(h.inherit).toHaveBeenCalledExactlyOnceWith(updated,from,to,before.createdAt);
      expect(h.kv.set.mock.invocationCallOrder.at(-1)).toBeLessThan(h.inherit.mock.invocationCallOrder[0]!);
      await h.api.set({ ...edge, separate: true });
      await h.api.set(edge);
      await expect(h.api.preview(pair)).rejects.toThrow();
    },
  );
  it("selects global pin neighbours across multiple pages without moving unrelated pins", async () => {
    const h = setup();
    pinned(h.before, "b");
    h.rows.push(...Array.from({ length: 210 }, (_, i) => ({ ...h.byId("thr_other"), id: "thr_more" + i })));
    pinned(h.rows.at(-1)!, "f");
    await h.api.replace(await h.review());
    expect(h.reorderPinned).toHaveBeenCalledWith({
      threadId: to,
      previousThreadId: from,
      nextThreadId: h.rows.at(-1)!.id,
    });
    expect(h.list).toHaveBeenCalledWith({ archived: false, limit: 200, offset: 200 });
  });
  it("keeps an unpinned thread unpinned without reading the global list", async () => {
    const h = setup();
    await h.api.replace(await h.review());
    expect(h.list.mock.calls.every(([q]) => q.threadIds?.length === 2)).toBe(true);
    expect(h.pin).not.toHaveBeenCalled();
    expect(h.unpin).not.toHaveBeenCalled();
    expect(h.reorderPinned).not.toHaveBeenCalled();
  });
  it.each([1, 2])("rescans a shifted pin page only once (%i shifts)", async (shifts) => {
    const h = setup();
    pinned(h.before, "b");
    h.rows.push(...Array.from({ length: 210 }, (_, i) => ({ ...h.byId("thr_other"), id: "thr_more" + i })));
    pinned(h.rows.at(-1)!, "d");
    const list = h.list.getMockImplementation()!;
    let pages = 0;
    h.list.mockImplementation(async (q) => {
      if (q.offset === 200 && ++pages <= shifts) return [structuredClone(h.before)];
      return list(q);
    });
    const result = h.api.replace(await h.review());
    if (shifts === 1) {
      await result;
      expect(h.reorderPinned).toHaveBeenCalledWith({
        threadId: to,
        previousThreadId: from,
        nextThreadId: h.rows.at(-1)!.id,
      });
    } else {
      await expect(result).rejects.toThrow(/changed/);
      expect(pages).toBe(2);
      expect(h.update).not.toHaveBeenCalled();
    }
  });
  it("previews removing an independent pin when the source was unpinned", async () => {
    const h = setup();
    pinned(h.after, "c");
    expect(await h.api.preview(pair)).toMatchObject({ pinned: false, currentPinned: true });
    await h.api.replace(await h.review());
    expect(h.unpin).toHaveBeenCalledWith({ threadId: to });
  });
  it("never reorders nested pins below their already pinned parent", async () => {
    const h = setup();
    h.before.parentThreadId = h.after.parentThreadId = "thr_other";
    pinned(h.before, "b");
    pinned(h.byId("thr_other"), "a");
    await h.api.replace(await h.review());
    expect(h.reorderPinned).not.toHaveBeenCalled();
    expect(h.after.parentThreadId).toBe("thr_other");
    expect(h.before.parentThreadId).toBe("thr_other");
  });
  it("keeps the full new title and shortens only the earlier label, without half an emoji", async () => {
    const h = setup();
    h.before.title = "🙂".repeat(100);
    const plan = await h.api.preview(pair);
    expect(plan.title).toEqual(h.before.title);
    expect(plan.earlierTitle.length).toBeLessThanOrEqual(200);
    expect(decodeURIComponent(encodeURIComponent(plan.earlierTitle))).toBe(plan.earlierTitle);
  });
  it.each([
    { visibility: "hidden" },
    { archivedAt: 50 },
    { parentThreadId: "another" },
    { deletedAt: 4 },
    { environmentId: "other" },
    { providerId: "claude-code" },
    { title: "Human edit" },
    { pinnedAt: 6, pinSortKey: "e" },
  ])("refuses stale preview after %o", async (patch) => {
    const h = setup(),
      request = await h.review();
    Object.assign(h.after, patch);
    await expect(h.api.replace(request)).rejects.toThrow();
    expect(h.update).not.toHaveBeenCalled();
    expect(h.pin).not.toHaveBeenCalled();
  });
  it("rejects a split, unrelated pair, disabled grouping, and title fallback", async () => {
    const h = setup(),
      request = await h.review();
    await expect(h.api.preview({ ...pair, from: "thr_other" })).rejects.toThrow();
    h.flags.enabled = false;
    await expect(h.api.replace(request)).rejects.toThrow();
    h.flags.enabled = true;
    Object.assign(h.before, { title: null, titleFallback: "private opening text" });
    await expect(h.api.preview(pair)).rejects.toThrow();
    await h.api.set({ ...edge, separate: true });
    await expect(h.api.replace(request)).rejects.toThrow();
    expect(h.update).not.toHaveBeenCalled();
  });
  it("compensates if pin ordering fails without unpinning the old chat", async () => {
    const h = setup();
    pinned(h.before, "b");
    const before = structuredClone(h.rows);
    h.reorderPinned.mockRejectedValueOnce(Error("order changed"));
    await expect(h.api.replace(await h.review())).rejects.toThrow();
    expect(h.rows).toEqual(before);
    expect(h.unpin).not.toHaveBeenCalledWith({ threadId: from });
    expect((await h.api.get()).revision).toBe(1);
  });
  it("restores titles after a storage failure", async () => {
    const h = setup(),
      old = structuredClone(h.rows);
    h.kv.set.mockRejectedValueOnce(Error("cannot store"));
    await expect(h.api.replace(await h.review())).rejects.toThrow();
    expect(h.rows).toEqual(old);
  });
  it("does not surrender the old position when the host ignores the reorder", async () => {
    const h = setup();
    pinned(h.before, "z");
    pinned(h.byId("thr_other"), "d");
    const original = structuredClone(h.rows);
    h.reorderPinned.mockImplementationOnce(async () => structuredClone(h.rows));
    await expect(h.api.replace(await h.review())).rejects.toThrow();
    expect(h.rows).toEqual(original);
    expect(h.unpin).not.toHaveBeenCalledWith({ threadId: from });
    expect(h.kv.set).not.toHaveBeenCalled();
  });
  it("keeps a manual rename that lands during pin transfer and removes the incomplete new pin", async () => {
    const h = setup();
    pinned(h.before, "b");
    h.pin.mockImplementationOnce(async () => {
      pinned(h.after, "a");
      h.after.title = "Owner override";
      return { id: to, title: h.after.title, pinnedAt: h.after.pinnedAt };
    });
    await expect(h.api.replace(await h.review())).rejects.toThrow();
    expect(h.after).toMatchObject({ title: "Owner override", pinnedAt: null, pinSortKey: null });
    expect(h.before).toMatchObject({ title: "Northstar", pinSortKey: "b" });
    expect(h.reorderPinned).not.toHaveBeenCalled();
    expect(h.kv.set).not.toHaveBeenCalled();
  });
  it("serializes double confirmation and prevents repeated suffixes", async () => {
    const h = setup(),
      req = await h.review();
    const replies = await Promise.allSettled([h.api.replace(req), h.api.replace(req)]);
    expect(replies.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(h.update).toHaveBeenCalledTimes(2);
  });
  it.each(["title", "pin", "reorder"] as const)(
    "undoes an acknowledged %s after a failed verification read",
    async (step) => {
      const h = setup();
      pinned(h.before, "b");
      pinned(h.byId("thr_other"), "d");
      const old = structuredClone(h.rows);
      const list = h.list.getMockImplementation()!;
      const write = { title: h.update, pin: h.pin, reorder: h.reorderPinned }[step];
      let interrupted = false;
      h.list.mockImplementation(async (q) => {
        if (write.mock.calls.length && !interrupted) {
          interrupted = true;
          throw Error("transient disconnect");
        }
        return list(q);
      });
      await expect(h.api.replace(await h.review())).rejects.toThrow(/transient disconnect/);
      expect(h.rows).toEqual(old);
      expect(h.kv.set).not.toHaveBeenCalled();
    },
  );
  it("does not undo a newer human title when recovering from a failed read", async () => {
    const h = setup();
    const list = h.list.getMockImplementation()!;
    h.list.mockImplementation(async (q) => {
      if (h.update.mock.calls.length && h.after.title === "Northstar") {
        h.after.title = "User edit";
        throw Error("transient disconnect");
      }
      return list(q);
    });
    await expect(h.api.replace(await h.review())).rejects.toThrow(/transient disconnect/);
    expect(h.after.title).toBe("User edit");
    expect(h.update).toHaveBeenCalledTimes(1);
  });
  it("only changes metadata automatically after a separate picker signal for a newly observed pair", async () => {
    const h = setup();
    await expect(h.api.replace(automatic)).rejects.toThrow();
    await h.discover();
    expect(h.update).not.toHaveBeenCalled();
    await expect(h.api.replace({ ...automatic, providerId: "other" })).rejects.toThrow();
    h.flags.automatic = false;
    await expect(h.api.replace(automatic)).rejects.toThrow();
    h.flags.automatic = true;
    await h.api.replace(automatic);
    expect(h.after.title).toBe("Northstar");
    await expect(h.api.replace(automatic)).rejects.toThrow();
  });
  it("leaves an edited destination for review", async () => {
    const h = setup();
    await h.discover();
    h.after.title = "Manual name";
    await expect(h.api.replace(automatic)).rejects.toThrow();
    expect(h.update).not.toHaveBeenCalled();
  });
  it.each(["before", "after"])(
    "accepts a first generated title visible at arrival %s discovery",
    async (time) => {
      const h = setup();
      const name = "Generated by BB";
      const assign = () => {
        h.after.title = name;
      };
      const payload = await h.events();
      payload[0]!.data.input[0]!.text = "Continue from @thread:" + from + "\nGo";
      h.events.mockResolvedValue(payload);
      await h.discover(time === "before" ? assign : undefined);
      if (time === "after") assign();
      await h.api.replace({ ...automatic, arrivalTitle: name });
      expect(h.after.title).toBe("Northstar");
      expect(h.before.title).toBe("Northstar · Claude Code");
    },
  );
  it.each(["already named", "pin", "earlier title", "late", "renamed twice", "not observed"])(
    "sends ambiguous first names to review (%s)",
    async (reason) => {
      const h = setup();
      const name = "First name";
      if (reason === "already named") h.after.title = name;
      if (reason === "late") h.after.createdAt -= 10_000;
      h.before.createdAt -= 15_000;
      await h.discover(() => {
        h.after.title = reason === "renamed twice" ? "A different name" : name;
      });
      h.after.title = name;
      if (reason === "pin") pinned(h.after, "d");
      if (reason === "earlier title") h.before.title = "Other name";
      await expect(
        h.api.replace({ ...automatic, arrivalTitle: reason === "not observed" ? null : name }),
      ).rejects.toThrow();
      expect(h.update).not.toHaveBeenCalled();
    },
  );
  it("expires an unmatched picker signal", async () => {
    const h = setup();
    await h.discover();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    try {
      await expect(h.api.replace(automatic)).rejects.toThrow();
      expect(h.update).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });
});
