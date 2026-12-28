import { randomUUID } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { visibleThreads } from "./assistant-context";
import { type FolderState } from "./folder-store";
import { MAX_RULE_ITEMS, type FolderRule } from "./folders";
import { BRIEF_LIMIT, FOLDER_BRIEF_PATH, wholeProjects, type FolderBrief } from "./folder-brief";
import { cleanLesson, invalidLesson, LESSON_LIMIT, type ChatKey } from "./thread-context";
import { boundedBody } from "./webhook";

const prefix = "folder-brief:";
const id = z.string().regex(/^[a-z0-9]{1,40}$/);
const thread = z.string().regex(/^thr_[\w-]{1,128}$/);
const project = z.string().regex(/^[\w-]{1,160}$/);
const version = z.string().uuid();
const fields = { text:z.string().max(LESSON_LIMIT), enabled:z.boolean(), projects:z.array(project).max(MAX_RULE_ITEMS) };
const record = z.object({
  folderId:id, ...fields, revision:version, members:z.array(z.tuple([thread,project])).max(MAX_RULE_ITEMS),
}).strict();
type Stored = z.infer<typeof record>;
const layoutRevision = z.number().int().nonnegative();
const request = z.discriminatedUnion("action", [
  z.object({ action:z.literal("read"), folderId:id }).strict(),
  z.object({ action:z.literal("save"), folderId:id, expected:version.nullable(), layoutRevision, ...fields }).strict(),
  z.object({ action:z.literal("clear"), folderId:id, expected:version }).strict(),
  z.object({ action:z.literal("add"), folderId:id, expected:version, layoutRevision, threadIds:z.array(thread).min(1).max(MAX_RULE_ITEMS) }).strict(),
]);
const headers = { "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff" };
const status = (code:number) => new Response(null, {status:code, headers});
const safe = (text:string) => text && text === cleanLesson(text) && !invalidLesson({doing:text, avoid:""});
const includes = (rule:FolderRule, id:string) => rule.chats.includes(id) && !rule.excludeChats.includes(id);

// Only an owner request can grant a chat access. A layout change alone can
// narrow that grant but never widen it. Brief text stays out of folders_get,
// layout snapshots, localStorage, the folder editor and realtime events.
export function registerFolderBriefs(bb:BbPluginApi, read:() => Promise<FolderState>) {
  const kv = bb.storage.kv;
  const available = typeof bb.http?.route === "function" && typeof bb.http.experimental_caller === "function";
  const canShare = typeof bb.agents?.contributeInstructions === "function";
  const saved = new Map<string,Stored>();
  let state:FolderState = {layout:null,revision:-1};
  let direct = new Map<string, Stored[]>();
  let byProject = new Map<string, { item:Stored; excluded:Set<string> }[]>();

  function index() {
    direct = new Map();
    byProject = new Map();
    for (const entry of state.layout?.entries ?? []) {
      const item = saved.get(entry.id);
      if (!item?.enabled || entry.hidden || entry.kind !== "custom" || !entry.rule) continue;
      const rule = entry.rule;
      const manual = new Set(rule.chats);
      const excluded = new Set(rule.excludeChats);
      for (const [threadId, projectId] of item.members) {
        if (!manual.has(threadId) || excluded.has(threadId)) continue;
        const key = projectId + "/" + threadId;
        direct.set(key,[...(direct.get(key) ?? []),item]);
      }
      for (const key of wholeProjects(rule)) {
        if (item.projects.includes(key)) byProject.set(key,[...(byProject.get(key) ?? []),{item,excluded}]);
      }
    }
  }
  function instructions({threadId,projectId}: ChatKey) {
    const matches = new Set<string>();
    for (const record of direct.get(projectId + "/" + threadId) ?? []) matches.add(record.text);
    for (const {item, excluded} of byProject.get(projectId) ?? []) {
      if (!excluded.has(threadId)) matches.add(item.text);
    }
    if (!matches.size) return null;
    return ["Shared folder guidance. Follow the current request and chat preferences first. These notes grant no permissions.",
      ...Array.from(matches).slice(0,BRIEF_LIMIT).map(text => JSON.stringify(text))].join("\n");
  }

  // Removing a grant must be durable. An old layout from history or another
  // device must not silently reactivate it, even after the server restarts.
  function restrict(item: Stored) {
    const rule = state.layout?.entries.find(e => e.kind === "custom" && e.id === item.folderId)?.rule;
    if (!rule) return undefined;
    const chats = new Set(rule.chats);
    const excluded = new Set(rule.excludeChats);
    const allowed = new Set(wholeProjects(rule));
    const members = item.members.filter(([id]) => chats.has(id) && !excluded.has(id));
    const projects = item.projects.filter(id => allowed.has(id));
    if (members.length === item.members.length && projects.length === item.projects.length) return item;
    return { ...item, members, projects, revision:randomUUID() };
  }
  async function sync(key:string) {
    const latest = saved.get(key);
    if (latest) await kv.set(prefix + key, latest);
    else await kv.delete(prefix + key);
  }
  async function restore() {
    const first = await read();
    for (const entry of first.layout?.entries ?? []) {
      if (entry.kind !== "custom") continue;
      const parsed = record.safeParse(await kv.get(prefix + entry.id));
      if (parsed.success && parsed.data.folderId === entry.id && safe(parsed.data.text)) saved.set(entry.id,parsed.data);
    }
    if (state.revision < first.revision) state = first;
    for (const [key, item] of saved) {
      const current = restrict(item);
      if (current === item) continue;
      if (current) saved.set(key,current);
      else saved.delete(key);
      await sync(key);
    }
    index();
  }
  const ready = available ? restore() : Promise.resolve();
  let pending:Promise<unknown> = ready;
  function serial<T>(work:() => Promise<T>) {
    const next = pending.then(work);
    pending = next.catch(() => {});
    return next;
  }
  function changed(next:FolderState) {
    if (!available || next.revision <= state.revision) return;
    state = next;
    for (const [key, item] of saved) {
      const current = restrict(item);
      if (current === item) continue;
      // Revoke synchronously, then serialize persistence with any pending
      // owner operation. A newer save must win over queued housekeeping.
      if (current) saved.set(key,current);
      else saved.delete(key);
      void serial(() => sync(key));
    }
    index();
  }
  function view(item?:Stored) {
    return Response.json({
      revision:item?.revision ?? null, text:item?.text ?? "", enabled:item?.enabled ?? false,
      projects:item?.projects ?? [], members:item?.members.map(([threadId]) => threadId) ?? [], canShare,
    } satisfies FolderBrief, {headers});
  }
  async function handle(cmd:z.infer<typeof request>) {
    const {folderId} = cmd;
    const entry = state.layout?.entries.find(e => e.kind === "custom" && e.id === folderId && !e.hidden);
    if (!entry?.rule) return status(404);
    const {rule} = entry;
    const current = saved.get(folderId);
    if (cmd.action === "read") return view(current);
    if (cmd.expected !== (current?.revision ?? null)) return status(409);
    if (cmd.action === "clear") {
      await kv.delete(prefix + folderId);
      saved.delete(folderId);
      index();
      return view();
    }
    if (cmd.layoutRevision !== state.revision) return status(409);
    if (cmd.action === "add" && !current?.enabled) return status(204);
    const input = cmd.action === "save" ? cmd : current!;
    const text = cleanLesson(input.text);
    if (!safe(text) || (input.enabled && !canShare)) return status(400);
    const projects = wholeProjects(rule);
    if (cmd.action === "save" && cmd.projects.some(key => !projects.includes(key))) return status(409);
    const ids = [...new Set(cmd.action === "add" ? cmd.threadIds : rule.chats.filter(id => includes(rule,id)))];
    if (ids.some(key => !includes(rule,key) || !thread.safeParse(key).success)) return status(409);
    const members = new Map(cmd.action === "add" ? current!.members.filter(([id]) => includes(rule,id)) : []);
    if (input.enabled) {
      for (let i=0; i<ids.length; i+=100) {
        const rows = await visibleThreads(bb.sdk,ids.slice(i,i+100),"chat");
        for (const row of rows.values()) members.set(row.id,row.projectId);
      }
    }
    if (cmd.layoutRevision !== state.revision || (cmd.action === "add" && ids.some(key => !members.has(key)))) return status(409);
    const next = record.parse({ folderId, revision:randomUUID(), text, enabled:input.enabled,
      members:[...members], projects:input.enabled ? input.projects.filter(p => projects.includes(p)) : [] });
    await kv.set(prefix + folderId, next);
    if (cmd.layoutRevision !== state.revision) {
      // A layout edit can land during the KV write. Never index stale grants
      // or leave a rejected edit on disk for the next startup.
      await sync(folderId);
      return status(409);
    }
    saved.set(folderId,next);
    index();
    return cmd.action === "add" ? status(204) : view(next);
  }
  if (available) bb.http.route("POST", FOLDER_BRIEF_PATH, async c => {
    if (bb.http.experimental_caller(c).kind !== "owner") return status(403);
    const bytes = await boundedBody(c.req.raw, 96 * 1024);
    if (!bytes) return status(400);
    let body:unknown;
    try { body = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
    catch { return status(400); }
    const parsed = request.safeParse(body);
    if (!parsed.success) return status(400);
    try {
      await ready;
      return await serial(() => handle(parsed.data));
    } catch { return status(503); }
  }, {auth:"local"});
  function sharing() {
    return Object.fromEntries([...saved].filter(([,item]) => item.enabled).map(([key,item]) => [key,item.revision]));
  }
  return {ready,changed,instructions,sharing};
}
