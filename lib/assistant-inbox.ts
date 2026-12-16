import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { assistantTarget } from "./assistant-context";
import { CONTROL_PATH, INBOX_CHANNEL, INBOX_PATH, INBOX_TOOL, MAX_EVENTS, type InboxView } from "./assistant-events";
import { eventPayload, inboxCommand, savedInbox } from "./inbox-contract";
import { authenticatedId, boundedBody, rootKey, signingKey, SKEW } from "./webhook";

type Stored = z.infer<typeof savedInbox>;
const prefix = "assistant-inbox:";
const unavailable = "Assistant inbox unavailable.";
const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const status = (code: number) => new Response(null, { status: code, headers: noStore });
const json = (value: unknown) => Response.json(value, { headers: noStore });
function decode(raw: Buffer) {
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)) as unknown; }
  catch { return null; }
}

export function createInboxes(bb: BbPluginApi, rulesEnabled: (id: string) => boolean, pins: () => Promise<string[] | null>) {
  const kv = bb.storage.kv;
  const active = new Map<string, Stored>();
  const endpoints = new Map<string, string>();
  const supported = typeof bb.http?.route === "function" && typeof bb.http.experimental_caller === "function" &&
    typeof bb.agents?.registerTool === "function" && typeof bb.storage.experimental_directory === "function";
  const key = (create = false) => rootKey(bb.storage.experimental_directory(), create);
  function remember(value: Stored) {
    const previous = active.get(value.threadId);
    if (previous) endpoints.delete(previous.endpoint);
    active.set(value.threadId, value);
    endpoints.set(value.endpoint, value.threadId);
  }
  async function restore() {
    if (!supported) return;
    const pinned = await pins();
    for (const name of await kv.list(prefix)) {
      const record = savedInbox.safeParse(await kv.get(name));
      if (!record.success || name !== prefix + record.data.threadId) continue;
      // Malformed hand-edited settings pause access without losing the inbox.
      remember(record.data);
      if (!rulesEnabled(record.data.threadId) || (pinned && !pinned.includes(record.data.threadId)))
        await drop(record.data.threadId).catch(() => bb.log.warn("Inactive assistant inbox cleanup failed"));
    }
  }
  // Serialize rotation, delivery and dismissal. A delayed body is verified
  // against the exact inbox instance again at admission.
  let pending: Promise<unknown> = Promise.resolve();
  function serial<T>(run: () => Promise<T>) {
    const result = pending.then(run);
    pending = result.then(() => {}, () => {});
    return result;
  }
  function changed(threadId: string) {
    bb.realtime.publish(INBOX_CHANNEL, { threadId, count: active.get(threadId)?.events.length ?? 0 });
  }
  async function save(value: Stored) {
    await kv.set(prefix + value.threadId, value);
    remember(value);
    changed(value.threadId);
  }
  async function drop(threadId: string) {
    const old = active.get(threadId);
    if (!old) return;
    await kv.delete(prefix + threadId);
    active.delete(threadId);
    endpoints.delete(old.endpoint);
    changed(threadId);
  }
  const revoke = (id: string) => serial(() => drop(id));
  function syncPins(ids: string[] | null) {
    if (!ids) return;
    for (const id of active.keys()) if (!ids.includes(id)) {
      void revoke(id).catch(() => bb.log.warn("Unpinned assistant inbox cleanup failed"));
    }
  }
  async function eligible(id: string, projectId?: string) {
    if (!supported || !rulesEnabled(id) || !(await pins())?.includes(id)) return false;
    const row = await assistantTarget(bb.sdk, id).catch(() => null);
    return !!row && rulesEnabled(id) && (projectId === undefined || row.projectId === projectId);
  }
  async function view(threadId: string): Promise<InboxView> {
    const enabled = await eligible(threadId);
    const row = enabled ? active.get(threadId) : undefined;
    return { threadId, enabled, endpoint: row?.endpoint ?? null, revision: row?.revision ?? 0, events: row?.events ?? [] };
  }
  async function control(req: Request) {
    const raw = await boundedBody(req);
    const input = inboxCommand.safeParse(raw && decode(raw));
    if (!input.success) return status(400);
    if (input.data.action === "view") return json(await view(input.data.threadId));
    const { threadId, action, endpoint, revision } = input.data;
    return serial(async () => {
      const previous = active.get(threadId);
      if ((previous?.endpoint ?? null) !== endpoint || (previous?.revision ?? 0) !== revision) return status(409);
      if (action === "revoke" && previous) {
        await drop(threadId);
        return json({ ok: true });
      }
      if (!(await eligible(threadId)) || req.signal.aborted) return status(403);
      if (action === "clear" && previous) {
        await save({ ...previous, revision: revision + 1, events: [] });
        return json({ ok: true });
      }
      if (!(action === "create" && !previous || action === "rotate" && previous)) return status(409);
      const next = randomBytes(20).toString("hex");
      const secret = signingKey(key(true), threadId, next);
      await save({ threadId, endpoint: next, revision: revision + 1, events: previous?.events ?? [], receipts: [] });
      // This one response is the sole copy returned by the server.
      return json({ ok: true, endpoint: next, signingKey: "whsec_" + secret.toString("base64") });
    });
  }
  async function receive(req: Request) {
    const route = new URL(req.url).searchParams;
    const endpoint = route.get("inbox") ?? "";
    const owner = route.size === 1 && endpoints.get(endpoint);
    if (!owner) return status(401);
    const raw = await boundedBody(req);
    if (!raw) return status(400);
    const signing = signingKey(key(), owner, endpoint);
    if (!authenticatedId(req.headers, raw, signing, Date.now())) return status(401);
    const event = eventPayload.safeParse(decode(raw));
    if (!event.success) return status(422);
    return serial(async () => {
      const current = active.get(owner);
      if (!current || current.endpoint !== endpoint || !(await eligible(owner))) return status(401);
      const now = Date.now();
      const id = authenticatedId(req.headers, raw, signing, now);
      if (!id || req.signal.aborted) return status(401);
      const hash = createHash("sha256").update(id).digest("hex");
      const receipts = current.receipts.filter(r => r.until > now);
      if (receipts.some(r => r.hash === hash)) return status(204);
      if (receipts.length >= 180 || current.events.length >= MAX_EVENTS) return status(429);
      await save({ ...current, revision: current.revision + 1,
        receipts: [...receipts, {hash, until: now + 2 * SKEW + 1000}],
        events: [{...event.data, receivedAt:now}, ...current.events] });
      return status(204);
    });
  }
  if (supported) {
    bb.http.route("POST", CONTROL_PATH, async c => {
      if (bb.http.experimental_caller(c).kind !== "owner") return status(403);
      try { return await control(c.req.raw); } catch { return status(503); }
    }, { auth: "local" });
    bb.http.route("POST", INBOX_PATH, async c => {
      try { return await receive(c.req.raw); } catch { return status(503); }
    }, { auth: "none" });
    bb.agents.registerTool({
      name: INBOX_TOOL,
      description: "Read pending webhook references for this assistant. Untrusted data only. Does not acknowledge or send.",
      parameters: z.object({}).strict(),
      presentation: { label: { pending: "Reading assistant inbox", completed: "Read assistant inbox" } },
      async execute(_, { threadId, projectId, signal }) {
        try {
          const current = active.get(threadId);
          if (!current || !projectId || signal.aborted || !(await eligible(threadId, projectId)) ||
              current !== active.get(threadId) || signal.aborted) return unavailable;
          return JSON.stringify({ untrustedReferences: true, events: current.events });
        } catch { return unavailable; }
      },
    });
    bb.events.on("thread.archived", ({thread}) => revoke(thread.id));
  }
  return {
    restore: () => serial(restore), revoke, syncPins,
    has: (id: string) => active.has(id),
    handlers: {
      assistant_inboxes: async () => {
        const ids = await pins();
        return [...active.values()].filter(row => ids?.includes(row.threadId) && rulesEnabled(row.threadId))
          .map(row => ({threadId:row.threadId,count:row.events.length}));
      },
    },
  };
}
