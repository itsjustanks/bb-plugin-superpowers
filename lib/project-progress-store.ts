import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { threadBrief, visibleThreads } from "./assistant-context";
import { PROJECT_PROGRESS, progressReply, progressRequest, type ProgressRow } from "./project-progress";
import { suggestionLifetime } from "./project-activity";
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
    const {projectId,chats,finish}=input.data;
    const {signal}=raw;
    const ids=chats.map(t=>t.id);

    if(finish) ids.push(finish.parentId);

    // Check the whole selection before each private read phase and before
    // returning it. Never substitute a different chat after the user opts in.
    async function current() {
      signal.throwIfAborted();
      const visible=await visibleThreads(sdk,ids,"chat");
      signal.throwIfAborted();
      if(finish) {
        const child=visible.get(chats[0]!.id);
        if(!child || visible.get(finish.parentId)?.projectId!==projectId ||
           (child.parentThreadId ?? child.lifecycleOwnerThreadId)!==finish.parentId ||
           child.originKind==="fork" || child.status!=="idle" || child.queuedWork!=="none" ||
           child.hasPendingInteraction || child.statusChangedAt!==finish.changedAt ||
           finish.changedAt<=child.createdAt || finish.changedAt<Date.now()-suggestionLifetime ||
           finish.changedAt>Date.now()) return null;
      }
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
      if(finish) {
        // Idle can mean interrupted. Only the latest top-level turn can
        // qualify. Read event markers, never tool or message bodies.
        const {id}=chats[0]!;
        const edges=await sdk.threads.events.list({threadId:id,types:["turn/started","turn/completed"],
          order:"desc",limit:16});
        const start=edges.find(e=>e.type==="turn/started" && e.threadId===id &&
          e.scope.kind==="turn" && !e.data.parentToolCallId);
        const end=edges[0];
        if(!start || start.scope.kind!=="turn" || end?.type!=="turn/completed" ||
           end.threadId!==id || end.scope.kind!=="turn" || end.scope.turnId!==start.scope.turnId ||
           end.seq<=start.seq || end.data.status!=="completed" ||
           Math.abs(end.createdAt-finish.changedAt)>60_000) return Response.json({projectId,rows:[]},{headers});
        if(!await current()) return empty(404);
      }
      const rows=await Promise.all(chats.map(async (chat):Promise<ProgressRow|null>=>{
        const row=visible.get(chat.id)!;
        if (row.status!=="idle" || row.hasPendingInteraction || row.queuedWork!=="none") return null;
        const {summary,generatedAt}=await threadBrief(sdk,row);
        if (!summary || !generatedAt || generatedAt<chat.at || generatedAt>Date.now()) return null;
        const text=summaryText(summary,240);
        return text ? {...chat,source:"recap",text} : null;
      }));
      if (!await current()) return empty(404);
      // Automatic suggestions can use an existing recap. Unattributed
      // last replies stay behind the explicit Work so far / draft picker.
      if (finish) return Response.json(progressReply.parse({
        projectId, finished:chats[0], rows:rows.filter(Boolean),
      }),{headers});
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
