import { experimental_PluginRpcCallError as RpcError } from "@get-bb/plugin-sdk";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { registerProjectWork } from "../lib/project-dispatch";
import { PROJECT_WORK } from "../lib/project-work";

const clean:Array<()=>unknown>=[];
afterEach(async()=>{
  vi.useRealTimers();
  for(const dispose of clean.splice(0))await dispose();
});
const projectId="proj_launch",environmentId="env_editor",parentId="thr_lead";
const board="tasks_board",taskId="task_one";
const create={action:"create",projectId,board,title:"Review checkout",description:"Private notes",
  priority:"high",nonce:"1".repeat(32)};
const review={action:"review",projectId,board,taskId,parentId};
const selection={providerId:"worker",model:"draft",reasoningLevel:"medium"};
const launch=(token:string)=>({...review,action:"launch",selection,token,workspace:"worktree"});

function setup(){
  const parent={id:parentId,projectId,visibility:"visible",environmentId,displayTitle:"Release plan",
    title:"Release plan",providerId:"parent",canSpawnChild:true};
  const project={id:projectId,name:"Checkout",sources:[{projectId,path:"/project",id:"source",isDefault:true,hostId:"host_one"}]};
  const env={id:environmentId,hostId:"host_one",projectId,status:"ready",lifecycle:{phase:"active"},
    hostLifecycle:"active",path:"/project",isGitRepo:true,branchName:"release"};
  const boards=[{id:board,name:"Checkout",linkedBbProjectId:projectId,prefix:"PAY"}];
  const task={...create,id:taskId,key:"PAY-3",projectId:board,updatedAt:"yesterday",status:"todo"};
  const links:{taskId:string;threadId:string;liveStatus:string}[]=[];
  const attach=vi.fn(async (input:{threadId:string;taskId:string})=>{
    links.push({...input,liveStatus:"working"});
    return {threadId:input.threadId};
  });
  const rpc=vi.fn(async({pluginId,method,input,outputSchema}:{
    pluginId:string;method:string;input:Record<string,string>;outputSchema:{parse:(data:unknown)=>unknown}
  })=>{
    expect(pluginId).toBe("tasks");
    const parse=(d:unknown)=>outputSchema.parse(d);
    switch(method){
      case "listProjects":return parse({projects:boards});
      case "createProject":{
        const result={id:"second",name:input.name!,prefix:input.prefix!,linkedBbProjectId:input.linkedBbProjectId!};
        boards.push(result);
        return parse({project:result});
      }
      case "createTask":return parse({ok:true,task});
      case "getTask":return parse({task});
      case "listTaskThreads":return parse({taskThreads:links});
      case "taskThreadsAttach":return parse(await attach({threadId:input.threadId!,taskId:input.taskId!}));
      default:throw Error("Unrequested Tasks operation");
    }
  });
  const child={id:"thr_worker",parentThreadId:parentId,projectId,providerId:"worker",environmentId:"env_new",
    visibility:"visible",parentNotifications:"auto",originPluginId:"superpowers",status:"active",
    runtime:{displayStatus:"active",failure:null as string|null},queuedMessageCount:0};
  const spawn=vi.fn(async()=>child);
  const provider={id:"worker",available:true,capabilities:{permissionModes:["accept-edits","full"]},placement:"host"};
  const model={model:"draft",id:"draft",defaultReasoningEffort:"medium",routeProviderId:undefined as string|undefined,
    reasoningDiscovery:"known",
    supportedReasoningEfforts:[],supportedServiceTiers:[] as {id:string}[]};
  const models=vi.fn(async()=>({providers:[provider],models:[model]}));
  const defaults=vi.fn(async()=>({model:"lead",reasoningLevel:"high"}));
  const knownWorkers:Array<{id:string;projectId:string;parentThreadId:string;archivedAt:number|null;originPluginId:string;
    status:string;runtime:{displayStatus:string};queuedWork:string;hasPendingInteraction:boolean;activity:Record<string,number>}>= [];
  const list=vi.fn(async({archived,offset=0,limit}:{archived:boolean;offset?:number;limit:number})=>
    knownWorkers.filter(row=>(row.archivedAt!==null)===archived).slice(offset,offset+limit));
  const getProject=vi.fn(async()=>project);
  const getEnvironment=vi.fn(async({environmentId:id}:{environmentId:string})=>id===environmentId?env:{
    ...env,id,path:"/worktree",isWorktree:true,managed:true,
  });
  const getThread=vi.fn(async({threadId}:{threadId:string})=>threadId===child.id?child:parent);
  const sdk={
    projects:{get:getProject},plugins:{callRpc:rpc},environments:{get:getEnvironment},
    threads:{get:getThread,list,spawn,defaultExecutionOptions:defaults},
    providers:{models},
  };
  const harness=()=>createFakePluginHost({pluginId:"superpowers",sdk:sdk as never});
  const initial=harness();
  const database=()=>initial.bb.storage.database();
  function start(host=harness()){
    const {bb,harness:h}=host;
    clean.push(()=>h.dispose());
    registerProjectWork({...bb,storage:{...bb.storage,database}});
    return (body:unknown,owner=true)=>h.fetchHttp("POST",PROJECT_WORK,{
      experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"other"},
      headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
    });
  }
  const post=start(initial);
  async function prepare(){
    const response=await post(review);
    expect(response.status).toBe(200);
    return launch((await response.json()).token);
  }
  return {post,prepare,rpc,boards,task,env,project,parent,models,model,provider,spawn,links,attach,child,defaults,list,knownWorkers,
    restart:start,database,getProject,getEnvironment,getThread};
}

it("allows only a reviewed owner command with the expected fields",async()=>{
  const {post,rpc,spawn}=setup();
  for(const cmd of [create,review,launch(create.nonce)]){
    expect((await post(cmd,false)).status).toBe(403);
    expect((await post({...cmd,permissionMode:"full"})).status).toBe(400);
    expect((await post({...cmd,projectId:"other"})).status).toBe(400);
  }
  expect((await post({...create,title:"\n"})).status).toBe(400);
  expect((await post({...create,description:"x".repeat(6001)})).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
});

const first={...create,board:null};
const retry={...first,nonce:"b".repeat(32)};

it("only provisions a board as part of a complete task save",async()=>{
  const {post,rpc,boards,spawn,task,models}=setup();
  boards.length=0;
  task.projectId="second";
  task.key="CHEC-1";
  expect((await post({action:"board",projectId,name:"Design",prefix:"DES",nonce:create.nonce})).status).toBe(400);
  expect((await post(first,false)).status).toBe(403);
  expect((await post({...first,title:""})).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  const results=await Promise.all([post(first),post(retry)]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  expect(await results.find(r=>r.ok)!.json()).toEqual({action:"create",projectId,board:"second",
    task:{key:task.key,id:task.id,status:"todo",title:task.title}});
  expect(boards).toEqual([{id:"second",name:"Checkout",prefix:"CHEC",linkedBbProjectId:projectId}]);
  expect(rpc.mock.calls.filter(([a])=>a.method.startsWith("create")).map(([a])=>a.input)).toEqual([
    {name:"Checkout",prefix:"CHEC",color:"blue",linkedBbProjectId:projectId},
    {projectId:"second",title:create.title,description:create.description,priority:"high",status:"todo"},
  ]);
  expect(spawn).not.toHaveBeenCalled();
  expect(models).not.toHaveBeenCalled();
});

it("uses a single new link but refuses an implicit choice between linked boards",async()=>{
  const {post,boards,rpc}=setup();
  boards.push({...boards[0]!,id:"extra"});
  expect((await post(first)).status).toBe(409);
  boards.pop();
  expect((await post(retry)).status).toBe(200);
  expect(rpc.mock.calls.filter(([a])=>a.method.startsWith("create")).map(([a])=>a.method)).toEqual(["createTask"]);
});

it("reuses a board linked between the initial read and the provision claim",async()=>{
  const {post,rpc}=setup();
  rpc.mockResolvedValueOnce({projects:[]});
  expect((await post(first)).status).toBe(200);
  expect(rpc.mock.calls.some(([a])=>a.method==="createProject")).toBe(false);
});

it.each([first,create])("stops if the target changes immediately before writing",async cmd=>{
  const {post,rpc}=setup();
  rpc.mockResolvedValueOnce({projects:[{id:"gone",linkedBbProjectId:projectId}]});
  expect((await post(cmd)).status).toBe(409);
  expect(rpc.mock.calls.some(([a])=>a.method.startsWith("create"))).toBe(false);
});

it("does not save on a newly created board if a second link appears",async()=>{
  const {post,rpc,boards}=setup();
  rpc.mockResolvedValueOnce({projects:[]}).mockResolvedValueOnce({projects:[]});
  expect((await post(first)).status).toBe(409);
  expect(boards).toHaveLength(2);
  expect(rpc.mock.calls.some(([a])=>a.method==="createTask")).toBe(false);
});

it("blocks another provisioning attempt after a lost board receipt, even across reloads",async()=>{
  const {post,rpc,boards,restart}=setup();
  boards.length=0;
  rpc.mockResolvedValueOnce({projects:[]}).mockResolvedValueOnce({projects:[]}).mockRejectedValueOnce(Error("lost"));
  expect((await post(first)).status).toBe(424);
  expect((await restart()(retry)).status).toBe(424);
  expect(rpc.mock.calls.filter(([a])=>a.method==="createProject")).toHaveLength(1);
  expect(rpc.mock.calls.some(([a])=>a.method==="createTask")).toBe(false);
});

it("keeps a linked board after explicit rejection and reuses it on manual retry",async()=>{
  const {post,rpc,boards,task}=setup();
  boards.length=0;
  task.projectId="second";
  task.key="CHEC-1";
  const native=rpc.getMockImplementation()!;
  rpc.mockImplementation(async args=>args.method==="createTask"?{ok:false}:native(args));
  expect((await post(first)).status).toBe(422);
  rpc.mockImplementation(native);
  expect((await post(retry)).status).toBe(200);
  expect(rpc.mock.calls.filter(([a])=>a.method==="createProject")).toHaveLength(1);
});

it.each(["throw","wrong board","closed","unlinked"])("retains unknown task claims after %s across reloads",async outcome=>{
  const {post,rpc,boards,task,restart,database}=setup();
  const native=rpc.getMockImplementation()!;
  rpc.mockImplementation(async args=>{
    if(args.method==="createTask"){
      if(outcome==="throw")throw Error("lost");
      if(outcome==="wrong board")task.projectId="other";
      if(outcome==="closed")task.status="done";
      if(outcome==="unlinked")boards[0]!.linkedBbProjectId="proj_other";
    }
    return native(args);
  });
  expect((await post(first)).status).toBe(503);
  boards[0]!.linkedBbProjectId=projectId;
  vi.useFakeTimers({toFake:["Date"]});
  vi.advanceTimersByTime(24*60*60_000);
  expect((await restart()({...retry,board})).status).toBe(412);
  expect(rpc.mock.calls.filter(([a])=>a.method==="createTask")).toHaveLength(1);
  expect(database().prepare("SELECT * FROM project_task_saves").all()).toEqual([
    {intent:expect.stringMatching(/^[a-f0-9]{64}$/),confirmed_at:null},
  ]);
});

it("creates a native To do once, with no worker or task body in the response",async()=>{
  const {post,rpc,spawn,boards}=setup();
  const result=await Promise.all([post(create),post(create)]);
  expect(result.map(r=>r.status).sort()).toEqual([200,409]);
  const success=result.find(r=>r.ok)!;
  expect(success.headers.get("Cache-Control")).toBe("no-store");
  expect(await success.json()).toEqual({action:"create",projectId,board,
    task:{id:taskId,key:"PAY-3",title:create.title,status:"todo"}});
  expect(rpc.mock.calls.filter(([a])=>a.method==="createTask").map(([a])=>a.input)).toEqual([
    {projectId:board,title:create.title,description:create.description,priority:"high",status:"todo"},
  ]);
  expect((await post(create)).status).toBe(409);
  boards[0]!.linkedBbProjectId="proj_other";
  expect((await post({...create,nonce:"c".repeat(32)})).status).toBe(409);
  expect(spawn).not.toHaveBeenCalled();
});

it("requires explicit dispatch, starts a nested worker in a managed worktree and verifies the BB Tasks link",async()=>{
  const {post,spawn,links,models,rpc}=setup();
  const receipt=await (await post(review)).json();
  expect(receipt.selection).toEqual({providerId:"parent",model:"lead",reasoningLevel:"high"});
  expect(receipt.prompt).toContain("Private notes");
  expect(receipt.base).toBe("release");
  expect(spawn).not.toHaveBeenCalled();
  expect(models).not.toHaveBeenCalled();
  const cmd=launch(receipt.token);
  const result=await post(cmd);
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({action:"launch",projectId,board,taskId,parentId,childId:"thr_worker",linked:true});
  expect(models).toHaveBeenCalledWith(expect.objectContaining({environmentId,providerId:"worker"}));
  expect(spawn).toHaveBeenCalledWith(expect.objectContaining({
    ...selection,projectId,parentThreadId:parentId,parentNotifications:"auto",visibility:"visible",
    permissionMode:"accept-edits",prompt:receipt.prompt,
    environment:{type:"host",hostId:"host_one",workspace:{type:"managed-worktree",baseBranch:{kind:"named",name:"release"}}},
  }));
  expect(links).toEqual([{threadId:"thr_worker",taskId,liveStatus:"working"}]);
  expect((await post(cmd)).status).toBe(409);
  expect(await (await post(review)).json()).toEqual({...review,existing:"thr_worker"});
  expect(spawn).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls.some(([a])=>a.method==="updateTask")).toBe(false);
});

it("rejects a server provider when a task was reviewed against a shared checkout",async()=>{
  const {post,prepare,provider,spawn}=setup();
  provider.placement="server";
  expect((await post({...await prepare(),workspace:"reuse"})).status).toBe(422);
  expect(spawn).not.toHaveBeenCalled();
});

it.each(["chat","project","branch","machine","description","status","board","parent defaults","worker","expiry"])(
  "rejects changes to %s between review and launch",async field=>{
    const {post,prepare,task,parent,env,spawn,boards,defaults,links}=setup();
    const cmd=await prepare();
    switch(field){
      case "chat":parent.canSpawnChild=false;break;
      case "project":parent.projectId="proj_wrong";break;
      case "branch":env.branchName="main";break;
      case "machine":env.hostLifecycle="removed";break;
      case "description":task.description="New instructions";break;
      case "status":task.status="done";break;
      case "board":boards[0]!.linkedBbProjectId="proj_other";break;
      case "parent defaults":defaults.mockResolvedValue({model:"another",reasoningLevel:"high"});break;
      case "worker":links.push({taskId,threadId:"thr_other",liveStatus:"starting"});break;
      case "expiry":vi.useFakeTimers({toFake:["Date"]});vi.advanceTimersByTime(300_001);break;
    }
    expect((await post(cmd)).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
  });

it.each(["unavailable","missing model","full only","server worktree","invalid effort","invalid tier"])(
  "blocks %s before BB can create a pending child",async field=>{
    const {post,prepare,spawn,provider}=setup();
    const cmd=await prepare();
    const selected={...selection,serviceTier:""};
    if(field==="unavailable")provider.available=false;
    if(field==="missing model")selected.model="old";
    if(field==="full only")provider.capabilities.permissionModes=["full"];
    if(field==="server worktree")provider.placement="server";
    if(field==="invalid effort")selected.reasoningLevel="maximum";
    if(field==="invalid tier")selected.serviceTier="fast";
    expect((await post({...cmd,selection:selected})).status).toBe(422);
    expect(spawn).not.toHaveBeenCalled();
  });

it("invalidates other panes even if BB loses the launch receipt",async()=>{
  const {post,prepare,spawn,restart}=setup();
  const first=await prepare(),second=await prepare();
  spawn.mockRejectedValueOnce(Error("lost response"));
  expect((await post(first)).status).toBe(503);
  expect((await post(second)).status).toBe(409);
  const reloaded=restart();
  expect(await (await reloaded(review)).json()).toMatchObject({...review,existing:null});
  expect((await reloaded(second)).status).toBe(409);
  expect(spawn).toHaveBeenCalledTimes(1);
});

it("keeps the child link available after an unconfirmed task attachment",async()=>{
  const {post,prepare,attach,spawn,restart,database,child,links}=setup();
  const claim=()=>database().prepare("SELECT * FROM project_task_launches").all();
  attach.mockImplementationOnce(async()=>{
    expect(claim()).toEqual([{project_id:projectId,task_id:taskId,child_id:child.id}]);
    throw Error("Attachment failed");
  });
  const response=await post(await prepare());
  expect(await response.json()).toMatchObject({childId:"thr_worker",linked:false});
  const reloaded=restart();
  expect(await (await reloaded(review)).json()).toEqual({...review,existing:child.id});
  expect(claim()).toHaveLength(1);
  child.visibility="hidden";
  expect(await (await reloaded(review)).json()).toEqual({...review,existing:null});
  child.visibility="visible";
  links.push({taskId,threadId:child.id,liveStatus:"idle"});
  expect(await (await reloaded(review)).json()).toEqual({...review,existing:child.id});
  expect(claim()).toEqual([]);
  expect(await (await restart()(review)).json()).toEqual({...review,existing:child.id});
  expect(spawn).toHaveBeenCalledTimes(1);
});

const directReview={action:"subthread-review",projectId,parentId};
function directSetup(){
  const fixture=setup();
  fixture.boards.length=0;
  fixture.provider.id=fixture.child.providerId=fixture.parent.providerId;
  const prepare=async()=>{
    const response=await fixture.post(directReview);
    expect(response.status).toBe(200);
    const receipt=await response.json();
    const command={...directReview,action:"subthread-launch",token:receipt.token,
      title:"",instructions:"Outline the handoff",workspace:"worktree",
      selection:{...selection,providerId:fixture.parent.providerId}};
    return {receipt,command};
  };
  return {...fixture,prepare};
}

it("reviews and starts a fresh visible child in a worktree without consulting BB Tasks",async()=>{
  const {post,prepare,rpc,spawn,models}=directSetup();
  const {receipt,command}=await prepare();
  expect(receipt).toMatchObject({parent:"Release plan",environmentId,base:"release",
    selection:{providerId:"parent",model:"lead"}});
  expect(spawn).not.toHaveBeenCalled();
  expect(models).not.toHaveBeenCalled();
  expect((await post(command,false)).status).toBe(403);
  expect((await post({...command,instructions:"   "})).status).toBe(400);
  expect((await post({...command,sourceSeqEnd:1})).status).toBe(400);
  expect((await post({...command,permissionMode:"full"})).status).toBe(400);
  expect((await post({...command,parentId:"thr_wrong"})).status).toBe(409);
  const response=await post(command);
  expect(await response.json()).toEqual({...directReview,action:"subthread-launch",childId:"thr_worker"});
  expect(spawn).toHaveBeenCalledExactlyOnceWith({
    projectId,parentThreadId:parentId,parentNotifications:"auto",visibility:"visible",origin:"plugin",originPluginId:"superpowers",
    environment:{type:"host",hostId:"host_one",workspace:{type:"managed-worktree",baseBranch:{kind:"named",name:"release"}}},
    providerId:"parent",model:"draft",reasoningLevel:"medium",permissionMode:"accept-edits",prompt:command.instructions,
  });
  expect((await post(command)).status).toBe(409);
  expect(rpc).not.toHaveBeenCalled();
});

it.each(["branch","provider","model availability","defaults","permission","visibility"])(
  "revalidates %s before creating a direct subthread",async field=>{
    const {post,prepare,spawn,parent,env,provider,defaults,rpc}=directSetup();
    const {command}=await prepare();
    if(field==="branch")env.branchName="other";
    if(field==="provider")parent.providerId="different";
    if(field==="model availability")provider.available=false;
    if(field==="defaults")defaults.mockResolvedValue({model:"another",reasoningLevel:"medium"});
    if(field==="permission")provider.capabilities.permissionModes=["full"];
    if(field==="visibility")parent.visibility="hidden";
    const result=await post(command);
    expect(result.status).toBe(["model availability","permission"].includes(field)?422:409);
    expect(spawn).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  },
);

it("keeps direct submission single-use through lost replies and newly opened forms",async()=>{
  const {post,prepare,spawn,rpc}=directSetup();
  const {command}=await prepare();
  spawn.mockRejectedValueOnce(Error("Synthetic lost reply"));
  const concurrent=await Promise.all([post(command),post(command)]);
  expect(concurrent.map(result=>result.status).sort()).toEqual([409,503]);
  const fresh=await prepare();
  expect((await post({...fresh.command,instructions:"  "+command.instructions+"  "})).status).toBe(412);
  expect(spawn).toHaveBeenCalledTimes(1);
  expect(rpc).not.toHaveBeenCalled();
});

it("checks the direct launch receipt and supports a named child in the parent checkout",async()=>{
  const {post,prepare,spawn,child,rpc}=directSetup();
  const {command}=await prepare();
  Object.assign(child,{environmentId,visibility:"hidden"});
  const first=await post({...command,workspace:"reuse",title:"Draft handoff"});
  expect(first.status).toBe(503);
  child.visibility="visible";
  const second=await prepare();
  const result=await post({...second.command,workspace:"reuse",title:"Draft update",instructions:"Summarize milestones"});
  expect(result.status).toBe(200);
  expect(spawn).toHaveBeenLastCalledWith(expect.objectContaining({
    title:"Draft update",prompt:"Summarize milestones",environment:{type:"reuse",environmentId},
  }));
  expect(rpc).not.toHaveBeenCalled();
});

it("uses the project default for a parent without a checkout",async()=>{
  const {post,prepare,spawn,parent,child,provider}=directSetup();
  Object.assign(parent,{environmentId:null});
  Object.assign(child,{environmentId:null});
  provider.placement="server";
  const {receipt,command}=await prepare();
  expect(receipt).toMatchObject({base:null,environmentId:null});
  const result=await post({...command,workspace:"reuse"});
  expect(result.status).toBe(200);
  expect(spawn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({environment:{type:"project-default"}}));
});

it("forwards the picker default without requiring it in the model's tier list",async()=>{
  const taskLaunch=setup();
  const taskCommand=await taskLaunch.prepare();
  expect((await taskLaunch.post({...taskCommand,selection:{...selection,serviceTier:"default"}})).status).toBe(200);
  expect(taskLaunch.spawn).toHaveBeenCalledWith(expect.objectContaining({serviceTier:"default"}));

  const directLaunch=directSetup();
  const {command}=await directLaunch.prepare();
  expect((await directLaunch.post({...command,selection:{...command.selection,serviceTier:"default"}})).status).toBe(200);
  expect(directLaunch.spawn).toHaveBeenCalledWith(expect.objectContaining({serviceTier:"default"}));
});

it("forwards a non-default tier only when the model offers it",async()=>{
  const {post,prepare,model,spawn}=directSetup();
  const {command}=await prepare();
  expect((await post({...command,selection:{...command.selection,serviceTier:"fast"}})).status).toBe(422);
  expect(spawn).not.toHaveBeenCalled();
  model.supportedServiceTiers.push({id:"fast"});
  const next=await prepare();
  expect((await post({...next.command,selection:{...next.command.selection,serviceTier:"fast"}})).status).toBe(200);
  expect(spawn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({serviceTier:"fast"}));
});

it("expires only confirmed direct submissions after ten minutes",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  const {post,prepare,spawn,database}=directSetup();
  const {command}=await prepare();
  const uncertain={...command,title:"Uncertain"};
  spawn.mockRejectedValueOnce(Error("Lost reply"));
  expect((await post(uncertain)).status).toBe(503);
  const confirmed=await prepare();
  expect((await post(confirmed.command)).status).toBe(200);
  expect(database().prepare("SELECT child_id, confirmed_at FROM project_subthread_attempts WHERE state='confirmed'").all())
    .toEqual([{child_id:"thr_worker",confirmed_at:Date.now()}]);
  vi.advanceTimersByTime(599_999);
  expect(await (await post((await prepare()).command)).json()).toMatchObject({childId:"thr_worker",existing:true});
  vi.advanceTimersByTime(1);
  expect((await post((await prepare()).command)).status).toBe(200);
  expect((await post({...((await prepare()).command),title:uncertain.title})).status).toBe(412);
  expect(spawn).toHaveBeenCalledTimes(3);
});

const release=(token:string)=>({...review,action:"release",token,confirmed:true});
const worker={id:"thr_unconfirmed",projectId,parentThreadId:parentId,archivedAt:null,
  originPluginId:"superpowers",status:"idle",runtime:{displayStatus:"idle"},queuedWork:"none",
  hasPendingInteraction:false,activity:{activeBackgroundAgentCount:0}};

it("requires a fresh explicit release and a separate reviewed task launch after refusal",async()=>{
  const {post,prepare,spawn,restart}=setup();
  const old=await prepare();
  spawn.mockRejectedValueOnce(Error("Missing spawn reply"));
  expect((await post(old)).status).toBe(503);
  const fresh=restart();
  const first=await (await fresh(review)).json();
  const second=await (await fresh(review)).json();
  expect(second.releaseToken).toMatch(/^[a-f0-9]{32}$/);
  expect((await fresh(release(first.releaseToken))).status).toBe(409);
  expect((await fresh(release(second.releaseToken),false)).status).toBe(403);
  expect((await fresh({...release(second.releaseToken),confirmed:false})).status).toBe(400);
  const responses=await Promise.all([fresh(release(second.releaseToken)),fresh(release(second.releaseToken))]);
  expect(responses.map(result=>result.status).sort()).toEqual([200,409]);
  expect(spawn).toHaveBeenCalledTimes(1);
  expect((await post(old)).status).toBe(409);
  const next=await (await fresh(review)).json();
  expect(next.token).toMatch(/^[a-f0-9]{32}$/);
  expect(spawn).toHaveBeenCalledTimes(1);
  expect((await fresh(launch(next.token))).status).toBe(200);
  expect(spawn).toHaveBeenCalledTimes(2);
});

it.each(["binding","worker","task change","expiry"])("refuses release when %s changes after review",async reason=>{
  const {post,prepare,spawn,links,knownWorkers,task}=setup();
  spawn.mockRejectedValueOnce(Error("Missing spawn reply"));
  await post(await prepare());
  const {releaseToken}=await (await post(review)).json();
  expect(releaseToken).toBeTruthy();
  if(reason==="binding")links.push({taskId,threadId:"thr_existing",liveStatus:"idle"});
  if(reason==="worker")knownWorkers.push({...worker,archivedAt:1});
  if(reason==="task change")task.description="Changed scope";
  if(reason==="expiry"){vi.useFakeTimers({toFake:["Date"]});vi.advanceTimersByTime(300_001);}
  expect((await post(release(releaseToken))).status).toBe(409);
  expect(spawn).toHaveBeenCalledTimes(1);
});

it("withholds recovery for active workers, incomplete inventories and ongoing launches across reload",async()=>{
  const {post,prepare,spawn,restart,knownWorkers,list}=setup();
  knownWorkers.push({...worker});
  let reject:(error:Error)=>void=()=>{};
  spawn.mockImplementationOnce(()=>new Promise((_,fail)=>{reject=fail;}));
  const pending=post(await prepare());
  await vi.waitFor(()=>expect(spawn).toHaveBeenCalledTimes(1));
  expect((await post(review)).status).toBe(409);
  const fresh=restart();
  const active=await (await fresh(review)).json();
  expect(active).toEqual({...review,existing:null});
  reject(Error("Missing spawn reply"));
  expect((await pending).status).toBe(503);
  knownWorkers[0]!.status="active";
  expect(await (await fresh(review)).json()).toEqual({...review,existing:null});
  list.mockRejectedValueOnce(Error("Cannot check workers"));
  knownWorkers[0]!.status="idle";
  expect(await (await fresh(review)).json()).toEqual({...review,existing:null});
  expect((await (await fresh(review)).json()).releaseToken).toBeTruthy();
});

it("checks again if a delayed worker appears after release and before a fresh start",async()=>{
  const {post,prepare,spawn,knownWorkers}=setup();
  spawn.mockRejectedValueOnce(Error("Missing spawn reply"));
  await post(await prepare());
  const {releaseToken}=await (await post(review)).json();
  expect((await post(release(releaseToken))).status).toBe(200);
  const next=await prepare();
  knownWorkers.push({...worker,parentThreadId:"thr_moved"});
  expect((await post(next)).status).toBe(409);
  expect(spawn).toHaveBeenCalledTimes(1);
});

it("allows a visible nested parent only for direct work with BB child permission",async()=>{
  const {parent,post,prepare,spawn}=directSetup();
  Object.assign(parent,{parentThreadId:"thr_top"});
  expect((await post((await prepare()).command)).status).toBe(200);
  expect(spawn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({parentThreadId:parentId}));
  const assigned=setup();
  Object.assign(assigned.parent,{parentThreadId:"thr_top"});
  expect((await assigned.post(review)).status).toBe(409);
  expect(assigned.spawn).not.toHaveBeenCalled();
});

it.each([{canSpawnChild:false},{canSpawnChild:undefined},{visibility:"hidden"},{lifecycleOwnerThreadId:"thr_owner"},
  {projectId:"proj_elsewhere"},{parentThreadId:"thr_moved"}])("rechecks nested parent eligibility and ancestry at launch %o",async patch=>{
  const {parent,post,prepare,spawn}=directSetup();
  Object.assign(parent,{parentThreadId:"thr_top"});
  const {command}=await prepare();
  Object.assign(parent,patch);
  expect((await post(command)).status).toBe(409);
  expect(spawn).not.toHaveBeenCalled();
});

it("refuses to provision after the project changes and releases the unstarted claim",async()=>{
  const {getProject,project,boards,post,rpc}=setup();
  boards.length=0;
  getProject.mockResolvedValueOnce(project).mockResolvedValueOnce({...project,id:"proj_other"});
  expect((await post(first)).status).toBe(409);
  expect(rpc.mock.calls.some(([a])=>a.method.startsWith("create"))).toBe(false);
});

it("avoids a prefix collision without reusing an unrelated board",async()=>{
  const {post,boards,project,rpc}=setup();
  project.name="123";
  boards[0]!.linkedBbProjectId="proj_other";
  boards[0]!.prefix="TASK";
  const native=rpc.getMockImplementation()!;
  rpc.mockImplementation(async args=>args.method==="createTask"?{ok:false}:native(args));
  expect((await post(first)).status).toBe(422);
  expect(boards[1]).toMatchObject({prefix:expect.stringMatching(/^TASK[A-F0-9]{6}$/),linkedBbProjectId:projectId});
  expect(rpc.mock.calls.find(([a])=>a.method==="createTask")![0].input.projectId).toBe("second");
});

it("rejects duplicate native ids even when only one link points here",async()=>{
  const {post,boards,rpc}=setup();
  boards.push({...boards[0]!,linkedBbProjectId:"proj_other"});
  expect((await post(create)).status).toBe(409);
  expect(rpc.mock.calls.some(([a])=>a.method.startsWith("create"))).toBe(false);
});

it("deduplicates concurrent saves across plugin instances and newly opened forms",async()=>{
  const {post,restart,rpc}=setup();
  const other=restart();
  const results=await Promise.all([post(first),other({...retry,board})]);
  expect(results.map(r=>r.status).sort()).toEqual([200,412]);
  expect((await restart()({...first,nonce:"c".repeat(32)})).status).toBe(412);
  expect(rpc.mock.calls.filter(([a])=>a.method==="createTask")).toHaveLength(1);
});

it.each(["invalid_input","conflict","plugin_not_running","explicit"] as const)("releases a definitive board refusal (%s) for a manual retry",async code=>{
  const {boards,task,post,rpc,restart}=setup();
  boards.length=0;
  task.projectId="second";task.key="CHEC-1";
  const native=rpc.getMockImplementation()!;
  rpc.mockImplementation(async args=>{
    if(args.method!=="createProject")return native(args);
    if(code==="explicit")return args.outputSchema.parse({ok:false});
    throw new RpcError({code,message:"Refused"});
  });
  expect((await post(first)).status).toBe(406);
  expect(rpc.mock.calls.some(([a])=>a.method==="createTask")).toBe(false);
  rpc.mockImplementation(native);
  expect((await restart()(retry)).status).toBe(200);
  expect(boards).toHaveLength(1);
});

it.each(["transport_error","invalid_output","handler_error"] as const)("never re-provisions after %s, but accepts a manual link",async code=>{
  const {boards,post,rpc,restart}=setup();
  const saved=boards.pop()!;
  rpc.mockResolvedValueOnce({projects:[]}).mockResolvedValueOnce({projects:[]})
    .mockRejectedValueOnce(new RpcError({code,message:"Unknown"}));
  expect((await post(first)).status).toBe(424);
  const fresh=restart();
  expect((await fresh(retry)).status).toBe(424);
  boards.push(saved);
  expect((await fresh({...create,nonce:"c".repeat(32)})).status).toBe(200);
  expect(rpc.mock.calls.filter(([a])=>a.method==="createProject")).toHaveLength(1);
});

it.each(["invalid_input","invalid_output","transport_error"] as const)("distinguishes task refusal from uncertain %s",async code=>{
  const {boards,post,rpc,restart}=setup();
  rpc.mockResolvedValueOnce({projects:boards}).mockResolvedValueOnce({projects:boards})
    .mockRejectedValueOnce(new RpcError({code,message:"No details"}));
  const definitive=code==="invalid_input";
  expect((await post(first)).status).toBe(definitive?422:503);
  expect((await restart()(retry)).status).toBe(definitive?200:412);
  expect(rpc.mock.calls.filter(([a])=>a.method==="createTask")).toHaveLength(definitive?2:1);
});

it("offers only owner review after an interrupted process, never automatic release",async()=>{
  const {post,prepare,spawn,restart,database}=setup();
  spawn.mockRejectedValueOnce(Error("No receipt"));
  await post(await prepare());
  database().prepare("UPDATE project_task_attempts SET id=?, state='pending'").run("previous-boot");
  const fresh=restart();
  expect((await fresh(review,false)).status).toBe(403);
  const receipt=await (await fresh(review)).json();
  expect(receipt.releaseToken).toBeTruthy();
  expect(receipt.token).toBeUndefined();
  expect(spawn).toHaveBeenCalledTimes(1);
  expect(database().prepare("SELECT state FROM project_task_attempts").get()).toEqual({state:"unconfirmed"});
});

it.each([{providerId:"other"},{projectId:"proj_foreign"},{visibility:"hidden"},{parentThreadId:"thr_other"},
  {environmentId:null},{environmentId}])("retains an unexpected child without attaching or retrying %o",async patch=>{
  const {post,prepare,spawn,restart,child,database,attach}=setup();
  Object.assign(child,patch);
  expect((await post(await prepare())).status).toBe(503);
  expect(database().prepare("SELECT child_id FROM project_task_launches").get()).toEqual({child_id:child.id});
  expect(database().prepare("SELECT state FROM project_task_attempts").get()).toEqual({state:"unconfirmed"});
  const receipt=await (await restart()(review)).json();
  expect(receipt.releaseToken).toBeUndefined();
  expect(receipt.token).toBeUndefined();
  expect(receipt.existing).toBe(child.visibility==="visible" && child.projectId===projectId && child.parentThreadId===parentId?child.id:null);
  expect(attach).not.toHaveBeenCalled();
  expect(spawn).toHaveBeenCalledTimes(1);
});

it.each([{status:"pending"},{runtime:{displayStatus:"provisioning"}},{queuedMessageCount:1}])(
  "handles a queued child without an environment and never ages out its ID %o",async patch=>{
    vi.useFakeTimers({toFake:["Date"]});
    const {post,prepare,child,spawn,restart,attach}=setup();
    Object.assign(child,{environmentId:null},patch);
    expect(await (await post(await prepare())).json()).toMatchObject({childId:child.id,linked:false,pending:true});
    vi.advanceTimersByTime(86_400_000);
    expect(await (await restart()(review)).json()).toEqual({...review,existing:child.id});
    expect(attach).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenCalledTimes(1);
  });

it("opens a provisioning direct child without expiring the uncertain launch",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  const {post,prepare,child,spawn,database}=directSetup();
  Object.assign(child,{environmentId:null,status:"pending",runtime:{displayStatus:"provisioning"}});
  expect(await (await post((await prepare()).command)).json()).toMatchObject({childId:child.id});
  vi.advanceTimersByTime(86_400_000);
  expect((await post((await prepare()).command)).status).toBe(412);
  expect(database().prepare("SELECT child_id FROM project_subthread_attempts WHERE state='pending'").get()).toEqual({child_id:child.id});
  expect(spawn).toHaveBeenCalledTimes(1);
});

async function failedLaunch(){
  const fixture=setup();
  const {post,prepare,child,knownWorkers}=fixture;
  Object.assign(child,{environmentId:null,status:"error",runtime:{displayStatus:"error",failure:"provisioning"},
    failedTurn:null,originPluginId:"superpowers",queuedMessageCount:0,activeBackgroundAgentCount:0});
  expect((await post(await prepare())).status).toBe(503);
  knownWorkers.push({...worker,...child,status:"error",runtime:{displayStatus:"error"}});
  return fixture;
}

it("permits explicit release only for a verified failed start and rechecks it before replacement",async()=>{
  const {child,restart,spawn,attach,knownWorkers}=await failedLaunch();
  const fresh=restart();
  const result=await (await fresh(review)).json();
  expect(result).toMatchObject({existing:child.id,failed:true,releaseToken:expect.any(String)});
  expect((await fresh(release(result.releaseToken))).status).toBe(200);
  const reviewed=await (await fresh(review)).json();
  expect(reviewed.token).toBeTruthy();
  knownWorkers[0]!.queuedWork="waiting";
  expect((await fresh(launch(reviewed.token))).status).toBe(409);
  expect(attach).not.toHaveBeenCalled();
  expect(spawn).toHaveBeenCalledTimes(1);
  knownWorkers[0]!.queuedWork="none";
  const next=await (await fresh(review)).json();
  spawn.mockResolvedValueOnce({...child,id:"thr_new",environmentId:"env_new",status:"active",runtime:{displayStatus:"active",failure:null}});
  expect((await fresh(launch(next.token))).status).toBe(200);
  expect(attach).toHaveBeenCalledExactlyOnceWith({taskId,threadId:"thr_new"});
});

it.each([{queuedMessageCount:1},{activeBackgroundAgentCount:1},{failedTurn:{inputAccepted:true,retryQueued:false}},
  {failedTurn:{inputAccepted:false,retryQueued:true}},{runtime:{displayStatus:"error",failure:null}},
  {originPluginId:"foreign"}])("withholds release for uncertain or active failure %o",async patch=>{
  const {child,post}=await failedLaunch();
  Object.assign(child,patch);
  expect(await (await post(review)).json()).toEqual({...review,existing:child.id});
});

it("walks live and archived offsets and catches queued work on the last page",async()=>{
  const {post,prepare,spawn,list,knownWorkers}=setup();
  for(let i=0;i<302;i++)knownWorkers.push({...worker,id:"thr_"+i,archivedAt:i<151?null:1});
  spawn.mockRejectedValueOnce(Error("lost"));
  await post(await prepare());
  expect(list.mock.calls.map(([a])=>[a.archived,a.offset])).toEqual([[false,0],[false,150],[true,0],[true,150]]);
  knownWorkers[301]!.queuedWork="waiting";
  expect(await (await post(review)).json()).toEqual({...review,existing:null});
  knownWorkers[301]!.queuedWork="none";
  expect((await (await post(review)).json()).releaseToken).toBeTruthy();
});

it("fails closed on a repeated inventory page and a truncated inventory",async()=>{
  const {post,prepare,spawn,list,knownWorkers}=setup();
  spawn.mockRejectedValueOnce(Error("lost"));
  await post(await prepare());
  for(let i=0;i<1500;i++)knownWorkers.push({...worker,id:"thr_"+i,parentThreadId:"thr_other",originPluginId:"other"});
  list.mockClear();
  expect(await (await post(review)).json()).toEqual({...review,existing:null});
  expect(list).toHaveBeenCalledTimes(10);
  list.mockClear();
  list.mockImplementation(async()=>knownWorkers.slice(0,150));
  expect(await (await post(review)).json()).toEqual({...review,existing:null});
  expect(list).toHaveBeenCalledTimes(2);
});

it("never releases a previously started worker on the evidence of a later failed turn",async()=>{
  const {post,prepare,child,attach,knownWorkers}=setup();
  attach.mockRejectedValueOnce(Error("Lost link"));
  Object.assign(child,{status:"active",originPluginId:"superpowers"});
  expect((await post(await prepare())).status).toBe(200);
  Object.assign(child,{status:"error",runtime:{displayStatus:"error"},activeBackgroundAgentCount:0,queuedMessageCount:0,
    failedTurn:{inputAccepted:false,retryQueued:false,turnRequestId:"another"}});
  knownWorkers.push({...worker,...child,status:"error",runtime:{displayStatus:"error"}});
  expect(await (await post(review)).json()).toEqual({...review,existing:child.id});
});

it("rechecks a task changed during worker pagination before spawning",async()=>{
  const {post,prepare,task,list,spawn}=setup();
  const command=await prepare();
  list.mockImplementationOnce(async()=>{
    task.description="Updated";
    return [];
  });
  expect((await post(command)).status).toBe(409);
  expect(spawn).not.toHaveBeenCalled();
});

it("binds a refused first turn to the exact request before allowing release",async()=>{
  const {child,post,prepare,knownWorkers}=setup();
  const turn={inputAccepted:false,retryQueued:false,turnRequestId:"initial"};
  Object.assign(child,{status:"error",runtime:{displayStatus:"error",failure:null},activeBackgroundAgentCount:0,
    queuedMessageCount:0,originPluginId:"superpowers",failedTurn:turn});
  expect((await post(await prepare())).status).toBe(503);
  knownWorkers.push({...worker,...child,status:"error",runtime:{displayStatus:"error"}});
  const {releaseToken}=await (await post(review)).json();
  expect(releaseToken).toBeTruthy();
  turn.turnRequestId="another";
  expect((await post(release(releaseToken))).status).toBe(409);
  expect(await (await post(review)).json()).toEqual({...review,existing:child.id});
});

const otherSelection={providerId:"other_worker",model:"other_model",reasoningLevel:"medium",serviceTier:"default"};
function crossProviderSetup(){
  const fixture=directSetup();
  const alternate={...fixture.provider,id:otherSelection.providerId};
  const alternateModel={...fixture.model,id:otherSelection.model,model:otherSelection.model,routeProviderId:alternate.id};
  fixture.models.mockResolvedValue({providers:[fixture.provider,alternate],models:[alternateModel]});
  fixture.child.providerId=alternate.id;
  return {...fixture,alternate,alternateModel};
}

it.each(["reuse","worktree"] as const)("starts only the explicitly selected provider in a reviewed %s",async workspace=>{
  const {post,prepare,models,spawn,child,parent}=crossProviderSetup();
  const {command,receipt}=await prepare();
  expect(receipt.selection).toEqual({providerId:parent.providerId,model:"lead",reasoningLevel:"high"});
  expect(models).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
  const launch={...command,workspace,selection:otherSelection};
  if(workspace==="reuse")child.environmentId=environmentId;
  expect(await (await post(launch)).json()).toMatchObject({childId:child.id});
  expect(models).toHaveBeenCalledExactlyOnceWith({
    environmentId,providerId:otherSelection.providerId,preferCached:false,signal:expect.any(AbortSignal),
  });
  expect(spawn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    ...otherSelection,parentThreadId:parent.id,projectId,parentNotifications:"auto",permissionMode:"accept-edits",
    environment:workspace==="reuse"?{type:"reuse",environmentId}:
      {type:"host",hostId:"host_one",workspace:{type:"managed-worktree",baseBranch:{kind:"named",name:"release"}}},
  }));
  expect((await post(launch)).status).toBe(409);
  expect((await prepare()).receipt.selection).toEqual(receipt.selection);
});

it.each(["provider unavailable","server placement","wrong route","missing model","unknown effort","unsupported tier","permission"] as const)(
  "rejects cross-provider %s before attempting to spawn",async change=>{
    const {post,prepare,spawn,alternate,alternateModel}=crossProviderSetup();
    const {command}=await prepare();
    const selected={...otherSelection};
    if(change==="provider unavailable")alternate.available=false;
    if(change==="server placement")alternate.placement="server";
    if(change==="wrong route")alternateModel.routeProviderId="unrelated";
    if(change==="missing model")selected.model="removed_model";
    if(change==="unknown effort"){
      alternateModel.reasoningDiscovery="unknown";
      selected.reasoningLevel="unlisted";
    }
    if(change==="unsupported tier")selected.serviceTier="extra";
    if(change==="permission")alternate.capabilities={permissionModes:["full"]};
    expect((await post({...command,workspace:"reuse",selection:selected})).status).toBe(422);
    expect(spawn).not.toHaveBeenCalled();
  },
);

it.each(["environment","environment identity","host","source","eligibility","expiry"] as const)(
  "rejects a changed %s before launching with another provider",async change=>{
    const {post,prepare,spawn,env,parent,project}=crossProviderSetup();
    vi.useFakeTimers({toFake:["Date"]});
    const {command}=await prepare();
    if(change==="environment")Object.assign(parent,{environmentId:null});
    if(change==="environment identity")env.id="env_unexpected";
    if(change==="host")env.hostLifecycle="removed";
    if(change==="source")project.sources[0]!.path="/changed";
    if(change==="eligibility")parent.canSpawnChild=false;
    if(change==="expiry")vi.advanceTimersByTime(300_001);
    expect((await post({...command,selection:otherSelection})).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
  },
);

it("limits hostless direct launches to the reviewed parent provider",async()=>{
  const {post,prepare,parent,models,spawn}=crossProviderSetup();
  Object.assign(parent,{environmentId:null});
  const {command}=await prepare();
  expect((await post({...command,workspace:"reuse",selection:otherSelection})).status).toBe(409);
  expect(models).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
});

it("rechecks parent eligibility after resolving a different provider’s model",async()=>{
  const {post,prepare,models,parent,spawn}=crossProviderSetup();
  const {command}=await prepare();
  const catalog=await models();
  models.mockImplementationOnce(async()=>{
    parent.canSpawnChild=false;
    return catalog;
  });
  expect((await post({...command,selection:otherSelection})).status).toBe(409);
  expect(spawn).not.toHaveBeenCalled();
});

it("accepts a deliberate same-brief provider switch only after confirming the first child",async()=>{
  const {child,prepare,post,spawn,models,alternate,alternateModel,getThread,restart}=crossProviderSetup();
  const first={...child,id:"thr_first",providerId:"parent"};
  const fetchThread=getThread.getMockImplementation()!;
  getThread.mockImplementation(async args=>args.threadId===first.id?first:fetchThread(args));
  const {command}=await prepare();
  models.mockResolvedValueOnce({providers:[{...alternate,id:"parent"}],models:[{...alternateModel,
    model:command.selection.model,id:command.selection.model,routeProviderId:"parent"}]});
  spawn.mockResolvedValueOnce(first);
  expect(await (await post(command)).json()).toMatchObject({childId:first.id});
  const fresh=restart();
  const token=(await (await fresh(directReview)).json()).token;
  const other={...command,token,selection:otherSelection};
  expect(await (await fresh(other)).json()).toMatchObject({childId:child.id});
  expect(spawn).toHaveBeenCalledTimes(2);
  const retry=(await (await fresh(directReview)).json()).token;
  expect(await (await fresh({...other,token:retry})).json()).toMatchObject({childId:child.id,existing:true});
  expect(spawn).toHaveBeenCalledTimes(2);
});

it("recovers a pending worker from a new registration without launching a replacement",async()=>{
  const {child,prepare,post,spawn,restart}=crossProviderSetup();
  Object.assign(child,{environmentId:null,status:"pending",runtime:{displayStatus:"provisioning",failure:null}});
  const launch={...(await prepare()).command,selection:otherSelection};
  expect(await (await post(launch)).json()).toMatchObject({childId:child.id,pending:true});
  const fresh=restart();
  const retry=async()=>({...launch,token:(await (await fresh(directReview)).json()).token});
  expect((await fresh(await retry())).status).toBe(412);
  Object.assign(child,{environmentId:"env_new",status:"active",runtime:{displayStatus:"active",failure:null}});
  expect(await (await fresh(await retry())).json()).toMatchObject({childId:child.id,existing:true});
  expect(spawn).toHaveBeenCalledTimes(1);
});

it.each(["queued","provider","project","parent","checkout","visibility","parent checkout","unreadable"] as const)(
  "blocks second launches if the preceding child is %s",async change=>{
    const {child,prepare,post,spawn,models,alternate,alternateModel,getThread,getEnvironment,env}=crossProviderSetup();
    const first={...child,id:"thr_first",providerId:"parent"};
    const fetchThread=getThread.getMockImplementation()!;
    getThread.mockImplementation(async args=>{
      if(args.threadId!==first.id)return fetchThread(args);
      if(change==="unreadable")throw Error("Missing child");
      return first;
    });
    const {command}=await prepare();
    models.mockResolvedValueOnce({providers:[{...alternate,id:"parent"}],models:[{...alternateModel,
      model:command.selection.model,id:command.selection.model,routeProviderId:"parent"}]});
    spawn.mockResolvedValueOnce(first);
    expect((await post(command)).status).toBe(200);
    if(change==="queued")first.queuedMessageCount=1;
    if(change==="provider")first.providerId="unknown";
    if(change==="project")first.projectId="proj_other";
    if(change==="parent")first.parentThreadId="thr_other";
    if(change==="checkout")getEnvironment.mockImplementation(async({environmentId:id})=>id===environmentId?env:
      {...env,id,path:"/other",isWorktree:true,managed:true,hostId:"host_other"});
    if(change==="visibility")first.visibility="hidden";
    if(change==="parent checkout")env.branchName="moved";
    const retry=await prepare();
    const response=await post({...retry.command,selection:otherSelection});
    expect(response.status).toBe(412);
    expect(await response.text()).toBe("");
    expect(spawn).toHaveBeenCalledTimes(1);
  },
);

it("retires expired receipts across different briefs while preserving unresolved launches",async()=>{
  const {prepare,post,database,child}=directSetup();
  vi.useFakeTimers({toFake:["Date"]});
  const submit=async(title:string)=>post({...(await prepare()).command,title});
  expect((await submit("First")).status).toBe(200);
  const db=database();
  Object.assign(child,{id:"thr_pending",status:"pending",runtime:{displayStatus:"provisioning"}});
  expect((await submit("Pending")).status).toBe(200);
  db.prepare("INSERT INTO project_subthread_launches VALUES (?)").run("legacy-unconfirmed");
  vi.advanceTimersByTime(601_000);
  Object.assign(child,{id:"thr_third",status:"active",runtime:{displayStatus:"active"}});
  expect((await submit("Third")).status).toBe(200);
  expect(db.prepare("SELECT child_id FROM project_subthread_attempts ORDER BY child_id").all()).toEqual([
    {child_id:"thr_pending"},{child_id:"thr_third"},
  ]);
  expect(db.prepare("SELECT COUNT(*) AS n FROM project_subthread_launches").get()).toEqual({n:3});
  expect((await submit("Pending")).status).toBe(412);
});

it("preserves legacy locks and honors expired legacy confirmations",async()=>{
  const {prepare,post,spawn,database}=directSetup();
  vi.useFakeTimers({toFake:["Date"]});
  const db=database();
  let command=(await prepare()).command;
  const {createHash}=await import("node:crypto");
  const intent=createHash("sha256").update(JSON.stringify([command.projectId,command.parentId,command.title,command.instructions])).digest("hex");
  db.exec(`CREATE TABLE project_subthread_launches (intent TEXT PRIMARY KEY);
    CREATE TABLE project_subthread_receipts (intent TEXT PRIMARY KEY, child_id TEXT, confirmed_at INTEGER)`);
  db.prepare("INSERT INTO project_subthread_launches VALUES (?)").run(intent);
  expect((await post(command)).status).toBe(412);
  db.prepare("INSERT INTO project_subthread_receipts VALUES (?,?,?)").run(intent,"thr_legacy",Date.now());
  command=(await prepare()).command;
  expect((await post(command)).status).toBe(412);
  vi.advanceTimersByTime(600_000);
  expect((await post((await prepare()).command)).status).toBe(200);
  expect(spawn).toHaveBeenCalledTimes(1);
});

it("blocks concurrent same-brief launches across registrations and after losing the receipt",async()=>{
  const {post,prepare,spawn,restart}=crossProviderSetup();
  const fresh=restart();
  const token=(await (await fresh(directReview)).json()).token;
  const original={...(await prepare()).command,selection:otherSelection};
  let reject:(error:Error)=>void=()=>{};
  spawn.mockImplementationOnce(()=>new Promise((_,fail)=>{reject=fail;}));
  const launching=post(original);
  await vi.waitFor(()=>expect(spawn).toHaveBeenCalledTimes(1));
  expect((await fresh({...original,token})).status).toBe(412);
  reject(Error("Lost receipt"));
  expect((await launching).status).toBe(503);
  expect((await post({...(await prepare()).command,selection:otherSelection})).status).toBe(412);
  expect(spawn).toHaveBeenCalledTimes(1);
});

it.each(["supported","unknown effort","placement","permission"] as const)(
  "revalidates %s for a task assigned to a different provider",async result=>{
    const {post,prepare,provider,models,model,spawn,child}=setup();
    child.environmentId=environmentId;
    const cmd=await prepare();
    model.reasoningDiscovery="unknown";
    provider.placement=result==="placement"?"server":"host";
    if(result==="permission")provider.capabilities.permissionModes=["full"];
    const picked={...selection,reasoningLevel:result==="unknown effort"?"unverified":selection.reasoningLevel};
    const response=await post({...cmd,workspace:"reuse",selection:picked});
    expect(models).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({environmentId,providerId:picked.providerId,preferCached:false}));
    expect(response.status).toBe(result==="supported"?200:422);
    expect(spawn).toHaveBeenCalledTimes(result==="supported"?1:0);
  },
);

it("returns the pending worker before allowing a reviewed switch on a later request",async()=>{
  const {child,prepare,post,spawn,models,alternate,alternateModel,getThread}=crossProviderSetup();
  const first={...child,id:"thr_first",providerId:"parent",environmentId:"env_first",status:"starting",
    runtime:{displayStatus:"starting",failure:null}};
  const fetchThread=getThread.getMockImplementation()!;
  getThread.mockImplementation(async args=>args.threadId===first.id?first:fetchThread(args));
  const {command}=await prepare();
  models.mockResolvedValueOnce({providers:[{...alternate,id:"parent"}],models:[{...alternateModel,
    model:command.selection.model,id:command.selection.model,routeProviderId:"parent"}]});
  spawn.mockResolvedValueOnce(first);
  expect(await (await post(command)).json()).toMatchObject({childId:first.id,pending:true});
  const switchProvider=async()=>post({...(await prepare()).command,selection:otherSelection});
  expect(await (await switchProvider()).json()).toMatchObject({childId:first.id,pending:true,existing:true});
  Object.assign(first,{status:"active",runtime:{displayStatus:"active",failure:null}});
  expect(await (await switchProvider()).json()).toMatchObject({childId:first.id,existing:true});
  expect(spawn).toHaveBeenCalledTimes(1);
  expect(await (await switchProvider()).json()).toMatchObject({childId:child.id});
  expect(spawn).toHaveBeenCalledTimes(2);
});
