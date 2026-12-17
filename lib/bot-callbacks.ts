import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { MAX_SHORTCUTS } from "./assistant";
import { assistantTarget, visibleThreads } from "./assistant-context";
import { sameBot } from "./bot-call";
import {
  CALLBACK_CHANNEL, CALLBACK_PATH, CALLBACK_TTL, MAX_VOICEMAILS, RING_MS, callbackCommand, storedCallback,
  type CallbackCommand, type CallbackSummary, type StoredCallback,
} from "./callback-contract";
import { callbackExcerpt, currentReply, finishedReply } from "./callback-turn";
import { phoneStatus, sendDeviceAlert, testPhoneAlert } from "./phone-alerts";
import { boundedBody } from "./webhook";

const key = "bot-callbacks:v1";
const limit = MAX_SHORTCUTS * (MAX_VOICEMAILS + 1);
const records = z.array(storedCallback).max(limit);
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const status = (code: number) => new Response(null, { status: code, headers });
const json = (value: unknown) => Response.json(value, { headers });
const age = (item: StoredCallback) => Date.now() - (item.result?.finishedAt ?? item.requestedAt);

function restore(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  const kept: StoredCallback[] = [];
  const seen = new Set<string>();
  const waiting = new Set<string>();
  const completed = new Map<string, number>();
  for (const item of raw) {
    const parsed = storedCallback.safeParse(item);
    if (!parsed.success) continue;
    const record = parsed.data, threadId = record.target.id;
    if (seen.has(record.id) || age(record) >= CALLBACK_TTL) continue;
    if (record.result) {
      const count = completed.get(threadId) ?? 0;
      if (count >= MAX_VOICEMAILS) continue;
      completed.set(threadId, count + 1);
    } else {
      if (waiting.has(threadId)) continue;
      waiting.add(threadId);
    }
    seen.add(record.id);
    kept.push(record);
    if (kept.length === limit) break;
  }
  return kept;
}

function summary(item: StoredCallback, name: string): CallbackSummary {
  const { id, target, notify, result } = item;
  const remainingMs = result?.state === "incoming" ? Math.max(0, RING_MS - Math.max(0, age(item))) : 0;
  return {
    id, threadId: target.id, name, notify, remainingMs,
    state: result?.state === "incoming" && !remainingMs ? "missed" : result?.state ?? "waiting",
    time: result?.finishedAt ?? item.requestedAt, messageSeq: result?.messageSeq ?? null,
  };
}

// Explicit device alerts use BB's own delivery settings. A push failure or
// missing device must leave the voicemail available without repeating alerts.
async function notifyDevices(bb: BbPluginApi, threadId: string) {
  try {
    const channels = await sendDeviceAlert(bb, {
      title: "Bot callback", body: "Your reply is ready. Open BB to listen or read it.", threadId,
    });
    if (!channels.length) bb.log.warn("No device received the callback alert.");
  } catch { bb.log.warn("Device alert unavailable. The callback is saved in BB."); }
}

export function registerCallbacks(bb: BbPluginApi, pins: () => Promise<string[] | null>,
  name: (threadId: string) => Promise<string>) {
  const { sdk, storage: { kv } } = bb;
  const supported = typeof bb.http?.experimental_caller === "function" && typeof bb.http.route === "function" &&
    typeof bb.events?.on === "function";
  let values: StoredCallback[] = [];
  const nextCheck = new Map<string, number>();
  let queue = Promise.resolve();
  function serial<T>(run: () => Promise<T>) {
    const next = queue.then(run);
    queue = next.then(() => {}, () => {});
    return next;
  }
  const pinned = async (id: string) => (await pins())?.includes(id) === true;
  const valid = async (entry: StoredCallback) => await pinned(entry.target.id) &&
    sameBot(await assistantTarget(sdk, entry.target.id), entry.target);

  async function save(next: StoredCallback[]) {
    await kv.set(key, records.parse(next));
    values = next;
    for (const id of nextCheck.keys())
      if (!values.some(v => !v.result && v.target.id === id)) nextCheck.delete(id);
    // Send no titles, identifiers, voice text or message excerpts on the bus.
    bb.realtime.publish(CALLBACK_CHANNEL, {});
  }

  async function prune(allowed: string[] | null, removed?: string) {
    const keep = values.filter(item => item.target.id !== removed && age(item) < CALLBACK_TTL &&
      (allowed === null || allowed.includes(item.target.id)));
    if (keep.length !== values.length) await save(keep);
  }

  async function reconcile(threadId: string) {
    const item = values.find(entry => !entry.result && entry.target.id === threadId);
    if (!item || age(item) >= CALLBACK_TTL || !await valid(item)) return;
    const result = await finishedReply(sdk, item);
    if (!result || !await valid(item)) return;
    const updated = { ...item, result };
    const previous = values.filter(v => v !== item && v.target.id === threadId);
    await save([updated, ...previous.slice(0, MAX_VOICEMAILS - 1), ...values.filter(v => v.target.id !== threadId)]);
    if (updated.notify && summary(updated, "").remainingMs) void notifyDevices(bb, threadId);
  }

  async function list() {
    if (!values.length) return json({ items: [] });
    const allowed = await pins();
    await prune(allowed);
    if (!allowed || !values.length) return json({ items: [] });
    const ids = [...new Set(values.map(v => v.target.id))];
    const rows = await visibleThreads(sdk, ids);
    const labels = new Map<string, string>();
    for (const id of ids) {
      const row = rows.get(id);
      if (!row || row.originKind === "fork" || row.sourceThreadId) continue;
      if (values.some(item => !item.result && item.target.id === id))
        await reconcile(id).catch(() => bb.log.warn("Callback check will retry."));
      labels.set(id, (await name(id).catch(() => "")) || row.title || "Bot");
    }
    const current = await pins();
    const items = values.flatMap(entry => {
      const id = entry.target.id, row = rows.get(id), label = labels.get(id);
      return row && label && current?.includes(id) && sameBot(row, entry.target) && age(entry) < CALLBACK_TTL
        ? [summary(entry, label)] : [];
    });
    return json({ items: items.sort((a,b) => b.time - a.time) });
  }

  async function handle(input: Exclude<CallbackCommand, {action:"phone-status" | "test-alert"}>, signal: AbortSignal) {
    if (input.action === "list") return list();
    if (input.action === "current" || input.action === "arm") {
      const { target, sentSeq } = input;
      if (!await pinned(target.id)) return status(403);
      if (input.action === "arm") {
        await prune(await pins());
        await reconcile(target.id);
      }
      const marker = await currentReply(sdk, input);
      if (!marker || signal.aborted || !await pinned(target.id)) return status(409);
      if (input.action === "current") return json(marker);
      if (input.turnId !== marker.turnId || input.startSeq !== marker.startSeq) return status(409);
      // The same id can return in a different environment. Old references
      // cannot play there and must not block a new request either.
      const keep = values.filter(entry => entry.target.id !== target.id ||
        (entry.target.projectId === target.projectId && entry.target.environmentId === target.environmentId &&
          entry.target.providerId === target.providerId));
      if (keep.length !== values.length) await save(keep);
      const old = values.find(v => !v.result && v.target.id === target.id);
      if (old) {
        if (old.turnId !== marker.turnId || old.startSeq !== marker.startSeq || old.sentSeq !== sentSeq ||
            old.notify !== input.notify || !await valid(old)) return status(409);
        return json({ id: old.id });
      }
      const item = { id: randomBytes(16).toString("hex"), target, sentSeq, ...marker,
        requestedAt: Date.now(), notify: input.notify, result: null };
      if (signal.aborted) return status(409);
      await save([item, ...values]);
      return json({ id: item.id });
    }

    const item = values.find(v => v.id === input.id);
    if (!item || age(item) >= CALLBACK_TTL || !await valid(item)) return status(409);
    if (input.action === "cancel" || input.action === "clear") {
      // A stale cancel can never clear a message that arrived in the meantime.
      if (Boolean(item.result) !== (input.action === "clear")) return status(409);
      await save(values.filter(v => v !== item));
      return status(204);
    }
    if (!item.result) return status(409);
    if (input.action === "later" && item.result.state === "read") return status(204);
    const note = input.action === "read" ? await callbackExcerpt(sdk, item) : null;
    if (signal.aborted || !await valid(item)) return status(409);
    const state = input.action === "read" ? "read" : "missed";
    if (item.result.state !== state)
      await save(values.map(v => v === item ? { ...item, result: { ...item.result!, state } } : v));
    return input.action === "read" ? json({ id: item.id, note }) : status(204);
  }

  const ready = serial(async () => {
    if (!supported) return;
    const raw = await kv.get(key);
    if (raw == null) return;
    values = restore(raw);
    await prune(await pins());
  });
  if (supported) {
    const testAlert = testPhoneAlert(bb);
    bb.http.route("POST", CALLBACK_PATH, async c => {
      if (bb.http.experimental_caller(c).kind !== "owner") return status(403);
      try {
        const req = c.req.raw;
        const raw = await boundedBody(req);
        if (!raw) return status(400);
        let body: unknown;
        try { body = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(raw)); }
        catch { return status(400); }
        const input = callbackCommand.safeParse(body);
        if (!input.success) return status(400);
        const command = input.data;
        // A device check or slow test push must never block an incoming call.
        if (command.action === "phone-status") return json(await phoneStatus(bb));
        if (command.action === "test-alert") return json(await testAlert(req.signal));
        return await serial(() => handle(command, req.signal));
      } catch { return status(503); }
    }, {auth:"local"});
    const check = (id: string) => serial(() => reconcile(id))
      .catch(() => bb.log.warn("Callback check will retry."));
    // A settle can arrive while the arm or startup read is still in flight.
    // Check membership inside the queue, after those operations have committed.
    bb.events.on("experimental_thread.settled", ({thread, outcome}) => {
      if (outcome === "cancelled") return;
      if (outcome === "archived" || outcome === "deleted")
        return serial(() => prune(null, thread.id)).catch(() => bb.log.warn("Callback cleanup will retry."));
      return check(thread.id);
    });
    // A queued turn may start immediately, without an intervening idle event.
    bb.events.on("thread.active", ({thread}) => check(thread.id));
    bb.events.on("experimental_thread.events", ({thread}) => {
      if (!values.some(item => !item.result && item.target.id === thread.id) ||
          (nextCheck.get(thread.id) ?? 0) > Date.now()) return;
      nextCheck.set(thread.id, Date.now() + 5_000);
      return check(thread.id);
    });
    void ready.then(() => {
      for (const item of values) if (!item.result) void check(item.target.id);
    }, () => {});
  }
  return { ready, syncPins: (ids: string[] | null) => serial(() => prune(ids))
    .catch(() => bb.log.warn("Callback cleanup will retry.")) };
}
