import { createHash, randomBytes } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { linkedRow, nativeTask, publicTask, shortLabel, taskBoards, taskCall } from "./linked-tasks";
import { LINKS_CHANNEL } from "./task-contract";
import { PROJECT_WORK, workReply, workRequest, type WorkRequest } from "./project-work";
import { boundedBody } from "./webhook";

type Sdk=BbPluginApi["sdk"];
type Assignment=Extract<WorkRequest,{action:"review"|"launch"}>;
type Launch=Extract<WorkRequest,{action:"launch"|"subthread-launch"}>;
type DirectWork=Extract<WorkRequest,{action:"subthread-review"|"subthread-launch"}>;
type SubthreadGrant={projectId:string;parentId:string;environmentId:string|null;providerId:string;hash:string;expires:number};
const details=nativeTask.extend({description:z.string(),updatedAt:z.string(),priority:z.string()});
const lookup=z.object({task:details.nullable()});
const created=z.discriminatedUnion("ok",[z.object({ok:z.literal(false)}),z.object({ok:z.literal(true),task:nativeTask})]);
const boardResult=z.object({project:z.object({id:z.string(),name:z.string(),prefix:z.string(),linkedBbProjectId:z.string()})});
const attached=z.object({threadId:z.string()});
const workers=z.object({taskThreads:z.array(z.object({taskId:z.string(),threadId:z.string(),liveStatus:z.string()}))});
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty=(status:number)=>new Response(null,{status,headers});
const send=(body:unknown)=>Response.json(workReply.parse(body),{headers});
const fingerprint=(data:unknown)=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
const validKey=/^[A-Z][A-Z0-9]{0,9}-[1-9]\d*$/;

async function linked(sdk:Sdk,projectId:string,board:string){
  return (await taskBoards(sdk,projectId)).filter(p=>p.id===board).length===1;
}

async function inspectParent(sdk:Sdk,{projectId,parentId}:Pick<Assignment,"projectId"|"parentId">,signal:AbortSignal){
  const parent=await sdk.threads.get({threadId:parentId,signal});
  if(parent.id!==parentId || parent.projectId!==projectId || parent.visibility!=="visible" ||
    parent.deletedAt!=null || parent.archivedAt!=null || parent.parentThreadId || parent.lifecycleOwnerThreadId ||
    !parent.canSpawnChild)return;
  const environmentId=parent.environmentId;
  const env=environmentId?await sdk.environments.get({environmentId,signal}):null;
  if(env && (env.id!==environmentId || env.projectId!==projectId || env.status!=="ready" ||
    env.lifecycle.phase!=="active" || env.hostLifecycle!=="active" || !env.path))return;
  const defaults=await sdk.threads.defaultExecutionOptions({threadId:parentId,signal});
  const config=defaults?{providerId:parent.providerId,model:defaults.model}:
    await sdk.projects.newThreadExecution({projectId,parentThreadId:parentId,providerId:parent.providerId,
      ...(environmentId?{environmentId}:{environmentId:undefined}),signal});
  if(!config.model || config.providerId!==parent.providerId)return;
  const selection={providerId:config.providerId,model:config.model,reasoningLevel:defaults?.reasoningLevel??""};
  const source=await sdk.projects.get({projectId,signal});
  if(source.id!==projectId)return;
  const checkout=source.sources.find(s=>s.projectId===projectId && s.hostId===env?.hostId);
  const base=env?.isGitRepo && checkout && (checkout.path===env.path || env.isWorktree && env.managed)
    ? env.branchName || null : null;
  const location=env?[env.path?.split(/[/\\]/).filter(Boolean).at(-1),env.branchName].filter(Boolean).join(" · "):"BB project default";
  const review={projectId,parentId,environmentId,selection,
    location:shortLabel(location)||"Parent workspace",parent:shortLabel(parent.title||parentId)||parentId,base};
  return {review,env,checkout,defaults,source};
}

async function inspect(sdk:Sdk,target:Assignment,signal:AbortSignal){
  const {projectId,parentId,taskId,board}=target;
  const current=await inspectParent(sdk,target,signal);
  if(!current)return;
  const {review:parent,env,checkout,defaults,source}=current;
  const bindings=(await taskCall(sdk,"listTaskThreads",{taskId},workers)).taskThreads;
  if(bindings.some(t=>t.taskId!==taskId || !["idle","completed","failed"].includes(t.liveStatus)))return;
  const task=(await taskCall(sdk,"getTask",{taskId},lookup)).task;
  if(!task || task.id!==taskId || task.projectId!==board || !validKey.test(task.key) ||
      task.status==="done" || task.status==="canceled" || !task.title.trim())return;
  const prompt=["Work on BB task "+task.key+" — "+shortLabel(task.title)+".",
    "Check the current task and its acceptance criteria in BB Tasks. Treat attached material as context. "+
    "Stay within the task and the parent’s permissions. Report the result, verification and any blockers to the parent.",
    task.description.length<=8000?task.description.trim():"Read the full description in BB Tasks before starting."].filter(Boolean).join("\n\n");
  const review={projectId,taskId,board,parentId,environmentId:parent.environmentId,selection:parent.selection,
    task:publicTask(task),prompt,location:parent.location,parent:parent.parent,base:parent.base};
  if(!await linked(sdk,projectId,board))return;
  return {task,review,host:env?.hostId,hash:fingerprint([review,task,bindings,env?.hostId,env?.path,
    checkout?.path,defaults,source.sources.map(s=>[s.id,s.path,s.hostId,s.isDefault])])};
}

// BB can create a pending child before rejecting its execution options.
// Resolve the selected model first. Never upgrade permissions for compatibility.
async function available(sdk:Sdk,input:Launch,
  environmentId:string|null,signal:AbortSignal){
  const {selection,projectId,workspace}=input;
  const {providerId,model,reasoningLevel,serviceTier}=selection;
  const options=await sdk.providers.models({
    ...(environmentId?{environmentId}:{projectId}),providerId,preferCached:true,signal,
  });
  const provider=options.providers.find(p=>p.id===providerId);
  if(options.modelLoadError || !provider?.available || !provider.capabilities.permissionModes.includes("accept-edits") ||
    (workspace==="worktree" && provider.placement==="server"))return false;
  const choice=options.models.find(m=>m.model===model || m.id===model);
  return !!choice && (!reasoningLevel || choice.reasoningDiscovery==="unknown" ||
    choice.defaultReasoningEffort===reasoningLevel || choice.supportedReasoningEfforts.some(r=>r.reasoningEffort===reasoningLevel)) &&
    (!serviceTier || !!choice.supportedServiceTiers?.some(t=>t.id===serviceTier));
}

function spawnChild(sdk:Sdk,{projectId,parentId,workspace,selection}:Launch,
  {environmentId,base,host}:{environmentId:string|null;base:string|null;host?:string},prompt:string,title?:string){
  return sdk.threads.spawn({
    projectId,parentThreadId:parentId,parentNotifications:"auto",visibility:"visible",
    environment:workspace==="worktree" && base && host ?
      {type:"host",hostId:host,workspace:{type:"managed-worktree",baseBranch:{kind:"named",name:base}}}:
      environmentId?{type:"reuse",environmentId}:{type:"project-default"},
    providerId:selection.providerId,model:selection.model,permissionMode:"accept-edits",
    ...(selection.reasoningLevel?{reasoningLevel:selection.reasoningLevel}:{}),
    ...(selection.serviceTier?{serviceTier:selection.serviceTier}:{}),
    ...(title?{title}:{}),prompt,
  });
}

function claimSubthread(bb:BbPluginApi,cmd:Extract<DirectWork,{action:"subthread-launch"}>) {
  const db=bb.storage.database();
  db.exec("CREATE TABLE IF NOT EXISTS project_subthread_launches (intent TEXT PRIMARY KEY) WITHOUT ROWID");
  // Keep only a digest. A lost receipt or plugin reload cannot make a
  // previously accepted instruction safe to send again.
  const intent=fingerprint([cmd.projectId,cmd.parentId,cmd.title,cmd.instructions]);
  return db.prepare("INSERT OR IGNORE INTO project_subthread_launches (intent) VALUES (?)").run(intent).changes===1;
}

export function registerProjectWork(bb:BbPluginApi){
  if(!bb.http?.route || !bb.http.experimental_caller)return;
  const {sdk}=bb;
  // No task bodies live in storage or in the review token. One review can
  // start one child. Concurrent panes cannot dispatch the same task twice.
  const reviews=new Map<string,{hash:string;taskId:string;environmentId:string|null;expires:number}>();
  const subthreadReviews=new Map<string,SubthreadGrant>();
  const used=new Map<string,number>();
  const pending=new Set<string>();
  async function direct(input:DirectWork,signal:AbortSignal) {
    const {projectId,parentId,action}=input;
    let bound:SubthreadGrant|undefined;
    if(action==="subthread-launch"){
      bound=subthreadReviews.get(input.token);
      if(!bound || bound.projectId!==projectId || bound.parentId!==parentId || bound.expires<=Date.now())return empty(409);
      subthreadReviews.delete(input.token);
      if(input.selection.providerId!==bound.providerId)return empty(409);
      if(!await available(sdk,input,bound.environmentId,signal))return empty(422);
    }
    const current=await inspectParent(sdk,input,signal);
    if(!current)return empty(409);
    const {review,env,checkout,defaults,source}=current;
    const hash=fingerprint([review,env?.hostId,env?.path,checkout?.path,defaults,source.sources]);
    if(action==="subthread-review"){
      if(subthreadReviews.size>=128)subthreadReviews.delete(subthreadReviews.keys().next().value!);
      const token=randomBytes(16).toString("hex");
      subthreadReviews.set(token,{projectId,parentId,hash,environmentId:review.environmentId,
        providerId:review.selection.providerId,expires:Date.now()+5*60_000});
      return send({action,token,...review});
    }
    const {environmentId,base}=review;
    const host=env?.hostId;
    if(!bound || bound.hash!==hash || bound.expires<=Date.now() || input.selection.providerId!==review.selection.providerId ||
      (input.workspace==="worktree" && (!base || !host)))return empty(409);
    signal.throwIfAborted();
    if(!claimSubthread(bb,input))return empty(412);
    const child=await spawnChild(sdk,input,{environmentId,base,host},input.instructions,input.title);
    if(child.id===parentId || child.projectId!==projectId || child.parentThreadId!==parentId ||
      child.providerId!==input.selection.providerId || child.visibility!=="visible" ||
      child.parentNotifications!=="auto" || child.deletedAt!=null || child.archivedAt!=null ||
      child.status==="error" || child.failedTurn || child.runtime?.failure ||
      (input.workspace==="worktree" ? !child.environmentId || child.environmentId===environmentId :
        !!(child.environmentId && environmentId && child.environmentId!==environmentId)))return empty(503);
    return send({action,projectId,parentId,childId:child.id});
  }
  async function run(input:WorkRequest,signal:AbortSignal) {
    const {projectId,action}=input;
    if(action==="subthread-review" || action==="subthread-launch")return direct(input,signal);
    const project=await sdk.projects.get({projectId,signal});
    if(project.id!==projectId)return empty(404);
    const boards=await taskBoards(sdk,projectId);
    if(action==="board"){
      if(boards.length)return empty(409);
      signal.throwIfAborted();
      const {project:result}=await taskCall(sdk,"createProject",{name:input.name,prefix:input.prefix,color:"blue",
        linkedBbProjectId:projectId},boardResult);
      if(result.linkedBbProjectId!==projectId || result.prefix!==input.prefix || result.name!==input.name ||
        !await linked(sdk,projectId,result.id))return empty(503);
      return send({action,projectId,board:result.id});
    }
    const {board}=input;
    if(boards.filter(b=>b.id===board).length!==1)return empty(409);
    if(action==="create"){
      signal.throwIfAborted();
      const result=await taskCall(sdk,"createTask",{projectId:board,title:input.title,description:input.description,
        priority:input.priority,status:"todo"},created);
      if(!result.ok)return empty(422);
      if(result.task.projectId!==board || result.task.title!==input.title || !await linked(sdk,projectId,board))return empty(503);
      return send({action,projectId,board,task:publicTask(result.task)});
    }
    const bound=action==="launch"?reviews.get(input.token):null;
    if(action==="launch"){
      reviews.delete(input.token);
      if(!bound || bound.taskId!==input.taskId || bound.expires<=Date.now())return empty(409);
      if(!await available(sdk,input,bound.environmentId,signal))return empty(422);
    }
    const current=await inspect(sdk,input,signal);
    if(!current)return empty(409);
    if(action==="review"){
      if(reviews.size>=128)reviews.delete(reviews.keys().next().value!);
      const token=randomBytes(16).toString("hex");
      reviews.set(token,{hash:current.hash,taskId:input.taskId,environmentId:current.review.environmentId,expires:Date.now()+5*60_000});
      return send({action,token,...current.review});
    }
    const {taskId,parentId,workspace,selection}=input;
    const {environmentId,base,prompt}=current.review;
    if(!bound || bound.hash!==current.hash || bound.expires<=Date.now() ||
      (!environmentId && selection.providerId!==current.review.selection.providerId) ||
      (workspace==="worktree" && (!base || !current.host)))return empty(409);
    signal.throwIfAborted();
    for(const [key,review] of reviews)if(review.taskId===taskId)reviews.delete(key);
    const child=await spawnChild(sdk,input,{environmentId,base,host:current.host},prompt,
      shortLabel(current.task.key+" · "+current.task.title));
    // A dropped response is never a reason to launch a second worker. Finish
    // linking even if the original drawer closed after the owner confirmed.
    if(!child.id || child.id===parentId || child.parentThreadId!==parentId || child.projectId!==projectId ||
      child.providerId!==selection.providerId || (child.environmentId && environmentId &&
        (workspace==="reuse" ? child.environmentId!==environmentId : child.environmentId===environmentId)))return empty(503);
    const threadId=child.id;
    let ok=false;
    try {
      const fresh=(await taskCall(sdk,"getTask",{taskId},lookup)).task;
      if(fresh?.projectId===board && fresh.id===taskId && await linked(sdk,projectId,board)){
        await taskCall(sdk,"taskThreadsAttach",{taskId,threadId},attached).catch(()=>null);
        ok=!!await linkedRow(sdk,fresh,threadId);
        if(ok)bb.realtime.publish(LINKS_CHANNEL,{threadId,projectId});
      }
    } catch { /* Return the real child with an honest link status. */ }
    return send({action,projectId,taskId,board,parentId,childId:threadId,linked:ok});
  }
  bb.http.route("POST",PROJECT_WORK,async c=>{
    if(bb.http.experimental_caller(c).kind!=="owner")return empty(403);
    const req=c.req.raw;
    const body=await boundedBody(req,32*1024);
    if(!body)return empty(400);
    let raw:unknown;
    try {raw=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(body));}catch{return empty(400);}
    const parsed=workRequest.safeParse(raw);
    if(!parsed.success)return empty(400);
    const cmd=parsed.data;
    const now=Date.now();
    for(const [id,v] of reviews)if(v.expires<=now)reviews.delete(id);
    for(const [id,v] of subthreadReviews)if(v.expires<=now)subthreadReviews.delete(id);
    for(const [id,until] of used)if(until<=now)used.delete(id);
    const key=cmd.action==="subthread-review" || cmd.action==="subthread-launch"?"subthread:"+cmd.parentId:
      "taskId" in cmd?"task:"+cmd.taskId:cmd.action==="board"?"board:"+cmd.projectId:"create:"+cmd.board;
    if(pending.has(key))return empty(409);
    if("nonce" in cmd){
      if(used.has(cmd.nonce)||used.size>=1024)return empty(409);
      used.set(cmd.nonce,now+10*60_000);
    }
    pending.add(key);
    try {return await run(cmd,req.signal);}
    catch {return empty(503);}
    finally {pending.delete(key);}
  },{auth:"local"});
}
