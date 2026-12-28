import { randomUUID } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { boundedBody } from "./webhook";
import { PROJECT_MEMORY, memoryRequest, memoryIndex, memoryDetail, privateMemory, type MemoryRequest } from "./project-memory";

const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty = (status:number)=>new Response(null,{status,headers});
const index = (value:unknown)=>Response.json(memoryIndex.parse(value),{headers});
const detail = (value:unknown)=>Response.json(memoryDetail.parse(value),{headers});

// BB 0.52 exposes one server-wide inventory, no scoped get or create RPC.
// Do not cache it, return raw rows, or carry caller-provided metadata into edits.
const native = z.strictObject({
  id:z.string(),scope:z.enum(["project","global"]),projectId:z.string().nullable(),
  name:z.string(),summary:z.string(),details:z.string(),
  kind:z.enum(["fact","preference","decision","procedure","episode","reference"]),
  tags:z.array(z.string()),importance:z.number().int().min(0).max(100),pinned:z.boolean(),
  sourceThreadId:z.string().nullable(),writeReason:z.string(),version:z.number().int().positive(),
  createdAt:z.number(),updatedAt:z.number(),
});
const inventory = z.object({memories:z.array(native)});
const updated = z.object({memory:native});
const forgotten = z.object({deleted:native.pick({id:true,version:true})});

export function registerProjectMemory(bb:BbPluginApi) {
  if (!bb.http?.route || !bb.http.experimental_caller) return;
  const pending = new Set<string>();

  async function fromBB(cmd:MemoryRequest,signal:AbortSignal) {
    const {projectId,source}=cmd;
    if(cmd.action==="add" || cmd.action==="agreements")return empty(400);
    const pluginId="memory";
    const {memories}=await bb.sdk.plugins.callRpc({pluginId,method:"listMemories",input:null,outputSchema:inventory,signal});
    const rows=memories.filter(m=>m.scope==="project" && m.projectId===projectId);
    const list=()=>index({projectId,source,rows:rows.map(({id,version,summary,name})=>({id,version,summary,name}))});
    if(cmd.action==="list")return list();
    const {id,version}=cmd;
    const pos=rows.findIndex(m=>m.id===id);
    const row=rows[pos];
    if(!row || row.version!==version || memories.filter(m=>m.id===id).length!==1)return empty(409);
    if(cmd.action==="inspect")return detail({projectId,source,id,version,summary:row.summary,details:row.details});
    // The native writer resolves an ID *or name* within project + global.
    // Refuse ambiguous targets, even if the version happens to match.
    if(memories.some(m=>m.name===id && m.id!==id && (m.scope==="global" || m.projectId===projectId)))return empty(409);
    signal.throwIfAborted();
    const expectedVersion=version;
    if(cmd.action==="forget"){
      const {deleted}=await bb.sdk.plugins.callRpc({pluginId,method:"deleteMemory",input:{id,expectedVersion},outputSchema:forgotten});
      if(deleted.id!==id || deleted.version!==version+1)return empty(503);
      rows.splice(pos,1);
    } else {
      if(!cmd.details)return empty(400);
      const {kind,tags,pinned,importance}=row;
      const {memory}=await bb.sdk.plugins.callRpc({pluginId,method:"updateMemory",outputSchema:updated,
        input:{id,expectedVersion,summary:cmd.summary,details:cmd.details,kind,tags,pinned,importance}});
      if(memory.id!==id || memory.version!==version+1 || memory.scope!=="project" || memory.projectId!==projectId ||
        memory.name!==row.name || memory.summary!==cmd.summary || memory.details!==cmd.details)return empty(503);
      rows[pos]=memory;
    }
    return list();
  }

  async function fromPrivate(cmd:MemoryRequest,signal:AbortSignal) {
    const {projectId,source}=cmd;
    const key="project-memory:owner:"+projectId;
    const raw=await bb.storage.kv.get(key);
    const state=privateMemory.parse(raw===undefined?{projectId,source,revision:0,dos:"",donts:"",rows:[]}:raw);
    if(state.projectId!==projectId)return empty(409);
    const list=()=>index({...state,rows:state.rows.map(({id,version,summary})=>({id,version,summary}))});
    if(cmd.action==="list")return list();
    if("revision" in cmd && state.revision!==cmd.revision)return empty(409);
    const version=state.revision+1;
    if(cmd.action==="agreements"){
      state.dos=cmd.dos;
      state.donts=cmd.donts;
    } else if(cmd.action==="add"){
      if(state.rows.length>=100)return empty(413);
      state.rows.unshift({id:randomUUID(),version,summary:cmd.summary,details:cmd.details});
    } else {
      const pos=state.rows.findIndex(row=>row.id===cmd.id);
      const row=state.rows[pos];
      if(!row || row.version!==cmd.version)return empty(409);
      if(cmd.action==="inspect")return detail({projectId,source,...row});
      if(cmd.action==="forget")state.rows.splice(pos,1);
      else state.rows[pos]={id:row.id,version,summary:cmd.summary,details:cmd.details};
    }
    state.revision=version;
    if(Buffer.byteLength(JSON.stringify(state))>250_000)return empty(413);
    signal.throwIfAborted();
    await bb.storage.kv.set(key,privateMemory.parse(state));
    return list();
  }

  bb.http.route("POST",PROJECT_MEMORY,async c=>{
    if(bb.http.experimental_caller(c).kind!=="owner")return empty(403);
    const request=c.req.raw;
    const bytes=await boundedBody(request,104*1024);
    if(!bytes)return empty(400);
    let cmd:MemoryRequest;
    try { cmd=memoryRequest.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))); }
    catch {return empty(400);}
    const {projectId,source}=cmd;
    const {signal}=request;
    const lock=source+":"+projectId;
    if(pending.has(lock))return empty(409);
    const writing=cmd.action!=="list" && cmd.action!=="inspect";
    if(writing)pending.add(lock);
    try {
      const project=await bb.sdk.projects.get({projectId,signal});
      if(project.id!==projectId)return empty(404);
      signal.throwIfAborted();
      return await (source==="bb"?fromBB:fromPrivate)(cmd,signal);
    } catch {return empty(503);}
    finally {if(writing)pending.delete(lock);}
  },{auth:"local"});
}
