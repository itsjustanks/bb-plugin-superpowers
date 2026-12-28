import { createHash } from "node:crypto";
import { experimental_PluginRpcCallError, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { nativeTask, publicTask, shortLabel, taskCall } from "./linked-tasks";
import type { WorkRequest } from "./project-work";

type Create = Extract<WorkRequest,{action:"create"}>;
const board = z.object({
  id:z.string().regex(/^[\w-]{1,160}$/), linkedBbProjectId:z.string().nullable(),
  prefix:z.string().optional(),
});
const inventory = z.object({projects:z.array(board)});
const provisioned = z.union([
  z.object({ok:z.literal(false),project:z.never().optional()}),
  z.object({ok:z.literal(true).optional(),project:board.extend({name:z.string(),prefix:z.string()})}),
]);
// Only explicit refusals and pre-dispatch RPC failures prove that no write
// happened. A handler crash, malformed output or transport failure cannot.
function declined(error:unknown){
  return error instanceof experimental_PluginRpcCallError &&
    ["invalid_input","invalid_json","unknown_method","plugin_not_found","plugin_not_running",
      "invalid_caller","forbidden_origin","unsupported_media_type","invalid","conflict","forbidden","not_found"].includes(error.code);
}
const created = z.discriminatedUnion("ok",[
  z.object({ok:z.literal(false),task:z.never().optional()}), z.object({ok:z.literal(true),task:nativeTask}),
]);
const digest = (parts:string[])=>createHash("sha256").update(JSON.stringify(parts)).digest("hex");

// Bind retries across panes, plugin restarts and the transition from no board
// to a linked board. Never persist titles, descriptions or native replies.
function claim(bb:BbPluginApi,parts:string[]){
  const db=bb.storage.database();
  db.exec(`CREATE TABLE IF NOT EXISTS project_task_saves (
    intent TEXT PRIMARY KEY, confirmed_at INTEGER
  ) WITHOUT ROWID`);
  const intent=digest(parts);
  // Unknown writes stay claimed. Only a positive receipt can expire.
  db.prepare("DELETE FROM project_task_saves WHERE confirmed_at <= ?").run(Date.now()-10*60_000);
  if(!db.prepare("INSERT OR IGNORE INTO project_task_saves (intent) VALUES (?)").run(intent).changes)return;
  return {
    confirm:()=>db.prepare("UPDATE project_task_saves SET confirmed_at=? WHERE intent=?").run(Date.now(),intent),
    reject:()=>db.prepare("DELETE FROM project_task_saves WHERE intent=?").run(intent),
  };
}

function prefixFor(name:string,projectId:string,projects:z.infer<typeof inventory>["projects"]){
  const stem=name.toUpperCase().replace(/[^A-Z0-9]/g,"").replace(/^[^A-Z]+/,"").slice(0,4)||"TASK";
  const used=new Set(projects.map(p=>p.prefix?.toUpperCase()));
  if(!used.has(stem))return stem;
  const alternate=stem+digest([projectId]).slice(0,6).toUpperCase();
  return used.has(alternate)?undefined:alternate;
}

export async function saveProjectTask(bb:BbPluginApi,input:Create,signal:AbortSignal){
  const {sdk}=bb;
  const {projectId,title,description,priority}=input;
  const project=await sdk.projects.get({projectId,signal});
  if(project.id!==projectId)return 404;
  async function read(){
    const {projects}=await taskCall(sdk,"listProjects",{},inventory);
    const links=projects.filter(p=>p.linkedBbProjectId===projectId);
    if(new Set(projects.map(p=>p.id)).size!==projects.length)throw Error("Ambiguous board");
    return {projects,links};
  }
  // A null target means the form saw no boards. Never infer a choice
  // between several links, or replace a disappeared explicit target.
  const automatic=input.board===null;
  const initial=await read().catch(()=>null);
  if(!initial)return 409;
  let target=input.board??initial.links[0]?.id;
  if(automatic?initial.links.length>1:!initial.links.some(p=>p.id===target))return 409;
  let provision:ReturnType<typeof claim>;
  let expectedPrefix:string|undefined;
  if(!target){
    const pending=claim(bb,["board",projectId]);
    if(!pending)return 424;
    let sent=false;
    try {
      const fresh=await sdk.projects.get({projectId,signal});
      if(fresh.id!==projectId || fresh.name!==project.name || fresh.kind!==project.kind)return 409;
      const current=await read();
      if(current.links.length>1)return 409;
      target=current.links[0]?.id;
      if(!target){
        const name=project.kind==="personal"?"Personal":shortLabel(project.name)||"Tasks";
        const prefix=prefixFor(name,projectId,current.projects);
        if(!prefix)return 406;
        signal.throwIfAborted();
        sent=true;
        const receipt=await taskCall(sdk,"createProject",{
          name,prefix,color:"blue",linkedBbProjectId:projectId,
        },provisioned);
        if(receipt.ok===false){
          pending.reject();
          return 406;
        }
        const result=receipt.project;
        if(result.linkedBbProjectId!==projectId || result.name!==name || result.prefix!==prefix ||
          current.projects.some(p=>p.id===result.id))return 424;
        target=result.id;
        provision=pending;
        expectedPrefix=prefix;
      }
    } catch(error){
      if(!sent)return 409;
      if(!declined(error))return 424;
      pending.reject();
      return 406;
    }
    finally {if(!sent)pending.reject();}
  }
  const boardId=target;
  async function linkedTarget(){
    const {links}=await read();
    if(automatic && links.length!==1)return;
    return links.find(p=>p.id===boardId);
  }
  const fresh=await sdk.projects.get({projectId,signal});
  if(fresh.id!==projectId)return 409;
  const linked=await linkedTarget().catch(()=>undefined);
  if(!linked || (expectedPrefix && linked.prefix && linked.prefix!==expectedPrefix))return 409;
  provision?.confirm();
  signal.throwIfAborted();
  const pending=claim(bb,["task",projectId,boardId,title,description,priority]);
  if(!pending)return 412;
  const result=await taskCall(sdk,"createTask",{projectId:boardId,title,description,priority,status:"todo"},created)
    .catch(error=>{
      if(!declined(error))throw error;
      return {ok:false as const};
    });
  if(!result.ok){
    pending.reject();
    return 422;
  }
  const {task}=result;
  if(task.projectId!==boardId || task.title!==title || task.status!=="todo" ||
    !/^[A-Z][A-Z0-9]{0,9}-[1-9]\d*$/.test(task.key))return 503;
  const verified=await linkedTarget();
  if(!verified || (verified.prefix && !task.key.startsWith(verified.prefix+"-")))return 503;
  pending.confirm();
  return {action:"create" as const,projectId,board:boardId,task:publicTask(task)};
}
