import { z } from "zod";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { PluginSidebarProject as Project, PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { projectKey } from "./project-home";
import { canLead, PROJECT_LEADS_CHANNEL, type LeadSwitch } from "./project-leads";
import { sameLevel, threadIdPattern } from "./provider-sessions";

const key = z.string().regex(threadIdPattern);
const placement = z.object({ threadId: key, source: projectKey, destination: projectKey }).strict();
export const filings = z.object({
  revision: z.number().int().nonnegative(),
  rows: z.array(placement).max(500).refine(rows => new Set(rows.map(p => p.threadId)).size === rows.length),
}).strict();
export const fileRequest = placement.extend({
  revision: filings.shape.revision, previous: key.nullable(),
  destinationName: z.string().min(1).max(512),
}).strict();
export type Filing = z.infer<typeof placement>;
export type Filings = z.infer<typeof filings>;
export const emptyFilings: Filings = { revision: 0, rows: [] };

// Only group a visible native parent in the user's list. Never synthesize a
// thread, change its projectId, or make it a candidate to run in another repo.
export function placedChats(threads: readonly Thread[], projects: readonly Project[],
  rows: readonly Filing[], replacements: readonly LeadSwitch[]) {
  const result = new Map<string, Filing>();
  if (!rows.length) return result;
  const scopes = new Set(projects.map(p => p.id));
  const visible = new Map(threads.map(t => [t.id, t]));
  const next = new Map(replacements.filter(r => r.replaced && !r.separate).map(r => [r.from, r.to]));
  for (const row of rows) {
    if (!scopes.has(row.source) || !scopes.has(row.destination) || row.source === row.destination) continue;
    const seen = new Set<string>();
    let id: string | undefined = row.threadId;
    let last: Thread | undefined;
    while (id && !seen.has(id)) {
      seen.add(id);
      const t = visible.get(id);
      if (t) {
        if (t.projectId !== row.source || !canLead(t) ||
          (last && (!sameLevel(last, t) || !last.environment?.id || last.environment.id !== t.environment?.id))) break;
        last = t;
      }
      id = next.get(id);
    }
    if (last && !id) result.set(last.id, row);
  }
  return result;
}

// Regrouping can join sessions the owner previously filed separately.
// Resolve the whole chain once so restoring the latest session cannot
// resurrect an older placement. Never follow mentions or a separated link.
function sessionFamily(id: string, links: readonly LeadSwitch[]) {
  const next = new Map(links.filter(r => r.replaced && !r.separate).map(r => [r.from, r.to]));
  const previous = new Map<string, string[]>();
  for (const [from, to] of next) {
    const group = previous.get(to) ?? [];
    group.push(from);
    previous.set(to, group);
  }
  const family = new Set([id]);
  for (const current of family) {
    for (const before of previous.get(current) ?? []) {
      if (family.has(before)) return null;
      family.add(before);
    }
  }
  return family;
}

export function projectFilingStore(bb: BbPluginApi, switches: () => Promise<readonly LeadSwitch[]>) {
  const path = (user: string) => "sidebar-projects:" + user;
  const get = async (user: string) => filings.parse(await bb.storage.kv.get(path(user)) ?? emptyFilings);
  let writing = Promise.resolve();
  function set(user: string, input: z.infer<typeof fileRequest>) {
    const run = writing.then(async () => {
      const { threadId, source, destination, revision, previous, destinationName } = fileRequest.parse(input);
      const saved = await get(user);
      if (revision !== saved.revision) return {ok:false};
      const family = sessionFamily(threadId, await switches());
      if (!family) return {ok:false};
      const related = (row: Filing) => row.source === source && family.has(row.threadId);
      const old = saved.rows.filter(related).at(-1);
      if ((previous !== null && old?.threadId !== previous) ||
          (previous === null && source === destination)) return {ok:false};
      const [project, chat] = await Promise.all([
        bb.sdk.projects.get({projectId:destination}), bb.sdk.threads.get({threadId}),
      ]);
      if (project.id !== destination || (project.kind === "personal" ? "Personal" : project.name) !== destinationName ||
        chat.id !== threadId || chat.projectId !== source || chat.visibility !== "visible" || chat.parentThreadId ||
        chat.archivedAt !== null || chat.deletedAt !== null || chat.lifecycleOwnerThreadId) return { ok:false };
      const rows = saved.rows.filter(row => !related(row));
      if (source !== destination && rows.length >= 500) return {ok:false, full:true};
      if (source !== destination) rows.push({threadId, source, destination});
      await bb.storage.kv.set(path(user), filings.parse({ revision:revision+1, rows }));
      try { bb.rpc.experimental_invalidate([PROJECT_LEADS_CHANNEL]); } catch { /* Re-read on reconnect. */ }
      return {ok:true};
    });
    writing = run.then(() => {}, () => {});
    return run;
  }
  return {get, set};
}
