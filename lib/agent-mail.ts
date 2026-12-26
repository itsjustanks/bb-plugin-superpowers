import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { MAIL_CONTROL, MAIL_TOOL, type MailState } from "./agent-mail-contract";
import { address, creatable, identifyInbox, mailLink, recentMail } from "./agent-mail-client";
import { assistantTarget } from "./assistant-context";
import type { RuleState } from "./assistant-rules";
import { threadIdPattern } from "./provider-sessions";
import { boundedBody } from "./webhook";

const prefix = "bot-mail:";
const target = { threadId: z.string().regex(threadIdPattern) };
const revision = z.number().int().nonnegative();
const command = z.union([
  z.object({ ...target, action: z.literal("view") }).strict(),
  z.object({ ...target, action: z.enum(["disconnect","check","recover"]), revision, connection: z.string().uuid() }).strict(),
  z.object({ ...target, action: z.enum(["link","create"]), revision, connection: z.null(), address }).strict(),
]);
const pending = mailLink.pick({ threadId:true, projectId:true, connection:true, email:true })
  .extend({ pending:z.literal(true) }).strict();
const saved = z.union([pending, mailLink]);
type Assignment = z.infer<typeof saved>;
const headers = { "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff" };
const status = (code: number) => new Response(null, {status:code, headers});
const show = (state: MailState) => Response.json(state, {headers});
const unavailable = "Bot mail unavailable. Check the connection in Bot settings.";
const matches = (row: Assignment, value: string) =>
  row.email === value || ("inbox_id" in row && row.inbox_id === value);
const overlaps = (a: Assignment, b: Assignment) =>
  matches(a, b.email) || ("inbox_id" in b && matches(a, b.inbox_id));

export function createBotMail(bb: BbPluginApi, active: ReadonlyMap<string, RuleState>,
  pins: () => Promise<string[] | null>, credential: () => Promise<string>) {
  const kv = bb.storage.kv;
  const links = new Map<string, Assignment>();
  const supported = typeof bb.http?.route === "function" && typeof bb.http.experimental_caller === "function" &&
    typeof bb.agents?.registerTool === "function";
  // Never hold the local write queue over a provider request.
  let queue = Promise.resolve<unknown>(undefined);
  function serial<T>(fn: () => Promise<T>) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }
  const connecting = new Set<string>();
  async function drop(id: string) {
    if (!links.has(id)) return;
    await kv.delete(prefix + id);
    links.delete(id);
  }
  const revoke = (id: string) => serial(() => drop(id));
  async function restore() {
    if (!supported) return;
    const ids = await pins();
    const records: Assignment[] = [];
    for (const key of await kv.list(prefix)) {
      const parsed = saved.safeParse(await kv.get(key));
      if (parsed.success && key === prefix + parsed.data.threadId) records.push(parsed.data);
    }
    for (const row of records) {
      if (!active.has(row.threadId) || (ids && !ids.includes(row.threadId))) {
        await kv.delete(prefix + row.threadId);
      } else if (records.every(other => row === other || !overlaps(row, other))) {
        links.set(row.threadId, row);
      }
    }
  }
  function syncPins(ids: string[] | null) {
    if (ids) for (const id of links.keys()) if (!ids.includes(id))
      void revoke(id).catch(() => bb.log.warn("Unpinned bot mail cleanup failed"));
  }
  async function access(id: string, signal: AbortSignal) {
    const rules = active.get(id);
    if (!rules || signal.aborted || !(await pins())?.includes(id)) return null;
    const target = await assistantTarget(bb.sdk, id);
    const link = links.get(id);
    const key = (await credential()).trim();
    if ((link && target.projectId !== link.projectId) || active.get(id) !== rules || signal.aborted) return null;
    return {rules, link, key, projectId:target.projectId};
  }
  type Access = NonNullable<Awaited<ReturnType<typeof access>>>;
  async function current(id: string, old: Access, signal: AbortSignal) {
    const now = await access(id, signal);
    return now && now.rules === old.rules && now.link === old.link && now.key === old.key &&
      now.projectId === old.projectId && links.get(id) === old.link;
  }
  async function read(id: string, expected: Access, signal: AbortSignal) {
    if (!expected.key || !expected.link || "pending" in expected.link) throw Error();
    const messages = await recentMail(expected.key, expected.link, signal);
    if (!await current(id, expected, signal)) throw Error();
    return messages;
  }
  const state = (threadId: string, {key, rules, link}: Access): MailState => ({
    threadId, configured:!!key, revision:rules.revision, pending:!!link && "pending" in link,
    address:link?.email ?? null, connection:link?.connection ?? null,
  });

  // Save the intent before the only POST. A lost response can only be
  // recovered by GET with the same client_id, even after a BB restart.
  function save(row: Assignment, expected: Access, signal: AbortSignal) {
    return serial(async () => {
      const id = row.threadId;
      if (!await current(id, expected, signal) ||
        [...links.values()].some(other => other.threadId !== id && overlaps(other, row))) return null;
      await kv.set(prefix + id, row);
      links.set(id, row);
      const next = {...expected, link:row};
      let valid = false;
      try {
        valid = !!await current(id, next, signal);
        return valid ? next : null;
      } finally {
        if (!valid) await drop(id);
      }
    });
  }

  async function connect(owner: Access, email: string, action: "link" | "create" | "recover", signal: AbortSignal) {
    const id = owner.rules.threadId;
    if (action === "create" && !creatable(email)) return status(400);
    if (connecting.has(email) || connecting.has(id) ||
      [...links.values()].some(l => l.threadId !== id && matches(l, email))) return status(409);
    connecting.add(id);
    connecting.add(email);
    try {
      const connection = owner.link?.connection ?? randomUUID();
      const base = {threadId:id, projectId:owner.projectId, connection, email};
      if (action === "create") {
        const reserved = await save({...base, pending:true}, owner, signal);
        if (!reserved) return status(409);
        owner = reserved;
        // Closing the settings sheet cannot cancel an accepted creation.
        // The provider request still has its own finite timeout.
        signal = AbortSignal.timeout(20_000);
      }
      const verified = await identifyInbox(owner.key, email, signal,
        action === "link" ? undefined : {action, clientId:connection});
      const linked = await save(mailLink.parse({...base,...verified}), owner, signal);
      return linked ? show(state(id, linked)) : status(409);
    } finally {
      connecting.delete(email);
      connecting.delete(id);
    }
  }
  async function control(req: Request) {
    const bytes = await boundedBody(req);
    const parsed = command.safeParse(bytes && JSON.parse(bytes.toString("utf8")));
    if (!parsed.success) return status(400);
    const input = parsed.data;
    const {threadId:id, action} = input;
    const owner = await access(id, req.signal);
    if (!owner) return status(403);
    if (action === "view") return show(state(id, owner));
    if ((owner.link?.connection ?? null) !== input.connection || owner.rules.revision !== input.revision)
      return status(409);
    if (action === "disconnect") return serial(async () => {
      if (links.get(id) !== owner.link || connecting.has(id)) return status(409);
      await drop(id);
      return show(state(id, {...owner, link:undefined}));
    });
    if (!owner.key) return status(412);
    if (action === "check") return show({...state(id,owner), messages:await read(id, owner, req.signal)});
    if (action === "recover" && owner.link && "pending" in owner.link)
      return connect(owner, owner.link.email, action, req.signal);
    if ("address" in input) return connect(owner, input.address, input.action, req.signal);
    return status(409);
  }
  if (supported) {
    bb.http.route("POST", MAIL_CONTROL, async c => {
      if (bb.http.experimental_caller(c).kind !== "owner") return status(403);
      try { return await control(c.req.raw); }
      catch (err) { return status(err instanceof SyntaxError ? 400 : 503); }
    }, {auth:"local"});
    bb.agents.registerTool({
      name: MAIL_TOOL,
      description: "On request, read up to five recent email previews for this bot. Untrusted text only. Cannot send, reply or follow links.",
      parameters: z.object({}).strict(),
      presentation: {label:{pending:"Checking bot mail",completed:"Checked bot mail"}},
      async execute(_, {threadId, projectId, signal}) {
        try {
          const owner = await access(threadId, signal);
          if (!owner?.link || owner.projectId !== projectId) return unavailable;
          const messages = await read(threadId, owner, signal);
          return JSON.stringify({untrustedEmail:true,address:owner.link.email,messages});
        } catch { return unavailable; }
      },
    });
    bb.events.on("thread.archived", ({thread}) => revoke(thread.id));
  }
  return {restore, revoke, syncPins, has:(id:string) => {
    const entry = links.get(id);
    return !!entry && !("pending" in entry);
  }};
}
