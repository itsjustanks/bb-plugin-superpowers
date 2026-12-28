import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { randomBytes } from "node:crypto";
import { visibleThreads } from "./assistant-context";
import { boundedBody } from "./webhook";
import {
  PROJECT_INFO, statusLog, contextDetails, infoRequest, noteBook, purposeRecord, type InfoRequest,
} from "./project-info";
import { purposeKey, readPurpose } from "./project-purpose";
import { recentDelegations } from "./project-agents";

const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty=(status:number)=>new Response(null,{status,headers});
const send=(data:unknown)=>Response.json(data,{headers});
export function registerProjectInfo(bb:BbPluginApi) {
  if (!bb.http?.route || !bb.http.experimental_caller) return;
  const {sdk,storage:{kv}}=bb;
  const writing=new Set<string>();
  async function serve(input:InfoRequest,signal:AbortSignal) {
    const {projectId}=input;
    const project=await sdk.projects.get({projectId,signal});
    if (project.id!==projectId) return empty(404);
    const thread="threadId" in input?input.threadId:null;
    async function visible() {
      if (!thread) return true;
      const row=(await visibleThreads(sdk,[thread],"chat")).get(thread);
      return row?.projectId===projectId && (input.action!=="agents" || (!row.parentThreadId && !row.lifecycleOwnerThreadId));
    }
    if (!await visible()) return empty(404);
    const key="contexts:"+projectId;
    async function book() {
      return noteBook.parse((await kv.get<unknown>(key))??{revision:0,notes:[]});
    }
    if (input.action==="agents") {
      const page=await recentDelegations(sdk,projectId,input.threadId,signal);
      return await visible()?send(page):empty(404);
    }
    if (input.action==="read") {
      const [notes,summary,chat]=await Promise.all([book(),readPurpose(bb,projectId,null),thread?readPurpose(bb,projectId,thread):null]);
      if (!await visible()) return empty(404);
      return send(contextDetails.parse({projectId,threadId:thread,book:notes,project:summary,chat}));
    }
    // Status is an owner note for this project. It never becomes part of
    // a thread purpose, a bot's directory or the model's instructions.
    if (input.action==="status" || input.action==="update" || input.action==="remove-update") {
      const record="status:"+projectId;
      const read=async()=>statusLog.parse(await kv.get(record)??{projectId,revision:0,entries:[]});
      if(input.action==="status") {
        const page=await read();
        return page.projectId===projectId ? send(page) : empty(404);
      }
      if(writing.has(record))return empty(409);
      writing.add(record);
      try {
        const previous=await read();
        if(previous.projectId!==projectId || previous.revision!==input.revision)return empty(409);
        const entries=input.action==="update" ? [
          {id:randomBytes(16).toString("hex"),stage:input.stage,message:input.message,at:Date.now()},
          ...previous.entries.slice(0,7),
        ] : previous.entries.filter(e=>e.id!==input.id);
        if(input.action==="remove-update" && entries.length!==previous.entries.length-1)return empty(409);
        const next=statusLog.parse({projectId,revision:previous.revision+1,entries});
        if((await sdk.projects.get({projectId,signal})).id!==projectId)return empty(404);
        signal.throwIfAborted();
        await kv.set(record,next);
        return send(next);
      } finally {writing.delete(record);}
    }
    const record=input.action==="purpose"?purposeKey(projectId,thread):key;
    if(writing.has(record))return empty(409);
    writing.add(record);
    try {
      if (input.action==="purpose") {
        const previous=await readPurpose(bb,projectId,thread);
        if(previous.revision!==input.revision || !await visible()) return empty(409);
        const next=purposeRecord.parse({revision:previous.revision+1,purpose:input.purpose});
        signal.throwIfAborted();
        await kv.set(record,next);
        return send(next);
      }
      const previous=await book();
      if(previous.revision!==input.revision)return empty(409);
      const notes=previous.notes.filter(n=>n.id!==input.id);
      if(input.id && notes.length!==previous.notes.length-1)return empty(409);
      if(input.action==="save") {
        if(notes.some(n=>n.title.toLowerCase()===input.title.toLowerCase()))return empty(409);
        notes.unshift({id:input.id??randomBytes(16).toString("hex"),title:input.title,body:input.body});
      }
      const next=noteBook.safeParse({revision:previous.revision+1,notes});
      if(!next.success)return empty(409);
      signal.throwIfAborted();
      await kv.set(record,next.data);
      return send(next.data);
    } finally { writing.delete(record); }
  }
  bb.http.route("POST",PROJECT_INFO,async c=>{
    if (bb.http.experimental_caller(c).kind!=="owner") return empty(403);
    const raw=c.req.raw;
    const bytes=await boundedBody(raw,24*1024);
    if(!bytes)return empty(400);
    let args:unknown;
    try { args=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
    catch { return empty(400); }
    const input=infoRequest.safeParse(args);
    if(!input.success)return empty(400);
    try{return await serve(input.data,raw.signal);}
    catch{return empty(503);}
  },{auth:"local"});
}
