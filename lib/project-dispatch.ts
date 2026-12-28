import { createHash, randomBytes } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { linkedRow, nativeTask, publicTask, shortLabel, taskBoards, taskCall } from "./linked-tasks";
import { LINKS_CHANNEL } from "./task-contract";
import { PROJECT_WORK, workReply, workRequest, workThreadId, type WorkRequest } from "./project-work";
import { saveProjectTask } from "./project-task-save";
import { boundedBody } from "./webhook";

type Sdk=BbPluginApi["sdk"];
type Assignment=Extract<WorkRequest,{action:"review"|"launch"|"release"}>;
type Launch=Extract<WorkRequest,{action:"launch"|"subthread-launch"}>;
type DirectWork=Extract<WorkRequest,{action:"subthread-review"|"subthread-launch"}>;
type SubthreadLaunch=Extract<DirectWork,{action:"subthread-launch"}>;
type SubthreadAttempt={
  id:string;providerId:string;parentHash:string;workspace:SubthreadLaunch["workspace"];server:number;
  childId:string|null;childEnvironmentId:string|null;state:"unknown"|"pending"|"confirmed";confirmedAt:number|null;
};
type SubthreadGrant={projectId:string;parentId:string;environmentId:string|null;providerId:string;hash:string;expires:number};
type TaskClaim={childId:string|null};
type TaskAttempt={id:string;board:string;parentId:string;workerHash:string|null;state:"pending"|"unconfirmed"|"unstarted"|"released"};
const repeatWindow=10*60_000;
const details=nativeTask.extend({description:z.string(),updatedAt:z.string(),priority:z.string()});
const lookup=z.object({task:details.nullable()});
const attached=z.object({threadId:z.string()});
const workers=z.object({taskThreads:z.array(z.object({taskId:z.string(),threadId:z.string()}))});
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty=(status:number)=>new Response(null,{status,headers});
const send=(body:unknown)=>Response.json(workReply.parse(body),{headers});
const fingerprint=(data:unknown)=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
// A registration can overlap an older one in the same BB process. Only a
// previous process's pending attempt can enter owner review without a reply.
const processStamp=fingerprint([process.pid,performance.timeOrigin]).slice(0,24)+":";
const validKey=/^[A-Z][A-Z0-9]{0,9}-[1-9]\d*$/;

async function linked(sdk:Sdk,projectId:string,board:string){
  return (await taskBoards(sdk,projectId)).filter(p=>p.id===board).length===1;
}

async function inspectParent(sdk:Sdk,{projectId,parentId,action}:Pick<Assignment|DirectWork,"projectId"|"parentId"|"action">,signal:AbortSignal){
  const direct=action==="subthread-review" || action==="subthread-launch";
  const parent=await sdk.threads.get({threadId:parentId,signal});
  if(parent.id!==parentId || parent.projectId!==projectId || parent.visibility!=="visible" ||
    parent.deletedAt!=null || parent.archivedAt!=null || parent.lifecycleOwnerThreadId ||
    (parent.parentThreadId!=null && (!direct || parent.parentThreadId===parentId || !workThreadId.safeParse(parent.parentThreadId).success)) ||
    parent.canSpawnChild!==true)return;
  const environmentId=parent.environmentId;
  const env=environmentId?await sdk.environments.get({environmentId,signal}):null;
  if(environmentId && (!env || env.id!==environmentId || env.projectId!==projectId || env.status!=="ready" ||
    env.lifecycle.phase!=="active" || env.hostLifecycle!=="active" || !env.hostId || !env.path))return;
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
  return {review,env,checkout,defaults,source,parentThreadId:parent.parentThreadId};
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
  environmentId:string|null,signal:AbortSignal,changingProvider=false){
  const {selection,projectId,workspace}=input;
  const {providerId,model,reasoningLevel,serviceTier}=selection;
  const options=await sdk.providers.models({
    ...(environmentId?{environmentId}:{projectId}),providerId,preferCached:!changingProvider,signal,
  });
  const provider=options.providers.find(p=>p.id===providerId);
  // BB treats a checkout as a hint for server-placed providers. A launch
  // reviewed against a workspace must run on that workspace's host.
  if(options.modelLoadError || !provider?.available || !provider.capabilities.permissionModes.includes("accept-edits") ||
    ((environmentId || workspace==="worktree") && provider.placement==="server"))return false;
  const choice=options.models.find(m=>(m.model===model || m.id===model) &&
    (!m.routeProviderId || m.routeProviderId===providerId));
  const supported=!!choice && (!reasoningLevel || (!changingProvider && choice.reasoningDiscovery==="unknown") ||
    choice.defaultReasoningEffort===reasoningLevel || choice.supportedReasoningEfforts.some(r=>r.reasoningEffort===reasoningLevel)) &&
    (!serviceTier || serviceTier==="default" || !!choice.supportedServiceTiers?.some(t=>t.id===serviceTier));
  return supported && {server:provider.placement==="server"};
}

async function spawnChild(sdk:Sdk,{projectId,parentId,workspace,selection}:Launch,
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

function subthreadAttempts(bb:BbPluginApi,input:SubthreadLaunch){
  const db=bb.storage.database();
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_subthread_launches (intent TEXT PRIMARY KEY) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS project_subthread_receipts (
      intent TEXT PRIMARY KEY, child_id TEXT NOT NULL, confirmed_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS project_subthread_attempts (
      intent TEXT NOT NULL, id TEXT NOT NULL, provider_id TEXT NOT NULL,
      parent_hash TEXT NOT NULL, workspace TEXT NOT NULL, server INTEGER NOT NULL,
      child_id TEXT, child_environment_id TEXT, state TEXT NOT NULL, confirmed_at INTEGER,
      PRIMARY KEY (intent, provider_id)
    ) WITHOUT ROWID;
  `);
  const intent=fingerprint([input.projectId,input.parentId,input.title,input.instructions]);
  const cutoff=Date.now()-repeatWindow;
  const legacy=()=>{
    const claim=db.prepare("SELECT 1 FROM project_subthread_launches WHERE intent=?").get(intent);
    const receipt=db.prepare("SELECT confirmed_at FROM project_subthread_receipts WHERE intent=?").get(intent) as
      {confirmed_at:number}|undefined;
    if(!claim)return false;
    if(receipt)return receipt.confirmed_at>cutoff;
    // Legacy unresolved claims have no stored provider or placement proof.
    // Leave their lock in place and require manual inspection in BB.
    return !db.prepare("SELECT 1 FROM project_subthread_attempts WHERE intent=? LIMIT 1").get(intent);
  };
  const read=()=>db.prepare(`SELECT id, provider_id as providerId, parent_hash as parentHash, workspace, server,
    child_id as childId, child_environment_id as childEnvironmentId, state, confirmed_at as confirmedAt
    FROM project_subthread_attempts WHERE intent=? AND (confirmed_at IS NULL OR confirmed_at>?)
    ORDER BY provider_id`).all(intent,cutoff) as SubthreadAttempt[];
  return {
    read,legacy,
    claim:(previous:SubthreadAttempt[],parentHash:string,server:boolean)=>db.transaction(()=>{
      if(legacy() || fingerprint(previous)!==fingerprint(read()))return;
      // Retire old confirmations on the next claim, even if their exact
      // prompt is never used again. An unresolved attempt has no expiry.
      db.prepare(`DELETE FROM project_subthread_launches WHERE intent IN (
        SELECT intent FROM project_subthread_attempts WHERE state='confirmed' AND confirmed_at<=?
        UNION SELECT intent FROM project_subthread_receipts WHERE confirmed_at<=?
      ) AND NOT EXISTS (
        SELECT 1 FROM project_subthread_attempts AS a WHERE a.intent=project_subthread_launches.intent
        AND (a.state!='confirmed' OR a.confirmed_at IS NULL OR a.confirmed_at>?)
      )`).run(cutoff,cutoff,cutoff);
      db.prepare("DELETE FROM project_subthread_attempts WHERE state='confirmed' AND confirmed_at<=?").run(cutoff);
      db.prepare("DELETE FROM project_subthread_receipts WHERE confirmed_at<=?").run(cutoff);
      db.prepare("INSERT OR IGNORE INTO project_subthread_launches (intent) VALUES (?)").run(intent);
      const id=randomBytes(16).toString("hex");
      db.prepare(`INSERT INTO project_subthread_attempts
        (intent,id,provider_id,parent_hash,workspace,server,state) VALUES (?,?,?,?,?,?,'unknown')`)
        .run(intent,id,input.selection.providerId,parentHash,input.workspace,Number(server));
      return id;
    }).immediate(),
    record:(id:string,child:Child,state:SubthreadAttempt["state"],from:"unknown"|"pending")=>
      db.prepare(`UPDATE project_subthread_attempts SET child_id=?,child_environment_id=?,state=?,confirmed_at=?
        WHERE intent=? AND id=? AND state=?`).run(child.id,child.environmentId??null,state,
          state==="confirmed"?Date.now():null,intent,id,from).changes===1,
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
  const get=()=>db.prepare("SELECT child_id as childId FROM project_task_launches WHERE project_id=? AND task_id=?")
    .get(projectId,taskId) as TaskClaim|undefined;
  const store=db.prepare(`INSERT OR REPLACE INTO project_task_attempts
    (project_id,task_id,id,board,parent_id,worker_hash,state) VALUES (?,?,?,?,?,?,?)`);
  const save=(row:TaskAttempt)=>store.run(projectId,taskId,row.id,row.board,row.parentId,row.workerHash,row.state);
  return {
    attempt,get,
    claim:(next:TaskAttempt,previous?:TaskAttempt)=>db.transaction(()=>{
      const prior=attempt();
      if(prior?.id!==previous?.id || (prior && prior.state!=="released"))return false;
      if(prior)db.prepare("DELETE FROM project_task_launches WHERE project_id=? AND task_id=?").run(projectId,taskId);
      if(!db.prepare("INSERT OR IGNORE INTO project_task_launches (project_id,task_id) VALUES (?,?)")
        .run(projectId,taskId).changes)return false;
      save(next);
      return true;
    }).immediate(),
    // A syntactically valid ID is a duplicate guard, never proof of ownership.
    // Verify the live child before exposing it or attaching anything.
    settle:(id:string,childId?:string,proof?:string)=>db.transaction(()=>{
      if(!setState(id,"pending",proof?"unstarted":"unconfirmed"))return false;
      const baseline=attempt()?.workerHash;
      if(proof && baseline)db.prepare("UPDATE project_task_attempts SET worker_hash=? WHERE project_id=? AND task_id=?")
        .run(fingerprint([baseline,proof]),projectId,taskId);
      if(childId)db.prepare("UPDATE project_task_launches SET child_id=? WHERE project_id=? AND task_id=?")
        .run(childId,projectId,taskId);
      return true;
    }).immediate(),
    verified:(childId:string)=>db.transaction(()=>{
      if(db.prepare("DELETE FROM project_task_launches WHERE project_id=? AND task_id=? AND child_id=?")
        .run(projectId,taskId,childId).changes)removeAttempt();
    }).immediate(),
    release:(id:string,expected:string|null)=>db.transaction(()=>{
      // Keep the failed worker's ID until replacement so every subsequent
      // review and launch can prove it still has no work.
      if(get()?.childId!==expected || attempt()?.id!==id)return false;
      if(!setState(id,expected===null?"unconfirmed":"unstarted","released"))return false;
      if(expected===null)removeUnknown();
      return true;
    }).immediate(),
    releaseUnstarted:(id:string,prior?:TaskAttempt,failed?:string|null)=>db.transaction(()=>{
      if(attempt()?.id!==id || !removeUnknown())return;
      if(prior)save(prior);
      else removeAttempt();
      if(failed)db.prepare("INSERT INTO project_task_launches (project_id,task_id,child_id) VALUES (?,?,?)")
        .run(projectId,taskId,failed);
    }).immediate(),
  };
}

type Worker=Awaited<ReturnType<Sdk["threads"]["list"]>>[number];
async function workerSnapshot(sdk:Sdk,{projectId,parentId}:Assignment,signal:AbortSignal,failedId?:string|null) {
  const limit=150;
  const seen=new Set<string>();
  const relevant:Worker[]=[];
  for(const archived of [false,true]){
    // Offset is the native threads.list cursor. Require a short terminal page
    // in both inventories. Repeated pages or inconsistent rows fail closed.
    for(let offset=0;;offset+=limit){
      if(offset>=limit*10)return;
      signal.throwIfAborted();
      const rows=await sdk.threads.list({projectId,archived,limit,offset,includeHidden:true,signal});
      if(rows.length>limit)return;
      for(const row of rows){
        if(row.projectId!==projectId || row.deletedAt!=null || (row.archivedAt!=null)!==archived ||
          !workThreadId.safeParse(row.id).success || seen.has(row.id))return;
        seen.add(row.id);
        if(row.parentThreadId===parentId || row.lifecycleOwnerThreadId===parentId ||
          row.originPluginId==="superpowers")relevant.push(row);
      }
      if(rows.length<limit)break;
    }
  }
  const hash=(rows:Worker[])=>fingerprint(rows.map(row=>[row.id,row.parentThreadId,row.lifecycleOwnerThreadId,row.archivedAt]).sort());
  const failed=relevant.find(row=>row.id===failedId);
  if(failedId && (!failed || failed.status!=="error" || failed.runtime.displayStatus!=="error" ||
    failed.originPluginId!=="superpowers" || failed.visibility!=="visible" || failed.archivedAt!=null ||
    failed.parentThreadId!==parentId || failed.lifecycleOwnerThreadId!=null))return;
  const fullHash=hash(relevant);
  return {
    fullHash,hash:failed?hash(relevant.filter(row=>row!==failed)):fullHash,
    idle:relevant.every(row=>["idle","error"].includes(row.status) && ["idle","error"].includes(row.runtime.displayStatus) &&
      row.environmentStatus!=="creating" && row.environmentStatus!=="provisioning" &&
      row.queuedWork==="none" && row.hasPendingInteraction===false && Object.values(row.activity).every(count=>count===0)),
  };
}

async function recoveryReady(sdk:Sdk,input:Assignment,attempt:TaskAttempt,signal:AbortSignal,failedId?:string|null) {
  if(!attempt.workerHash || attempt.parentId!==input.parentId || attempt.board!==input.board)return false;
  const parent=await sdk.threads.get({threadId:input.parentId,signal});
  if(parent.id!==input.parentId || parent.projectId!==input.projectId || parent.visibility!=="visible" ||
    parent.deletedAt!=null || parent.archivedAt!=null || parent.parentThreadId!=null ||
    parent.lifecycleOwnerThreadId!=null || parent.canSpawnChild!==true)return false;
  const snapshot=await workerSnapshot(sdk,input,signal,failedId);
  if(!snapshot?.idle)return false;
  if(failedId){
    const child=await sdk.threads.get({threadId:failedId,signal});
    const proof=failureProof(child);
    if(child.id!==failedId || !belongsToParent(child,input) || child.originPluginId!=="superpowers" ||
      !proof || fingerprint([snapshot.hash,proof])!==attempt.workerHash)return false;
  }else if(snapshot.hash!==attempt.workerHash)return false;
  if(!await linked(sdk,input.projectId,input.board) || (await taskBindings(sdk,input.taskId)).length)return false;
  return snapshot;
}

async function taskBindings(sdk:Sdk,taskId:string) {
  const {taskThreads}=await taskCall(sdk,"listTaskThreads",{taskId},workers);
  if(taskThreads.some(row=>row.taskId!==taskId))throw Error("Task bindings changed");
  return taskThreads;
}

type Child=Awaited<ReturnType<Sdk["threads"]["get"]>>;
function belongsToParent(child:Child,target:Pick<Assignment,"projectId"|"parentId">){
  return workThreadId.safeParse(child.id).success && child.id!==target.parentId &&
    child.parentThreadId===target.parentId && child.projectId===target.projectId &&
    child.visibility==="visible" && child.archivedAt==null && child.deletedAt==null && child.lifecycleOwnerThreadId==null;
}

function failureProof(child:Child){
  if(child.status!=="error" || child.runtime?.displayStatus!=="error" ||
    child.queuedMessageCount!==0 || child.activeBackgroundAgentCount!==0)return;
  const turn=child.failedTurn;
  if(turn)return turn.inputAccepted===false && turn.retryQueued===false && turn.turnRequestId?
    "turn:"+turn.turnRequestId:undefined;
  return child.runtime.failure==="provisioning"?"provisioning":undefined;
}

function launchState(child:Child,input:Launch,environmentId:string|null,server:boolean){
  if(!belongsToParent(child,input) || child.providerId!==input.selection.providerId ||
    child.parentNotifications!=="auto" || child.status==="error" || child.failedTurn || child.runtime?.failure ||
    child.runtime?.displayStatus==="error")return;
  if(child.environmentId && environmentId &&
    (input.workspace==="reuse" ? child.environmentId!==environmentId : child.environmentId===environmentId))return;
  if(child.status==="pending" || child.runtime?.displayStatus==="provisioning" ||
    child.runtime?.displayStatus==="waiting-for-host" || child.queuedMessageCount>0)return "pending";
  if(!server && !child.environmentId)return;
  return "started";
}

function subthreadLaunchState(child:Child,input:SubthreadLaunch,environmentId:string|null,server:boolean){
  if(child.originPluginId!=="superpowers" || (server && child.environmentId!==null))return;
  const state=launchState(child,input,environmentId,server);
  if(state!=="started")return state;
  if(child.status==="starting" || child.runtime.displayStatus==="starting")return "pending";
  if(["active","idle"].includes(child.status) && ["active","idle"].includes(child.runtime.displayStatus))return state;
}

type ParentReview=NonNullable<Awaited<ReturnType<typeof inspectParent>>>;
function subthreadReviewHash({review,parentThreadId,env,checkout,defaults,source}:ParentReview){
  return fingerprint([review,parentThreadId,env?.hostId,env?.path,checkout?.path,defaults,source.sources]);
}

async function inspectSubthreadChild(sdk:Sdk,input:SubthreadLaunch,attempt:SubthreadAttempt,
  current:ParentReview,hash:string,signal:AbortSignal){
  if(attempt.state==="unknown" || !attempt.childId || attempt.parentHash!==hash)return;
  const child=await sdk.threads.get({threadId:attempt.childId,signal}).catch(()=>null);
  if(!child || child.id!==attempt.childId ||
    (attempt.childEnvironmentId!==null && child.environmentId!==attempt.childEnvironmentId))return;
  const {environmentId}=current.review;
  const state=subthreadLaunchState(child,{...input,workspace:attempt.workspace,
    selection:{...input.selection,providerId:attempt.providerId}},environmentId,!!attempt.server);
  if(!state)return;
  if(attempt.server){
    if(child.environmentId!==null || environmentId!==null)return;
  }else if(attempt.workspace==="reuse" && environmentId){
    if(child.environmentId!==environmentId)return;
  }else{
    if(!child.environmentId)return;
    const env=await sdk.environments.get({environmentId:child.environmentId,signal}).catch(()=>null);
    if(!env || env.id!==child.environmentId || env.projectId!==input.projectId || env.status!=="ready" ||
      env.lifecycle.phase!=="active" || env.hostLifecycle!=="active" || !env.hostId || !env.path)return;
    if(attempt.workspace==="worktree" &&
      (env.hostId!==current.env?.hostId || !env.isWorktree || !env.managed))return;
  }
  return {child,state};
}

export function registerProjectWork(bb:BbPluginApi){
  if(!bb.http?.route || !bb.http.experimental_caller)return;
  const {sdk}=bb;
  // No task bodies live in storage or in the review token. One review can
  // start one child. Concurrent panes cannot dispatch the same task twice.
  const reviews=new Map<string,{hash:string;taskId:string;environmentId:string|null;providerId:string;attemptId?:string;expires:number}>();
  const releases=new Map<string,{token:string;attemptId:string;childId:string|null;hash:string;expires:number}>();
  const subthreadReviews=new Map<string,SubthreadGrant>();
  const used=new Map<string,number>();
  const pending=new Set<string>();
  async function direct(input:DirectWork,signal:AbortSignal) {
    const {projectId,parentId,action}=input;
    let bound:SubthreadGrant|undefined;
    let provider:Awaited<ReturnType<typeof available>>|null=null;
    if(action==="subthread-launch"){
      bound=subthreadReviews.get(input.token);
      if(!bound || bound.projectId!==projectId || bound.parentId!==parentId || bound.expires<=Date.now())return empty(409);
      subthreadReviews.delete(input.token);
      const changingProvider=input.selection.providerId!==bound.providerId;
      if(changingProvider && !bound.environmentId)return empty(409);
      provider=await available(sdk,input,bound.environmentId,signal,changingProvider).catch(()=>null);
    }
    const current=await inspectParent(sdk,input,signal);
    if(!current)return empty(409);
    const {review,env}=current;
    const hash=subthreadReviewHash(current);
    if(action==="subthread-review"){
      if(subthreadReviews.size>=128)subthreadReviews.delete(subthreadReviews.keys().next().value!);
      const token=randomBytes(16).toString("hex");
      subthreadReviews.set(token,{projectId,parentId,hash,environmentId:review.environmentId,
        providerId:review.selection.providerId,expires:Date.now()+5*60_000});
      return send({action,token,...review});
    }
    const {environmentId,base}=review;
    const host=env?.hostId;
    if(!bound || bound.hash!==hash || bound.expires<=Date.now() ||
      (!environmentId && input.selection.providerId!==review.selection.providerId) ||
      (input.workspace==="worktree" && (!base || !host)))return empty(409);
    const attempts=subthreadAttempts(bb,input);
    if(attempts.legacy())return empty(412);
    const prior=attempts.read();
    const unresolved=prior.find(row=>row.state!=="confirmed");
    const duplicate=unresolved??prior.find(row=>row.providerId===input.selection.providerId);
    // A retry can resolve a known child, but cannot start a second worker in
    // the same request that resolves an unconfirmed launch.
    if(duplicate){
      const match=await inspectSubthreadChild(sdk,input,duplicate,current,hash,signal);
      if(!match)return empty(412);
      const fresh=await inspectParent(sdk,input,signal);
      if(!fresh || subthreadReviewHash(fresh)!==hash)return empty(409);
      signal.throwIfAborted();
      if(bound.expires<=Date.now())return empty(409);
      if(duplicate.state==="pending" && match.state==="started" &&
        !attempts.record(duplicate.id,match.child,"confirmed","pending"))return empty(409);
      return send({action,projectId,parentId,childId:match.child.id,existing:true,
        pending:match.state==="pending"?true:undefined});
    }
    if(!provider)return empty(422);
    for(const row of prior){
      const match=await inspectSubthreadChild(sdk,input,row,current,hash,signal);
      if(match?.state!=="started")return empty(412);
    }
    if(prior.length){
      const fresh=await inspectParent(sdk,input,signal);
      if(!fresh || subthreadReviewHash(fresh)!==hash || bound.expires<=Date.now())return empty(409);
    }
    signal.throwIfAborted();
    const attempt=attempts.claim(prior,hash,provider.server);
    if(!attempt)return empty(412);
    const child=await spawnChild(sdk,input,{environmentId,base,host},input.instructions,input.title);
    if(!workThreadId.safeParse(child?.id).success || child.id===parentId ||
      prior.some(row=>row.childId===child.id))return empty(503);
    const state=subthreadLaunchState(child,input,environmentId,provider.server);
    if(!attempts.record(attempt,child,state==="started"?"confirmed":state??"unknown","unknown") || !state)return empty(503);
    return send({action,projectId,parentId,childId:child.id,pending:state==="pending"?true:undefined});
  }
  async function run(input:WorkRequest,signal:AbortSignal) {
    const {projectId,action}=input;
    if(action==="subthread-review" || action==="subthread-launch")return direct(input,signal);
    if(action==="create"){
      const result=await saveProjectTask(bb,input,signal);
      return typeof result==="number"?empty(result):send(result);
    }
    const project=await sdk.projects.get({projectId,signal});
    const {board}=input;
    if(project.id!==projectId)return empty(404);
    if(!await linked(sdk,projectId,board))return empty(409);
    let server=false;
    const bound=action==="launch"?reviews.get(input.token):null;
    if(action==="launch"){
      reviews.delete(input.token);
      if(!bound || bound.taskId!==input.taskId || bound.expires<=Date.now())return empty(409);
      const changingProvider=input.selection.providerId!==bound.providerId;
      if(changingProvider && !bound.environmentId)return empty(409);
      const provider=await available(sdk,input,bound.environmentId,signal,changingProvider).catch(()=>null);
      if(!provider)return empty(422);
      server=provider.server;
    }
    const {taskId,parentId}=input;
    const task=(await taskCall(sdk,"getTask",{taskId},lookup)).task;
    if(!task || task.id!==taskId || task.projectId!==board || !validKey.test(task.key) || !task.title.trim())return empty(409);
    const claims=taskClaims(bb,input);
    const claim=claims.get();
    let attempt=claims.attempt();
    if(action==="review" && claim && attempt?.state==="pending" && !attempt.id.startsWith(processStamp)){
      // An interrupted launch is unresolved. Never drop or age out the claim.
      if(!claims.settle(attempt.id))return empty(409);
      attempt=claims.attempt();
    }
    const releaseKey=projectId+"/"+taskId;
    const recoveryHash=fingerprint([projectId,board,taskId,parentId,task]);
    const bindings=await taskBindings(sdk,taskId);
    if(action==="release"){
      const grant=releases.get(releaseKey);
      if(!grant || grant.token!==input.token)return empty(409);
      releases.delete(releaseKey);
      if(grant.hash!==recoveryHash || grant.expires<=Date.now() || claim?.childId!==grant.childId ||
        attempt?.id!==grant.attemptId || attempt.state!==(grant.childId?"unstarted":"unconfirmed") || bindings.length ||
        !await recoveryReady(sdk,input,attempt,signal,grant.childId))return empty(409);
      signal.throwIfAborted();
      if(grant.expires<=Date.now() || !claims.release(attempt.id,grant.childId))return empty(409);
      return send({action,projectId,taskId,board,parentId});
    }
    if(action==="review")releases.delete(releaseKey);
    if((claim && attempt?.state!=="released") || bindings.length){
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
      if(claim && (!claim.childId || existing===claim.childId) && !bindings.length && attempt?.state===(claim.childId?"unstarted":"unconfirmed") &&
        task.status!=="done" && task.status!=="canceled" &&
        await recoveryReady(sdk,input,attempt,signal,claim.childId).catch(()=>false)){
        if(releases.size>=128)releases.delete(releases.keys().next().value!);
        releaseToken=randomBytes(16).toString("hex");
        releases.set(releaseKey,{token:releaseToken,attemptId:attempt.id,childId:claim.childId,hash:recoveryHash,expires:Date.now()+5*60_000});
      }
      return send({action,projectId,taskId,board,parentId,existing,releaseToken,failed:existing && releaseToken?true:undefined});
    }
    if(attempt && (attempt.state!=="released" || (action==="review" &&
      !await recoveryReady(sdk,input,attempt,signal,claim?.childId))))return empty(409);
    const snapshot=action==="launch"?await (attempt?recoveryReady(sdk,input,attempt,signal,claim?.childId):
      workerSnapshot(sdk,input,signal)).catch(()=>undefined):undefined;
    if(action==="launch"){
      if(attempt && !snapshot)return empty(409);
      const latest=(await taskCall(sdk,"getTask",{taskId},lookup)).task;
      if(fingerprint(latest)!==fingerprint(task))return empty(409);
    }
    const current=await inspect(sdk,input,task,signal);
    if(!current)return empty(409);
    if(action==="review"){
      if(reviews.size>=128)reviews.delete(reviews.keys().next().value!);
      const token=randomBytes(16).toString("hex");
      reviews.set(token,{hash:current.hash,taskId:input.taskId,environmentId:current.review.environmentId,
        providerId:current.review.selection.providerId,attemptId:attempt?.id,expires:Date.now()+5*60_000});
      return send({action,token,...current.review});
    }
    const {workspace,selection}=input;
    const {environmentId,base,prompt}=current.review;
    if(!bound || bound.hash!==current.hash || bound.attemptId!==attempt?.id || bound.expires<=Date.now() ||
      (!environmentId && selection.providerId!==current.review.selection.providerId) ||
      (workspace==="worktree" && (!base || !current.host)))return empty(409);
    const next:TaskAttempt={id:processStamp+randomBytes(16).toString("hex"),board,parentId,workerHash:snapshot?snapshot.fullHash:null,state:"pending"};
    signal.throwIfAborted();
    if(!claims.claim(next,attempt))return empty(409);
    // A different worker may have verified its attachment and cleared its
    // claim since our first read. Recheck under our claim before spawning.
    try {
      if((await taskBindings(sdk,taskId)).length || bound.expires<=Date.now()){
        claims.releaseUnstarted(next.id,attempt,claim?.childId);
        return empty(409);
      }
      signal.throwIfAborted();
    } catch(error) {
      claims.releaseUnstarted(next.id,attempt,claim?.childId);
      throw error;
    }
    for(const [key,review] of reviews)if(review.taskId===taskId)reviews.delete(key);
    const child=await spawnChild(sdk,input,{environmentId,base,host:current.host},prompt,
      shortLabel(current.task.key+" · "+current.task.title)).catch(error=>{
      claims.settle(next.id);
      throw error;
    });
    // A dropped response is never a reason to launch a second worker. Finish
    // linking even if the original drawer closed after the owner confirmed.
    const threadId=workThreadId.safeParse(child?.id).success && child.id!==parentId?child.id:undefined;
    // A later failed turn cannot prove a worker never started. Only a
    // matching initial failure (or an environment still being provisioned)
    // may qualify for a fresh inspection of that specific worker.
    const matched=threadId && belongsToParent(child,input) && child.providerId===selection.providerId &&
      child.originPluginId==="superpowers";
    const proof=matched?failureProof(child) ??
      (!child.environmentId && child.runtime?.displayStatus==="provisioning"?"provisioning":undefined):undefined;
    if(!claims.settle(next.id,threadId,proof) || !threadId)return empty(503);
    const state=launchState(child,input,environmentId,server);
    if(!state)return empty(503);
    if(state==="pending")return send({action,projectId,taskId,board,parentId,childId:threadId,linked:false,pending:true});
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
      "taskId" in cmd?"task:"+cmd.taskId:"create:"+cmd.projectId;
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
