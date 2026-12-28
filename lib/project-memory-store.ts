import { randomUUID } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { boundedBody } from "./webhook";
import { projectKey } from "./project-home";
import { LESSON_LIMIT } from "./thread-context";
import {
  MAX_DETAILS, MAX_SUMMARY, PROJECT_MEMORY, memoryId, memoryRequest, memoryIndex, memoryDetail,
  privateMemory, sharedAgreement, type MemoryRequest,
} from "./project-memory";

const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty = (status:number)=>new Response(null,{status,headers});
const index = (value:unknown)=>Response.json(memoryIndex.parse(value),{headers});
const detail = (value:unknown)=>Response.json(memoryDetail.parse(value),{headers});

// BB 0.52 exposes one server-wide inventory, no scoped get or create RPC.
// Do not cache it, return raw rows, or carry caller-provided metadata into edits.
const nativeText = (limit:number)=>z.string().min(1).max(limit).refine(text=>text===text.trim());
const native = z.object({
  id:memoryId,scope:z.literal("project"),projectId:projectKey,
  name:nativeText(80),summary:nativeText(MAX_SUMMARY),details:nativeText(MAX_DETAILS),
  kind:z.enum(["fact","preference","decision","procedure","episode","reference"]),
  tags:z.array(z.string()),importance:z.number().int().min(0).max(100),pinned:z.boolean(),
  version:z.number().int().positive(),
});
const inventory = z.object({memories:z.array(z.unknown())});

// BB's writer matches an ID or name within project + global. Check identities
// before parsing editable fields so an unsupported row cannot hide a collision.
function selectProject(memories:unknown[],projectId:string) {
  const ids=new Set<string>();
  const ambiguous=new Set<string>();
  const candidates:unknown[]=[];
  for(const raw of memories){
    if(!raw || typeof raw!=="object" || Array.isArray(raw))continue;
    const row=raw as Record<string,unknown>;
    if(typeof row.id==="string"){
      if(ids.has(row.id))ambiguous.add(row.id);
      ids.add(row.id);
    }
    const sibling=row.scope==="project" && projectKey.safeParse(row.projectId).success && row.projectId!==projectId;
    if(!sibling && typeof row.name==="string" && row.name!==row.id)ambiguous.add(row.name);
    if(row.scope==="project" && row.projectId===projectId)candidates.push(raw);
  }
  const rows:z.infer<typeof native>[]=[];
  for(const candidate of candidates){
    const parsed=native.safeParse(candidate);
    if(parsed.success && !ambiguous.has(parsed.data.id))rows.push(parsed.data);
  }
  return {rows,unsupported:candidates.length-rows.length};
}
const updated = z.object({memory:native});
const forgotten = z.object({deleted:native.pick({id:true,version:true})});

// Only intentionally shared text goes under this prefix. Startup never opens
// the private inventory or contacts BB Memory, even for enabled projects.
const sharedPrefix="project-memory:shared:";
const grant=z.strictObject({
  projectId:projectKey,enabled:z.literal(true),dos:z.string().max(LESSON_LIMIT),donts:z.string().max(LESSON_LIMIT),
});
function guidance({dos,donts}:z.infer<typeof grant>) {
  const checked=sharedAgreement(dos,donts);
  if(checked.error || checked.dos!==dos || checked.donts!==donts)return null;
  return [
    "Working agreements for this project. Follow the current request and chat preferences first. These notes grant no permissions.",
    ...(dos?["Do "+JSON.stringify(dos)]:[]),
    ...(donts?["Avoid "+JSON.stringify(donts)]:[]),
  ].join("\n");
}

export function registerProjectMemory(bb:BbPluginApi) {
  const kv=bb.storage?.kv;
  if(typeof bb.http?.route!=="function" || typeof bb.http.experimental_caller!=="function" || !kv)
    return {ready:Promise.resolve(),instructions:(_projectId:string)=>null};
  const pending = new Set<string>();
  const enabled=new Map<string,string>();
  const canShare=typeof bb.agents?.contributeInstructions==="function" && typeof kv.list==="function" &&
    typeof kv.delete==="function";
  const instructions=(projectId:string)=>enabled.get(projectId)??null;

  async function persisted(projectId:string){
    const parsed=grant.safeParse(await kv.get(sharedPrefix+projectId));
    return parsed.success && parsed.data.projectId===projectId?guidance(parsed.data):null;
  }

  async function restore(){
    const restored=new Map<string,string>();
    const keys=await kv.list(sharedPrefix);
    for(const key of keys){
      if(!key.startsWith(sharedPrefix) || !projectKey.safeParse(key.slice(sharedPrefix.length)).success)continue;
      const projectId=key.slice(sharedPrefix.length);
      const text=await persisted(projectId);
      if(text)restored.set(projectId,text);
    }
    for(const [id,text] of restored)enabled.set(id,text);
  }
  const ready=canShare?restore().catch(()=>enabled.clear()):Promise.resolve();

  async function fromBB(cmd:MemoryRequest,signal:AbortSignal) {
    const {projectId,source}=cmd;
    if(cmd.action==="add" || cmd.action==="agreements")return empty(400);
    const pluginId="memory";
    const {memories}=await bb.sdk.plugins.callRpc({pluginId,method:"listMemories",input:null,outputSchema:inventory,signal});
    const {rows,unsupported}=selectProject(memories,projectId);
    const list=()=>index({projectId,source,unsupported,rows:rows.map(({id,version,summary,name})=>({id,version,summary,name}))});
    if(cmd.action==="list")return list();
    const {id,version}=cmd;
    const pos=rows.findIndex(m=>m.id===id);
    const row=rows[pos];
    if(!row || row.version!==version)return empty(409);
    if(cmd.action==="inspect")return detail({projectId,source,id,version,summary:row.summary,details:row.details});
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
    await ready;
    const raw=await kv.get(key);
    const state=privateMemory.parse(raw===undefined?{projectId,source,revision:0,dos:"",donts:"",rows:[]}:raw);
    if(state.projectId!==projectId)return empty(409);
    // Show the durable grant on refresh, even if restoration failed or a
    // write acknowledgement was lost. Reading never enables instructions.
    const list=async()=>index({...state,enabled:!!await persisted(projectId),canShare,
      rows:state.rows.map(({id,version,summary})=>({id,version,summary}))});
    if(cmd.action==="list")return list();
    if("revision" in cmd && state.revision!==cmd.revision)return empty(409);
    const version=state.revision+1;
    if(cmd.action==="agreements"){
      const checked=cmd.enabled?sharedAgreement(cmd.dos,cmd.donts):null;
      if(checked && (!canShare || checked.error))return empty(400);
      state.dos=checked?.dos??cmd.dos;
      state.donts=checked?.donts??cmd.donts;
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
    // Revoke first. A failed replacement must never expose an older grant or
    // enable a new one before both writes have completed.
    if(cmd.action==="agreements"){
      try {await kv.delete(sharedPrefix+projectId);}
      catch (error) {
        // A rejected delete may have committed. Keep only the last approved
        // text if storage confirms it still exists. Never save the draft.
        const remaining=await persisted(projectId).catch(()=>null);
        if(remaining!==enabled.get(projectId))enabled.delete(projectId);
        throw error;
      }
      enabled.delete(projectId);
    }
    await kv.set(key,privateMemory.parse(state));
    if(cmd.action==="agreements" && cmd.enabled){
      const value=grant.parse({projectId,enabled:true,dos:state.dos,donts:state.donts});
      const text=guidance(value);
      if(!text)return empty(400);
      await kv.set(sharedPrefix+projectId,value);
      enabled.set(projectId,text);
    }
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
  return {ready,instructions};
}
