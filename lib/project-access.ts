import { createHmac, randomBytes } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { listBoard, publicTask, shortLabel, taskBoards } from "./linked-tasks";
import { PROJECT_HOME, projectConnections, projectRequest, projectTasks, type ProjectRequest } from "./project-home";
import { boundedBody } from "./webhook";

const gateway = "bb--mcp-gateway";
const snapshot = z.object({
  project:z.object({id:z.string(), name:z.string()}),
  connections:z.array(z.object({
    id:z.string(), connection:z.string(), name:z.string(), url:z.string(),
    homeProjectId:z.string().nullable(), enabled:z.boolean(), override:z.enum(["on","off"]).nullable(),
    signedIn:z.boolean(), on:z.boolean(),
  })),
});
const changed = z.object({connection:z.object({id:z.string()})});
const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty = (status:number) => new Response(null,{status,headers});
const send = (body:unknown) => Response.json(body,{headers});

// Reads are project-scoped. Project access changes stay with BB's gateway.
// Never put a URL, credential, task body or cross-project list on the wire.
export function registerProjectHome(bb:BbPluginApi) {
  if (!bb.http?.route || !bb.http.experimental_caller) return;
  const {sdk} = bb;
  // BB can list Gateway as running even when its experiment registered no
  // methods. BB refreshes factories which read the flag when it changes.
  const gatewayOn = bb.experimental_experiment?.("mcpGateway");
  const secret = randomBytes(32);
  const pending = new Set<string>();
  async function connections(projectId:string) {
    const data = await sdk.plugins.callRpc({pluginId:gateway,method:"access.project",input:{projectId},outputSchema:snapshot});
    if (data.project.id !== projectId) throw Error("Project changed");
    const ids = new Set<string>();
    const rows = data.connections.filter(row => row.homeProjectId === null || row.homeProjectId === projectId).map(row=>{
      if (ids.has(row.id)) throw Error("Ambiguous connection");
      ids.add(row.id);
      return {
        id:row.id, name:shortLabel(row.name), slug:shortLabel(row.connection), on:row.on,
        enabled:row.enabled, override:row.override,
        revision:createHmac("sha256",secret).update(JSON.stringify([data.project,row])).digest("hex"),
      };
    });
    return projectConnections.parse({projectId,rows});
  }
  async function serve(input:ProjectRequest,signal:AbortSignal) {
    const {projectId} = input;
    const project = await sdk.projects.get({projectId,signal});
    if (project.id !== projectId) return empty(404);
    if (input.action === "tasks") {
      const boards = await taskBoards(sdk,projectId);
      const {page} = input;
      const index = page ? boards.findIndex(row=>row.id===page.board) : 0;
      if (index<0) return empty(409);
      const board = boards[index]?.id;
      if (!board) return send({projectId,boards,board:null,rows:[],next:null});
      const {tasks,nextCursor} = await listBoard(sdk,board,page?.cursor);
      if (JSON.stringify(await taskBoards(sdk,projectId)) !== JSON.stringify(boards)) return empty(409);
      const following = boards[index+1];
      const next = nextCursor ? {board,cursor:nextCursor} : following ? {board:following.id} : null;
      return send(projectTasks.parse({projectId,boards,board,rows:tasks.filter(t=>t.projectId===board).map(publicTask),next}));
    }
    // BB omits Personal from the project access inventory. Never translate
    // a missing project into a change to the connection's global default.
    if (project.kind !== "standard") return empty(404);
    if (gatewayOn === false) return empty(424);
    if (input.action === "connections") return send(await connections(projectId));
    const id = input.connection;
    if (pending.has(id)) return empty(409);
    pending.add(id);
    try {
      const before = (await connections(projectId)).rows.find(row=>row.id===id);
      if (!before || input.expected!==before.revision || before.override===input.override) return empty(409);
      signal.throwIfAborted();
      // Once accepted, finish checking the result even if the pane closes.
      const ack = await sdk.plugins.callRpc({pluginId:gateway,method:"access.setProject",
        input:{projectId,connection:id,override:input.override},outputSchema:changed});
      const after = await connections(projectId);
      const updated = after.rows.find(row=>row.id===id);
      if (ack.connection.id!==id || updated?.override!==input.override ||
          updated.on !== (input.override===null ? updated.enabled : input.override==="on")) return empty(503);
      return send(after);
    } finally { pending.delete(id); }
  }
  bb.http.route("POST",PROJECT_HOME,async c=>{
    if (bb.http.experimental_caller(c).kind !== "owner") return empty(403);
    const raw = c.req.raw;
    const bytes = await boundedBody(raw,16*1024);
    if (!bytes) return empty(400);
    let body:unknown;
    try {body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}
    catch {return empty(400);}
    const result=projectRequest.safeParse(body);
    if (!result.success) return empty(400);
    try {return await serve(result.data,raw.signal);}
    catch {
      if (result.data.action === "tasks" && !raw.signal.aborted) {
        try {
          const {plugins} = await sdk.plugins.list({signal:raw.signal});
          if (!plugins.some(p=>p.id==="tasks" && p.enabled && p.status==="running")) return empty(424);
        } catch { /* An unreadable inventory cannot prove the plugin is off. */ }
      }
      return empty(503);
    }
  },{auth:"local"});
}
