import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { createHash, randomBytes } from "node:crypto";
import {
  FILE_BYTES, FILE_COUNT, LIBRARY_BYTES, PROJECT_KNOWLEDGE, knowledgeDetail,
  knowledgeIndex, knowledgeRequest, usedBytes, type KnowledgeRequest,
} from "./project-knowledge";
import { boundedBody } from "./webhook";

const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty=(status:number)=>new Response(null,{status,headers});
const hash=(text:string)=>createHash("sha256").update(text,"utf8").digest("hex");

function openLibrary(bb:BbPluginApi) {
  const db=bb.storage.database();
  db.exec(`CREATE TABLE IF NOT EXISTS project_knowledge (
    project TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL,
    digest TEXT NOT NULL, bytes INTEGER NOT NULL, content TEXT NOT NULL,
    PRIMARY KEY (project,id), UNIQUE (project,name_key), UNIQUE (project,digest)
  )`);
  const list=db.prepare("SELECT id,name,digest,bytes FROM project_knowledge WHERE project=? ORDER BY rowid DESC");
  const read=db.prepare("SELECT id,name,digest,bytes,content AS text FROM project_knowledge WHERE project=? AND id=? AND digest=?");
  const add=db.prepare("INSERT INTO project_knowledge (project,id,name,name_key,digest,bytes,content) VALUES (?,?,?,?,?,?,?)");
  const remove=db.prepare("DELETE FROM project_knowledge WHERE project=? AND id=? AND digest=?");
  const index=(projectId:string)=>knowledgeIndex.parse({projectId,files:list.all(projectId)});
  // Check quotas and collisions under the same SQLite write lock. Neither
  // a repeated request nor a concurrent pane can replace a reference.
  const change=db.transaction((cmd:Extract<KnowledgeRequest,{action:"upload"|"remove"}>)=>{
    const {projectId}=cmd;
    if(cmd.action==="remove"){
      if(remove.run(projectId,cmd.id,cmd.digest).changes!==1)return empty(404);
    }else{
      const {name,text}=cmd;
      const {files}=index(projectId);
      const key=name.toLowerCase(),digest=hash(text),bytes=Buffer.byteLength(text);
      if(files.some(f=>f.digest===digest || f.name.toLowerCase()===key))return empty(409);
      if(files.length>=FILE_COUNT || usedBytes(files)+bytes>LIBRARY_BYTES)return empty(413);
      add.run(projectId,randomBytes(16).toString("hex"),name,key,digest,bytes,text);
    }
    return Response.json(index(projectId),{headers});
  });
  return (cmd:KnowledgeRequest)=>{
    const {projectId}=cmd;
    if(cmd.action==="list")return Response.json(index(projectId),{headers});
    if(cmd.action==="read"){
      const file=read.get(projectId,cmd.id,cmd.digest);
      if(!file)return empty(404);
      const result=knowledgeDetail.parse({projectId,...file});
      return hash(result.text)===cmd.digest?Response.json(result,{headers}):empty(503);
    }
    return change.immediate(cmd);
  };
}

export function registerProjectKnowledge(bb:BbPluginApi) {
  if(!bb.http?.route || !bb.http.experimental_caller)return;
  let library:ReturnType<typeof openLibrary>|undefined;
  bb.http.route("POST",PROJECT_KNOWLEDGE,async c=>{
    if(bb.http.experimental_caller(c).kind!=="owner")return empty(403);
    const raw=c.req.raw;
    // JSON.stringify may escape every byte of a file of tabs, quotes or CRLF.
    const bytes=await boundedBody(raw,2*FILE_BYTES+2048);
    if(!bytes)return empty(400);
    let data:unknown;
    try { data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
    catch { return empty(400); }
    const input=knowledgeRequest.safeParse(data);
    if(!input.success)return empty(400);
    try {
      const {projectId}=input.data;
      const project=await bb.sdk.projects.get({projectId,signal:raw.signal});
      if(project.id!==projectId)return empty(404);
      raw.signal.throwIfAborted();
      library??=openLibrary(bb);
      return library(input.data);
    } catch { return empty(503); }
  },{auth:"local"});
}
