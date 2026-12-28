import { createHash, randomBytes } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { linkedRow, nativeTask, publicTask, shortLabel, taskBoards, taskCall } from "./linked-tasks";
import { LINKS_CHANNEL } from "./task-contract";
import { PROJECT_WORK, workReply, workRequest, workThreadId, type WorkRequest } from "./project-work";
import { boundedBody } from "./webhook";

type Sdk=BbPluginApi["sdk"];
type Assignment=Extract<WorkRequest,{action:"review"|"launch"|"release"}>;
type Launch=Extract<WorkRequest,{action:"launch"|"subthread-launch"}>;
type DirectWork=Extract<WorkRequest,{action:"subthread-review"|"subthread-launch"}>;
type SubthreadGrant={projectId:string;parentId:string;environmentId:string|null;providerId:string;hash:string;expires:number};
type TaskClaim={childId:string|null};
type TaskAttempt={id:string;board:string;parentId:string;workerHash:string|null;state:"pending"|"unconfirmed"|"released"};
const repeatWindow=10*60_000;
const details=nativeTask.extend({description:z.string(),updatedAt:z.string(),priority:z.string()});
const lookup=z.object({task:details.nullable()});
const created=z.discriminatedUnion("ok",[z.object({ok:z.literal(false)}),z.object({ok:z.literal(true),task:nativeTask})]);
const boardResult=z.object({project:z.object({id:z.string(),name:z.string(),prefix:z.string(),linkedBbProjectId:z.string()})});
const attached=z.object({threadId:z.string()});
const workers=z.object({taskThreads:z.array(z.object({taskId:z.string(),threadId:z.string()}))});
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

async function inspect(sdk:Sdk,target:Assignment,task:z.infer<typeof details>,signal:AbortSignal){
  const {projectId,parentId,taskId,board}=target;
  const current=await inspectParent(sdk,target,signal);
  if(!current)return;
  const {review:parent,env,checkout,defaults,source}=current;
  if(task.status==="done" || task.status==="canceled")return;
  const prompt=["Work on BB task "+task.key+" — "+shortLabel(task.title)+".",
    "Check the current task and its acceptance criteria in BB Tasks. Treat attached material as context. "+
    "Stay within the task and the parent’s permissions. Report the result, verification and any blockers to the parent.",
    task.description.length<=8000?task.description.trim():"Read the full description in BB Tasks before starting."].filter(Boolean).join("\n\n");
  const review={projectId,taskId,board,parentId,environmentId:parent.environmentId,selection:parent.selection,
    task:publicTask(task),prompt,location:parent.location,parent:parent.parent,base:parent.base};
  if(!await linked(sdk,projectId,board))return;
  return {task,review,host:env?.hostId,hash:fingerprint([review,task,env?.hostId,env?.path,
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
    (!serviceTier || serviceTier==="default" || !!choice.supportedServiceTiers?.some(t=>t.id===serviceTier));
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
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_subthread_launches (intent TEXT PRIMARY KEY) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS project_subthread_receipts (
      intent TEXT PRIMARY KEY, child_id TEXT NOT NULL, confirmed_at INTEGER NOT NULL
    ) WITHOUT ROWID;
  `);
  const intent=fingerprint([cmd.projectId,cmd.parentId,cmd.title,cmd.instructions]);
  const claimed=db.transaction(()=>{
    // Legacy and uncertain claims have no positive receipt and never expire.
    const cutoff=Date.now()-repeatWindow;
    db.prepare(`DELETE FROM project_subthread_launches WHERE intent IN (
      SELECT intent FROM project_subthread_receipts WHERE confirmed_at <= ?
    )`).run(cutoff);
    db.prepare("DELETE FROM project_subthread_receipts WHERE confirmed_at <= ?").run(cutoff);
    return db.prepare("INSERT OR IGNORE INTO project_subthread_launches (intent) VALUES (?)").run(intent).changes===1;
  }).immediate();
  if(claimed)return (childId:string)=>{
    db.prepare("INSERT INTO project_subthread_receipts (intent, child_id, confirmed_at) VALUES (?, ?, ?)")
      .run(intent,childId,Date.now());
  };
}

function taskClaims(bb:BbPluginApi,{projectId,taskId}:Assignment){
  const db=bb.storage.database();
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_task_launches (
      project_id TEXT NOT NULL, task_id TEXT NOT NULL, child_id TEXT,
      PRIMARY KEY (project_id, task_id)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS project_task_attempts (
      project_id TEXT NOT NULL, task_id TEXT NOT NULL, id TEXT NOT NULL,
      board TEXT NOT NULL, parent_id TEXT NOT NULL, worker_hash TEXT, state TEXT NOT NULL,
      PRIMARY KEY (project_id, task_id)
    ) WITHOUT ROWID;
  `);
  const attempt=()=>db.prepare(`SELECT id, board, parent_id as parentId, worker_hash as workerHash, state
    FROM project_task_attempts WHERE project_id=? AND task_id=?`).get(projectId,taskId) as TaskAttempt|undefined;
  const removeAttempt=()=>db.prepare("DELETE FROM project_task_attempts WHERE project_id=? AND task_id=?").run(projectId,taskId);
  const removeUnknown=()=>db.prepare("DELETE FROM project_task_launches WHERE project_id=? AND task_id=? AND child_id IS NULL")
    .run(projectId,taskId).changes===1;
  const setState=(id:string,from:TaskAttempt["state"],to:TaskAttempt["state"])=>db.prepare(
    "UPDATE project_task_attempts SET state=? WHERE project_id=? AND task_id=? AND id=? AND state=?",
  ).run(to,projectId,taskId,id,from).changes===1;
  return {
    attempt,
    get:()=>db.prepare("SELECT child_id as childId FROM project_task_launches WHERE project_id=? AND task_id=?")
      .get(projectId,taskId) as TaskClaim|undefined,
    claim:(next:TaskAttempt,previous?:TaskAttempt)=>db.transaction(()=>{
      if(attempt()?.id!==previous?.id ||
        !db.prepare("INSERT OR IGNORE INTO project_task_launches (project_id,task_id) VALUES (?,?)")
          .run(projectId,taskId).changes)return false;
      db.prepare(`INSERT OR REPLACE INTO project_task_attempts
        (project_id,task_id,id,board,parent_id,worker_hash,state) VALUES (?,?,?,?,?,?,?)`)
        .run(projectId,taskId,next.id,next.board,next.parentId,next.workerHash,next.state);
      return true;
    }).immediate(),
    mark:(childId:string)=>db.prepare("UPDATE project_task_launches SET child_id=? WHERE project_id=? AND task_id=?")
      .run(childId,projectId,taskId),
    verified:(childId:string)=>db.transaction(()=>{
      if(db.prepare("DELETE FROM project_task_launches WHERE project_id=? AND task_id=? AND child_id=?")
        .run(projectId,taskId,childId).changes)removeAttempt();
    }).immediate(),
    unconfirmed:(id:string)=>setState(id,"pending","unconfirmed"),
    release:(id:string)=>db.transaction(()=>{
      const row=attempt();
      return row?.id===id && row.state==="unconfirmed" && removeUnknown() && setState(id,"unconfirmed","released");
    }).immediate(),
    releaseUnstarted:(id:string,retry:boolean)=>db.transaction(()=>{
      if(attempt()?.id!==id || !removeUnknown())return;
      if(retry)setState(id,"pending","released");
      else removeAttempt();
    }).immediate(),
  };
}

async function workerSnapshot(sdk:Sdk,{projectId,parentId}:Assignment,signal:AbortSignal) {
  const limit=150;
  const query={projectId,limit,includeHidden:true,signal};
  const live=await sdk.threads.list({...query,archived:false});
  const archived=await sdk.threads.list({...query,archived:true});
  const all=[...live,...archived];
  if(live.length>=limit || archived.length>=limit || new Set(all.map(row=>row.id)).size!==all.length ||
    all.some(row=>row.projectId!==projectId || !workThreadId.safeParse(row.id).success))return;
  const relevant=all.filter(row=>row.parentThreadId===parentId || row.lifecycleOwnerThreadId===parentId ||
    row.originPluginId==="superpowers");
  return {
    hash:fingerprint(relevant.map(row=>[row.id,row.parentThreadId,row.lifecycleOwnerThreadId,row.archivedAt]).sort()),
    idle:relevant.every(row=>row.archivedAt!=null ||
      (["idle","error"].includes(row.status) && ["idle","error"].includes(row.runtime.displayStatus) &&
        row.queuedWork==="none" && !row.hasPendingInteraction && Object.values(row.activity).every(count=>count===0))),
  };
}

async function recoveryReady(sdk:Sdk,input:Assignment,attempt:TaskAttempt,signal:AbortSignal) {
  if(!attempt.workerHash || attempt.parentId!==input.parentId || attempt.board!==input.board)return false;
  const parent=await sdk.threads.get({threadId:input.parentId,signal});
  if(parent.id!==input.parentId || parent.projectId!==input.projectId || parent.visibility!=="visible" ||
    parent.deletedAt!=null || parent.archivedAt!=null || !parent.canSpawnChild)return false;
  const snapshot=await workerSnapshot(sdk,input,signal);
  return !!snapshot && snapshot.hash===attempt.workerHash && snapshot.idle &&
    await linked(sdk,input.projectId,input.board) && !(await taskBindings(sdk,input.taskId)).length;
}

async function taskBindings(sdk:Sdk,taskId:string) {
  const {taskThreads}=await taskCall(sdk,"listTaskThreads",{taskId},workers);
  if(taskThreads.some(row=>row.taskId!==taskId))throw Error("Task bindings changed");
  return taskThreads;
}

function belongsToParent(child:Awaited<ReturnType<Sdk["threads"]["get"]>>,target:Assignment){
  return workThreadId.safeParse(child.id).success && child.id!==target.parentId &&
    child.parentThreadId===target.parentId && child.projectId===target.projectId &&
    child.visibility==="visible" && child.archivedAt==null && child.deletedAt==null;
}

export function registerProjectWork(bb:BbPluginApi){
  if(!bb.http?.route || !bb.http.experimental_caller)return;
  const {sdk}=bb;
  // No task bodies live in storage or in the review token. One review can
  // start one child. Concurrent panes cannot dispatch the same task twice.
  const reviews=new Map<string,{hash:string;taskId:string;environmentId:string|null;attemptId?:string;expires:number}>();
  const releases=new Map<string,{token:string;attemptId:string;hash:string;expires:number}>();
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
    const confirm=claimSubthread(bb,input);
    if(!confirm)return empty(412);
    const child=await spawnChild(sdk,input,{environmentId,base,host},input.instructions,input.title);
    if(child.id===parentId || child.projectId!==projectId || child.parentThreadId!==parentId ||
      child.providerId!==input.selection.providerId || child.visibility!=="visible" ||
      child.parentNotifications!=="auto" || child.deletedAt!=null || child.archivedAt!=null ||
      child.status==="error" || child.failedTurn || child.runtime?.failure ||
      (input.workspace==="worktree" ? !child.environmentId || child.environmentId===environmentId :
        !!(child.environmentId && environmentId && child.environmentId!==environmentId)))return empty(503);
    const reply=send({action,projectId,parentId,childId:child.id});
    confirm(child.id);
    return reply;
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
    const {taskId,parentId}=input;
    const task=(await taskCall(sdk,"getTask",{taskId},lookup)).task;
    if(!task || task.id!==taskId || task.projectId!==board || !validKey.test(task.key) || !task.title.trim())return empty(409);
    const claims=taskClaims(bb,input);
    const claim=claims.get();
    const attempt=claims.attempt();
    const releaseKey=projectId+"/"+taskId;
    const recoveryHash=fingerprint([projectId,board,taskId,parentId,task]);
    const bindings=await taskBindings(sdk,taskId);
    if(action==="release"){
      const grant=releases.get(releaseKey);
      if(!grant || grant.token!==input.token)return empty(409);
      releases.delete(releaseKey);
      if(grant.hash!==recoveryHash || grant.expires<=Date.now() || claim?.childId!==null ||
        attempt?.id!==grant.attemptId || attempt.state!=="unconfirmed" || bindings.length ||
        !await recoveryReady(sdk,input,attempt,signal))return empty(409);
      signal.throwIfAborted();
      if(grant.expires<=Date.now() || !claims.release(attempt.id))return empty(409);
      return send({action,projectId,taskId,board,parentId});
    }
    if(action==="review")releases.delete(releaseKey);
    if(claim || bindings.length){
      if(action==="launch")return empty(409);
      const candidate=claim?.childId ?? (bindings.length===1?bindings[0]?.threadId:undefined);
      let existing:string|null=null;
      if(workThreadId.safeParse(candidate).success && candidate){
        const child=await sdk.threads.get({threadId:candidate,signal}).catch(()=>null);
        if(child?.id===candidate && belongsToParent(child,input) && await linked(sdk,projectId,board)){
          existing=candidate;
          if(claim?.childId===candidate && bindings.some(link=>link.threadId===candidate))claims.verified(candidate);
        }
      }
      let releaseToken:string|undefined;
      if(claim?.childId===null && !bindings.length && attempt?.state==="unconfirmed" &&
        task.status!=="done" && task.status!=="canceled" &&
        await recoveryReady(sdk,input,attempt,signal).catch(()=>false)){
        if(releases.size>=128)releases.delete(releases.keys().next().value!);
        releaseToken=randomBytes(16).toString("hex");
        releases.set(releaseKey,{token:releaseToken,attemptId:attempt.id,hash:recoveryHash,expires:Date.now()+5*60_000});
      }
      return send({action,projectId,taskId,board,parentId,existing,releaseToken});
    }
    if(attempt && (attempt.state!=="released" || !await recoveryReady(sdk,input,attempt,signal)))return empty(409);
    const current=await inspect(sdk,input,task,signal);
    if(!current)return empty(409);
    if(action==="review"){
      if(reviews.size>=128)reviews.delete(reviews.keys().next().value!);
      const token=randomBytes(16).toString("hex");
      reviews.set(token,{hash:current.hash,taskId:input.taskId,environmentId:current.review.environmentId,
        attemptId:attempt?.id,expires:Date.now()+5*60_000});
      return send({action,token,...current.review});
    }
    const {workspace,selection}=input;
    const {environmentId,base,prompt}=current.review;
    if(!bound || bound.hash!==current.hash || bound.attemptId!==attempt?.id || bound.expires<=Date.now() ||
      (!environmentId && selection.providerId!==current.review.selection.providerId) ||
      (workspace==="worktree" && (!base || !current.host)))return empty(409);
    const snapshot=await workerSnapshot(sdk,input,signal).catch(()=>undefined);
    if(attempt && (!snapshot || snapshot.hash!==attempt.workerHash || !snapshot.idle))return empty(409);
    if(bound.expires<=Date.now())return empty(409);
    const next:TaskAttempt={id:randomBytes(16).toString("hex"),board,parentId,workerHash:snapshot?.hash??null,state:"pending"};
    signal.throwIfAborted();
    if(!claims.claim(next,attempt))return empty(409);
    // A different worker may have verified its attachment and cleared its
    // claim since our first read. Recheck under our claim before spawning.
    try {
      if((await taskBindings(sdk,taskId)).length || bound.expires<=Date.now()){
        claims.releaseUnstarted(next.id,!!attempt);
        return empty(409);
      }
      signal.throwIfAborted();
    } catch(error) {
      claims.releaseUnstarted(next.id,!!attempt);
      throw error;
    }
    for(const [key,review] of reviews)if(review.taskId===taskId)reviews.delete(key);
    const child=await spawnChild(sdk,input,{environmentId,base,host:current.host},prompt,
      shortLabel(current.task.key+" · "+current.task.title)).catch(error=>{
      claims.unconfirmed(next.id);
      throw error;
    });
    // A dropped response is never a reason to launch a second worker. Finish
    // linking even if the original drawer closed after the owner confirmed.
    if(!belongsToParent(child,input) || child.providerId!==selection.providerId)return empty(503);
    const threadId=child.id;
    claims.mark(threadId);
    if(child.environmentId && environmentId &&
        (workspace==="reuse" ? child.environmentId!==environmentId : child.environmentId===environmentId))return empty(503);
    let ok=false;
    try {
      const fresh=(await taskCall(sdk,"getTask",{taskId},lookup)).task;
      if(fresh?.projectId===board && fresh.id===taskId && await linked(sdk,projectId,board)){
        await taskCall(sdk,"taskThreadsAttach",{taskId,threadId},attached).catch(()=>null);
        ok=!!await linkedRow(sdk,fresh,threadId);
        if(ok){
          claims.verified(threadId);
          bb.realtime.publish(LINKS_CHANNEL,{threadId,projectId});
        }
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
    for(const [id,v] of releases)if(v.expires<=now)releases.delete(id);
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
