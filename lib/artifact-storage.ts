import { z } from "zod";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { projectKey } from "./project-home";
import { retention, reviewId, storagePath, type Usage } from "./artifact-review";

const pluginId="bb--storage-retention";
const reports=z.object({hosts:z.array(z.object({
  hostId:z.string(),
  report:z.object({
    hostId:z.string(),scannedAt:z.number().int().positive(),
    largestThreads:z.array(z.object({
      threadId:z.string(), projectId:z.string(), hidden:z.boolean(), archivedAt:z.number().nullable(),
      sizeBytes:z.number().int().nonnegative(),
    })),
  }).nullable(),
}))});

// Storage & Retention already measures files. Reading its cache must not
// start a scan, leak other titles or forward machine paths. A missing
// measurement is unknown, never a zero-sized or disposable directory.
export async function readUsage(sdk:BbPluginApi["sdk"], scope:{threadId?:string; projectId?:string; archived:boolean}, signal:AbortSignal):Promise<Usage> {
  signal.throwIfAborted();
  const [data,state]=await Promise.all([
    sdk.plugins.callRpc({pluginId,method:"hosts",input:null,outputSchema:reports}),
    sdk.plugins.callRpc({pluginId,method:"state",input:null,outputSchema:z.object({policy:retention})}).catch(()=>null),
  ]);
  signal.throwIfAborted();
  const measures:Usage["sizes"]=[];
  for(const {hostId,report} of data.hosts) {
    if (!report || report.hostId!==hostId) continue;
    for(const item of report.largestThreads.slice(0,20)) {
      const {threadId,projectId,hidden,archivedAt,sizeBytes}=item;
      if ((scope.projectId && scope.projectId!==projectId) || hidden || (archivedAt!==null)!==scope.archived || !reviewId.safeParse(threadId).success ||
        (scope.threadId && threadId!==scope.threadId)) continue;
      measures.push({threadId,projectId,hostId,bytes:sizeBytes,scannedAt:report.scannedAt});
      if (measures.length>=500) throw Error("Too many results");
    }
  }
  const ids=[...new Set(measures.map(m=>m.threadId))];
  const visible=new Map<string,string>();
  for(let i=0;i<ids.length;i+=100) {
    signal.throwIfAborted();
    const threadIds=ids.slice(i,i+100);
    const live=await sdk.threads.list({threadIds,limit:threadIds.length,archived:scope.archived,includeHidden:false,signal});
    for(const row of live) if (threadIds.includes(row.id) && row.visibility==="visible" && row.deletedAt===null &&
      (row.archivedAt!==null)===scope.archived) visible.set(row.id,row.projectId);
  }
  signal.throwIfAborted();
  return {sizes:measures.filter(m=>visible.get(m.threadId)===m.projectId),policy:state?.policy??null};
}

export function registerArtifactStorage(bb:BbPluginApi) {
  if (!bb.http?.route || !bb.http.experimental_caller || !bb.sdk?.plugins?.callRpc) return;
  const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
  const empty=(status:number)=>new Response(null,{status,headers});
  bb.http.route("GET",storagePath,async c=>{
    if (bb.http.experimental_caller(c).kind!=="owner") return empty(403);
    try {
      const req=c.req.raw;
      const params=new URL(req.url).searchParams;
      const id=params.get("threadId");
      const projectId=params.get("projectId");
      if (projectId!==null && (!projectKey.safeParse(projectId).success || params.getAll("projectId").length!==1)) return empty(400);
      const lifecycle=params.get("archived")??"0";
      if ((id!==null&&!reviewId.safeParse(id).success) || !["0","1"].includes(lifecycle)) return empty(400);
      const snapshot=await readUsage(bb.sdk,{archived:lifecycle==="1",threadId:id??undefined,projectId:projectId??undefined},req.signal);
      return Response.json(snapshot,{headers});
    } catch { return empty(503); }
  },{auth:"local"});
}
