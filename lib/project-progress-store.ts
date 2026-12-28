import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { threadBrief, visibleThreads } from "./assistant-context";
import { PROJECT_PROGRESS, progressReply, progressRequest, type ProgressRow } from "./project-progress";
import { boundedBody } from "./webhook";
import { summaryText } from "./work-so-far";

const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty = (status:number)=>new Response(null,{status,headers});

export function registerProjectProgress(bb:BbPluginApi) {
  if (!bb.http?.route || !bb.http.experimental_caller) return;
  const {sdk}=bb;
  bb.http.route("POST",PROJECT_PROGRESS,async c=>{
    if (bb.http.experimental_caller(c).kind!=="owner") return empty(403);
    const raw=c.req.raw;
    const bytes=await boundedBody(raw,2048);
    if (!bytes) return empty(400);
    let payload:unknown;
    try { payload=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
    catch { return empty(400); }
    const input=progressRequest.safeParse(payload);
    if (!input.success) return empty(400);
    const {projectId,chats}=input.data;
    const {signal}=raw;
    const ids=chats.map(t=>t.id);

    // Check the whole selection before each private read phase and before
    // returning it. Never substitute a different chat after the user opts in.
    async function current() {
      signal.throwIfAborted();
      const visible=await visibleThreads(sdk,ids,"chat");
      signal.throwIfAborted();
      return chats.every(({id,at})=>{
        const row=visible.get(id);
        return row?.projectId===projectId &&
          Math.max(row.statusChangedAt || row.updatedAt,row.latestAttentionAt)===at;
      }) ? visible : null;
    }

    try {
      const project=await sdk.projects.get({projectId,signal});
      if (project.id!==projectId) return empty(404);
      const visible=await current();
      if (!visible) return empty(404);
      const rows=await Promise.all(chats.map(async (chat):Promise<ProgressRow|null>=>{
        const row=visible.get(chat.id)!;
        if (row.status!=="idle" || row.hasPendingInteraction || row.queuedWork!=="none") return null;
        const {summary,generatedAt}=await threadBrief(sdk,row);
        if (!summary || !generatedAt || generatedAt<chat.at || generatedAt>Date.now()) return null;
        const text=summaryText(summary,240);
        return text ? {...chat,source:"recap",text} : null;
      }));
      if (!await current()) return empty(404);
      if (rows.includes(null)) {
        // SDK output is just the last assistant answer. It has no message
        // sequence or timestamp, so link to the chat and label it as a reply.
        const reads=await Promise.allSettled(chats.map(async (chat,i)=>{
          if (rows[i]) return;
          const {output}=await sdk.threads.output({threadId:chat.id,signal});
          const text=output && summaryText(output,240);
          if (text) rows[i]={...chat,source:"reply",text};
        }));
        if (!await current()) return empty(404);
        // A single unavailable reply shouldn't hide another chat's recap.
        if (!rows.some(Boolean) && reads.some(read=>read.status==="rejected")) return empty(503);
      }
      const useful=rows.filter((row):row is ProgressRow=>row!==null)
        .filter((row,i,all)=>all.findIndex(other=>other.text===row.text)===i);
      return Response.json(progressReply.parse({projectId,rows:useful}),{headers});
    } catch { return empty(503); }
  },{auth:"local"});
}
