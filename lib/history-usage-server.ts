import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { historyChunk, historyPath, historyRequest, type HistoryRequest } from "./history-usage";

// Count only the payload delivered by the supported event API. Never read BB's
// database, retain text, or return an event or workspace path to the browser.
async function measure(sdk: BbPluginApi["sdk"], request: HistoryRequest, signal: AbortSignal) {
  const {threadId, projectId, archived, after} = request;
  async function visible() {
    signal.throwIfAborted();
    const rows = await sdk.threads.list({threadIds:[threadId], limit:1, archived, includeHidden:false, signal});
    const t = rows[0];
    return t?.id === threadId && t.projectId === projectId && t.visibility === "visible" &&
      t.deletedAt === null && (t.archivedAt !== null) === archived;
  }
  if (!await visible()) return;
  const api = sdk.threads.events;
  let through = request.through;
  if (through === null) {
    const [last] = await api.list({threadId, afterSeq:0, order:"desc", limit:1, signal});
    if (last && last.threadId !== threadId) throw Error();
    through = last?.seq ?? 0;
  }
  let cursor = after, events = 0, bytes = 0, commandBytes = 0;
  const encoder = new TextEncoder();
  // A fixed high-water mark avoids chasing a streaming response. Sequence
  // numbers can have gaps, so never derive event counts from the cursor.
  for (let page = 0; cursor < through && page < 5 && bytes < 4*1024*1024; page++) {
    signal.throwIfAborted();
    const rows = await api.list({threadId, afterSeq:cursor, order:"asc", limit:100, signal});
    if (!rows.length || rows.length > 100) throw Error();
    for (const row of rows) {
      if (row.threadId !== threadId || row.seq <= cursor || row.seq > through) throw Error();
      const n = encoder.encode(JSON.stringify(row.data)).length;
      bytes += n;
      const item = (row.data as {item?:{type?:string}} | null)?.item;
      if (item?.type === "commandExecution") commandBytes += n;
      cursor = row.seq;
      events++;
      if (cursor === through) break;
    }
  }
  if (!await visible()) return;
  return historyChunk.parse({threadId, projectId, archived, after, cursor, through, events, bytes, commandBytes});
}

export function registerHistoryUsage(bb: BbPluginApi) {
  if (!bb.http?.route || !bb.http.experimental_caller || !bb.sdk?.threads?.events?.list) return;
  const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
  const empty = (status:number) => new Response(null, {status,headers});
  const busy = new Set<string>();
  bb.http.route("POST",historyPath,async c=>{
    if (bb.http.experimental_caller(c).kind !== "owner") return empty(403);
    const req = c.req.raw;
    const input = historyRequest.safeParse(await req.json().catch(()=>null));
    if (!input.success) return empty(400);
    const id = input.data.threadId;
    if (busy.has(id) || busy.size >= 2) return empty(429);
    busy.add(id);
    try {
      const result = await measure(bb.sdk,input.data,req.signal);
      return result ? Response.json(result,{headers}) : empty(404);
    } catch { return empty(503); }
    finally { busy.delete(id); }
  },{auth:"local"});
}
