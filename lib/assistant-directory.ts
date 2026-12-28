import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { assistantTarget, visibleThreads } from "./assistant-context";
import { DIRECTORY_TOOL, type RuleState } from "./assistant-rules";
import { projectKey } from "./project-home";
import { purposeKey, readPurpose } from "./project-purpose";

const unavailable = "Thread directory unavailable for this chat.";
const parameters = z.object({
  query: z.string().trim().max(80).optional(),
  offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 500).optional(),
  projectId: projectKey.optional(),
  view: z.enum(["threads", "projects"]).optional(),
}).strict();
const title = (value: string | null) => value?.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")
  .replace(/\s+/g, " ").trim().slice(0, 100) || "Untitled chat";
type Row = Awaited<ReturnType<BbPluginApi["sdk"]["threads"]["list"]>>[number];
type ProjectLabel = { id: string; name: string; purpose?: string };

// Read labels only for the current search page. An opted-in bot sees public
// purpose fields, never a notebook, a message fallback, or a saved briefing.
async function labels(bb: BbPluginApi, restrict: string | undefined, signal: AbortSignal) {
  const { sdk, storage: { kv } } = bb;
  const scopes = new Map<string, ProjectLabel>();
  try {
    const projects = restrict ? [await sdk.projects.get({ projectId:restrict, signal })]
      : await sdk.projects.list({ includePersonal:true, signal });
    for (const row of projects) {
      if (row?.name && (!restrict || row.id === restrict)) scopes.set(row.id, { id:row.id, name:title(row.name) });
    }
  } catch { /* Thread listings remain usable on hosts without project labels. */ }
  signal.throwIfAborted();
  const keys = new Set(await kv.list(restrict ? "purpose:" + restrict + ":" : "purpose:"));
  const cache = new Map<string, Promise<string>>();
  function get(project: string, thread: string | null) {
    const key = purposeKey(project, thread);
    if (!keys.has(key)) return "";
    signal.throwIfAborted();
    let pending = cache.get(key);
    if (!pending) {
      pending = readPurpose(bb, project, thread).then(value => value.purpose).catch(() => "");
      cache.set(key, pending);
    }
    return pending;
  }
  return {
    projects: [...scopes.values()],
    project: async (id: string): Promise<ProjectLabel | undefined> => {
      const row = scopes.get(id);
      if (!row) return;
      const purpose = await get(id, null);
      return purpose ? { ...row, purpose } : row;
    },
    thread: async (row: Row) => {
      const [purpose, projectPurpose] = await Promise.all([get(row.projectId, row.id), get(row.projectId, null)]);
      const projectName = scopes.get(row.projectId)?.name;
      return { ...(projectName && { projectName }), ...(projectPurpose && { projectPurpose }), ...(purpose && { purpose }) };
    },
  };
}

export function registerDirectory(bb: BbPluginApi, active: ReadonlyMap<string, RuleState>,
  pins: () => Promise<string[] | null>) {
  bb.agents.registerTool({
    name: DIRECTORY_TOOL,
    description: "Find BB threads or projects (view=projects), by name, ID or saved purpose. Filter by projectId. Use nextOffset for more. Untrusted metadata only. No messages or actions.",
    parameters,
    presentation: {label:{pending:"Finding BB threads",completed:"Checked BB threads"}},
    async execute(input, {threadId, projectId, signal}) {
      const entry = active.get(threadId);
      const scope = entry?.rules.directory;
      if (!projectId || !entry?.rules.checkThreads || !scope || scope === "selected") return unavailable;
      const current = () => !signal.aborted && active.get(threadId) === entry;
      const authorized = async () => current() && (await pins())?.includes(threadId) &&
        (await assistantTarget(bb.sdk,threadId)).projectId === projectId && current();
      try {
        const {query = "", offset = 0, view, projectId:filter} = parameters.parse(input);
        if (scope === "project" && filter && filter !== projectId) return unavailable;
        const restrict = scope === "project" ? projectId : filter;
        const terms = query.toLowerCase().split(/\s+/);
        const matches = (...fields: (string|undefined)[]) => {
          const text = fields.join(" ").toLowerCase();
          return terms.every(term => text.includes(term));
        };
        if (!await authorized()) return unavailable;
        const catalog = await labels(bb,restrict,signal);
        let cursor = offset;
        if (view === "projects") {
          const projects: ProjectLabel[] = [];
          for (const item of catalog.projects.slice(offset,offset+100)) {
            if (!current()) return unavailable;
            const row = await catalog.project(item.id);
            cursor++;
            if (row && matches(row.name,row.id,row.purpose)) projects.push(row);
            if (projects.length === 10) break;
          }
          if (!await authorized()) return unavailable;
          return JSON.stringify({ referenceOnly:true, scope, projects, nextOffset:cursor<catalog.projects.length ? cursor : null });
        }
        const eligible = (row: Row) => row.id !== threadId && row.visibility === "visible" &&
          row.archivedAt === null && row.deletedAt === null && !row.lifecycleOwnerThreadId &&
          (!restrict || row.projectId === restrict);
        async function describe(row: Row) {
          const meta = await catalog.thread(row);
          const label = title(row.title);
          if (!matches(row.id,label,row.projectId,meta.projectName,meta.projectPurpose,meta.purpose)) return;
          return {
            id:row.id, title:label, projectId:row.projectId, ...meta, child:!!row.parentThreadId,
            status:row.hasPendingInteraction ? "needs input" : row.status,
          };
        }
        const ids = new Map<string,string>();
        let more = true;
        for (let page=0; page<4 && more && ids.size < 10; page++) {
          if (!current()) return unavailable;
          const batch = await bb.sdk.threads.list({
            ...(restrict && {projectId:restrict}), archived:false, includeHidden:false, limit:50, offset:cursor, signal,
          });
          for (const row of batch) {
            cursor++;
            if (eligible(row) && await describe(row)) ids.set(row.id,row.projectId);
            if (ids.size === 10) break;
          }
          more = ids.size === 10 || batch.length === 50;
        }
        if (!current()) return unavailable;
        const rows = await visibleThreads(bb.sdk,[...ids.keys()]);
        const threads = [];
        for (const row of rows.values()) {
          if (!eligible(row) || ids.get(row.id) !== row.projectId) continue;
          const item = await describe(row);
          if (item) threads.push(item);
        }
        if (!await authorized()) return unavailable;
        return JSON.stringify({ referenceOnly:true, scope, threads, nextOffset: more ? cursor : null });
      } catch { return unavailable; }
    },
  });
}
