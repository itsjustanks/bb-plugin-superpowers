// Owner-controlled notes. Shared BB memories, selected message text and model
// suggestions never reach the instruction hook unless the owner saves them here.
import { randomUUID } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { visibleThreads } from "./assistant-context";
import { boundedBody } from "./webhook";
import { sharedNotes, usageReport } from "./thread-readings";
import {
  cleanGuidance, CONTEXT_PATH, guidanceText, invalidLesson, LESSON_LIMIT,
  type ChatKey, type ContextBook, type Revision,
} from "./thread-context";

const id = z.string().regex(/^[\w-]{1,160}$/);
const target = {threadId:z.string().regex(/^thr_[\w-]{1,128}$/), projectId:id};
const prefs = {doing:z.string().max(LESSON_LIMIT), avoid:z.string().max(LESSON_LIMIT), enabled:z.boolean()};
const revision = z.string().uuid();
const fromMessage = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional();
const saved = z.object({...target, revisions:z.array(z.object({
  ...prefs, revision, fromMessage, changedAt:z.number().int().nonnegative().max(8640000000000000),
}).strict()).min(1).max(5)}).strict();
const request = z.discriminatedUnion("action", [
  z.object({...target, action:z.literal("read")}).strict(),
  z.object({...target, action:z.literal("save"), expected:revision.nullable(), fromMessage, ...prefs}).strict(),
  z.object({...target, action:z.literal("clear"), expected:revision}).strict(),
  z.object({...target, action:z.literal("memory"), scope:z.enum(["here","project","global"]),
    offset:z.number().int().min(0).max(1_000_000)}).strict(),
  z.object({...target, action:z.literal("usage")}).strict(),
]);
const prefix = "thread-preferences:";
const headers = { "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff" };
const status = (code: number) => new Response(null, {status:code, headers});
const show = (value: unknown) => Response.json(value, {headers});

export function registerThreadContext(bb: BbPluginApi, folderNotes?: (chat: ChatKey) => string | null) {
  if (typeof bb.http?.route !== "function" || typeof bb.http.experimental_caller !== "function") return Promise.resolve();
  const kv = bb.storage.kv;
  const enabled = new Map<string, { projectId:string; text:string; revision:string }>();
  const offers = new Map<string, NonNullable<ContextBook["offered"]>>();
  const canContribute = typeof bb.agents?.contributeInstructions === "function";

  function remember(chat: ChatKey, current?: Revision) {
    const text = current && guidanceText(current);
    if (current?.enabled && text && !invalidLesson(current)) {
      enabled.set(chat.threadId, {projectId:chat.projectId, revision:current.revision, text});
    } else enabled.delete(chat.threadId);
  }
  async function restore() {
    for (const key of await kv.list(prefix)) {
      if (!key.startsWith(prefix)) continue;
      const parsed = saved.safeParse(await kv.get(key));
      if (parsed.success && key === prefix + parsed.data.threadId) remember(parsed.data,parsed.data.revisions[0]);
    }
  }
  const ready = canContribute ? restore() : Promise.resolve();
  // Dynamic instructions are synchronous. No provider, project, timeline or
  // Memory lookup at turn start. An existing session may retain an older copy.
  if (canContribute) bb.agents.contributeInstructions(({threadId,projectId}) => {
    const shared = folderNotes?.({threadId,projectId}) ?? null;
    const value = enabled.get(threadId);
    if (!value || value.projectId !== projectId) return shared;
    offers.set(threadId,{revision:value.revision,at:Date.now()});
    return shared ? shared + "\n" + value.text : value.text;
  });

  let queue: Promise<unknown> = ready;
  function serial<T>(work: () => Promise<T>) {
    const next = queue.then(work);
    queue = next.catch(() => {});
    return next;
  }
  async function visible(chat: ChatKey) {
    const row = (await visibleThreads(bb.sdk,[chat.threadId],"chat")).get(chat.threadId);
    return row?.projectId === chat.projectId;
  }
  async function handle(cmd: z.infer<typeof request>) {
    const {threadId,projectId} = cmd;
    if (!await visible(cmd)) return status(404);
    if (cmd.action === "memory" || cmd.action === "usage") {
      const value = cmd.action === "memory" ? await sharedNotes(bb.sdk, cmd, cmd.scope, cmd.offset) :
        await usageReport(bb.sdk,threadId);
      return await visible(cmd) ? show(value) : status(404);
    }
    return serial(async () => {
      const key = prefix + threadId;
      const value = await kv.get(key);
      const book = value == null ? null : saved.parse(value);
      if (book && (book.threadId !== threadId || book.projectId !== projectId)) return status(404);
      if (!await visible(cmd)) return status(404);
      let revisions = book?.revisions ?? [];
      if (cmd.action !== "read") {
        if ((revisions[0]?.revision ?? null) !== cmd.expected) return status(409);
        if (cmd.action === "clear") {
          await kv.delete(key);
          offers.delete(threadId);
          revisions = [];
        } else {
          const guidance = cleanGuidance(cmd);
          if ((guidance.enabled && !canContribute) || invalidLesson(guidance) || !guidanceText(guidance)) return status(400);
          const current = { ...guidance, changedAt: Date.now(), revision:randomUUID(),
            ...(cmd.fromMessage ? {fromMessage:cmd.fromMessage} : {}) };
          revisions = [current,...revisions.slice(0,4)];
          await kv.set(key, {threadId,projectId,revisions});
        }
        remember(cmd,revisions[0]);
        if (!await visible(cmd)) return status(404);
      }
      const offer = offers.get(threadId);
      return show({revisions,canContribute,offered:offer && revisions.some(r => r.revision === offer.revision)
        ? offer : null} satisfies ContextBook);
    });
  }
  bb.http.route("POST", CONTEXT_PATH, async c => {
    if (bb.http.experimental_caller(c).kind !== "owner") return status(403);
    const bytes = await boundedBody(c.req.raw,8192);
    if (!bytes) return status(400);
    let body: unknown;
    try { body = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
    catch { return status(400); }
    const input = request.safeParse(body);
    if (!input.success) return status(400);
    try { await ready; return await handle(input.data); }
    catch { return status(503); }
  }, {auth:"local"});
  bb.events?.on("thread.deleted", ({thread}) => serial(async () => {
    enabled.delete(thread.id);
    offers.delete(thread.id);
    await kv.delete(prefix + thread.id);
  }));
  return ready;
}
