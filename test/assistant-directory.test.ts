import { afterEach, expect, it, vi } from "vitest";
import {
  createFakePluginHost, makePluginAgentConfigurationContext as config, makeThreadResponse as thread,
} from "@get-bb/plugin-sdk/testing";
import { initialRules, DIRECTORY_TOOL, type AssistantRules } from "../lib/assistant-rules";
import { savedRules } from "../lib/assistant-contract";
import { purposeKey } from "../lib/project-purpose";
import plugin from "../server";

const bot = "thr_guide", project = "proj_blue", other = "proj_green";
const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => { for (const close of cleanup.splice(0)) await close(); });
function sample(id: string, projectId = project) {
  return thread({id,projectId,title:"Launch " + id, providerId:"test",visibility:"visible",parentThreadId:null,
    sourceThreadId:null, originKind:null, lifecycleOwnerThreadId:null,archivedAt:null,deletedAt:null});
}

async function boot(projects:{id:string;name:string}[] = []) {
  const rows = [sample(bot),sample("thr_a"),sample("thr_b",other)];
  let afterList: (() => Promise<void>) | undefined;
  const list = vi.fn(async ({threadIds, limit, offset=0}: {threadIds?:string[],limit:number,offset?:number}) => {
    if (threadIds) return rows.filter(row => threadIds.includes(row.id));
    const page=rows.slice(offset,offset+limit);
    await afterList?.();
    return page;
  });
  const plugins=vi.fn();
  const projectList=vi.fn(async()=>projects);
  const projectGet=vi.fn(async({projectId}:{projectId:string})=>projects.find(p=>p.id===projectId));
  const {bb,harness:h}=createFakePluginHost({pluginId:"superpowers", agentSkillIds:["media-studio"],
    settings:{assistantThreadId:bot},sdk:{threads:{list:list as never},plugins:{callRpc:plugins},
      projects:{get:projectGet,list:projectList} as never}});
  cleanup.push(()=>h.dispose());
  await plugin(bb);
  const save=(directory:AssistantRules["directory"], revision=0, extras:Partial<AssistantRules>={}) =>
    h.callRpc("assistant_rules_set",{threadId:bot,revision,rules:{...initialRules(),enabled:true,directory,...extras}});
  const configure=(id=bot,parentThreadId:string|null=null) => h.resolveAgentConfiguration(
    config({thread:{id,parentThreadId,sourceThreadId:null},project:{id:project}}));
  const search=(input:Record<string,unknown>={},threadId=bot,projectId=project) =>
    h.callAgentTool(DIRECTORY_TOOL,input,{threadId,projectId}).then(String);
  return {rows,list,plugins,h,save,configure,search,kv:bb.storage.kv,projectGet,projectList,
    delay:(fn:()=>Promise<void>)=>{afterList=fn;}};
}
it("keeps existing settings private by default and never runs a directory scan during configuration",async()=>{
  const {directory:_,...legacy}=initialRules();
  expect(savedRules.parse({threadId:bot,revision:1,rules:legacy}).rules.directory).toBe("selected");
  const b=await boot();
  await b.save("selected");
  expect((await b.configure()).tools).toEqual([]);
  expect(await b.search()).toContain("unavailable");
  await b.save("all",1);
  b.list.mockClear();
  expect((await b.configure()).instructions).toContain(DIRECTORY_TOOL);
  expect((await b.configure(bot,"thr_owner")).tools).toEqual([]);
  expect((await b.configure("thr_a")).tools).toEqual([]);
  expect(b.list).not.toHaveBeenCalled();
});
it("limits discovery to the project until opted in and never reads a message fallback or saved recap",async()=>{
  const b=await boot();
  b.rows.push(...["hidden","archived","deleted","owned"].map(id=>sample("thr_"+id)));
  Object.assign(b.rows[3]!,{visibility:"hidden"});
  Object.assign(b.rows[4]!,{archivedAt:1});
  Object.assign(b.rows[5]!,{deletedAt:1});
  Object.assign(b.rows[6]!,{lifecycleOwnerThreadId:bot});
  Object.assign(b.rows[2]!,{title:null,titleFallback:"A private first prompt"});
  await b.save("project");
  const first=JSON.parse(await b.search({query:"LaunCH"}));
  expect(first.threads).toEqual([{id:"thr_a",title:"Launch thr_a",projectId:project,status:b.rows[1]!.status,child:false}]);
  await b.save("all",1);
  const all=await b.search();
  expect(all).toContain("Untitled chat");
  expect(all).not.toMatch(/hidden|archived|deleted|owned|private|summary|providerId/);
  expect(JSON.parse(all).threads).toHaveLength(2);
  expect(JSON.parse(await b.search({query:"thr_b"})).threads[0].projectId).toBe(other);
  expect(await b.search({},bot,other)).toContain("unavailable");
  expect(await b.search({},"thr_b")).toContain("unavailable");
  expect(b.plugins).not.toHaveBeenCalled();
});
it("bounds sparse searches and returns a working cursor",async()=>{
  const b=await boot();
  for(let i=0;i<235;i++) b.rows.push(sample("thr_"+i));
  await b.save("all");
  const query="thr_233";
  const page=JSON.parse(await b.search({query}));
  expect(page).toMatchObject({threads:[],nextOffset:200});
  expect(JSON.parse(await b.search({query,offset:page.nextOffset})).threads[0].id).toBe(query);
  const results=JSON.parse(await b.search());
  expect(results.threads).toHaveLength(10);
  expect(JSON.parse(await b.search({offset:results.nextOffset})).threads[0].id).toBe("thr_8");
});
it.each(["archive","unpin","disable"] as const)("does not return stale results after %s",async mode=>{
  const b=await boot();
  await b.save("all");
  b.delay(async()=>{
    if(mode==="archive") b.rows[1]!.archivedAt=1;
    if(mode==="unpin") await b.h.setSettings({assistantThreadId:""});
    if(mode==="disable") await b.save("all",1,{checkThreads:false});
  });
  const response=await b.search({query:"thr_a"});
  expect(response).not.toContain("thr_a");
  if (mode!=="archive") expect((await b.configure()).tools).toEqual([]);
});

const emptyProject="proj_empty";
const catalog=[{id:project,name:"Atlas"},{id:other,name:"Herbarium"},{id:emptyProject,name:"Archive"}];

async function labeledDirectory(){
  const b=await boot(catalog);
  for (const [id,threadId,purpose] of [
    [project,null,"Map coastal paths"],[project,"thr_a","Check footbridges"],
    [other,null,"Identify native plants"],[other,"thr_b","Check seedlings"],
    [emptyProject,null,"Preserve field sketches"],
  ] as const) await b.kv.set(purposeKey(id,threadId),{revision:1,purpose});
  await b.kv.set("contexts:"+project,{revision:1,notes:[{id:"a".repeat(32),title:"Private index",body:"Winter log"}]});
  return b;
}

it("keeps both directory views within the pinned bot's scope and rejects foreign filters before discovery",async()=>{
  const b=await labeledDirectory();
  await b.save("project");
  for(const view of ["threads","projects"]){
    expect(await b.search({view,projectId:other})).toContain("unavailable");
    expect(await b.search({view},"thr_a")).toContain("unavailable");
  }
  expect(b.projectList).not.toHaveBeenCalled();
  expect(b.projectGet).not.toHaveBeenCalled();
  expect(JSON.parse(await b.search({view:"projects"}))).toEqual({referenceOnly:true,scope:"project",
    projects:[{id:project,name:"Atlas",purpose:"Map coastal paths"}],nextOffset:null});
  expect(JSON.parse(await b.search({query:"check"})).threads).toEqual([
    expect.objectContaining({id:"thr_a",purpose:"Check footbridges",projectPurpose:"Map coastal paths"}),
  ]);
  expect(b.projectList).not.toHaveBeenCalled();
  expect(b.projectGet).toHaveBeenCalledWith(expect.objectContaining({projectId:project}));
  await b.h.setSettings({assistantThreadId:""});
  expect(await b.search({view:"projects"})).toContain("unavailable");
  expect(await b.search({query:"footbridges"})).toContain("unavailable");
});

it("searches public chat and project purposes together and filters all-project access to the requested project",async()=>{
  const b=await labeledDirectory();
  await b.save("all");
  const get=vi.spyOn(b.kv,"get");
  // The synthetic list deliberately ignores the filter. The directory must
  // still exclude unrelated projects before looking up their labels.
  const result=JSON.parse(await b.search({projectId:other,query:"NATIVE seedlings Herbarium"}));
  expect(result.threads).toEqual([{id:"thr_b",projectId:other,projectName:"Herbarium",title:"Launch thr_b",
    child:false,status:b.rows[2]!.status,purpose:"Check seedlings",projectPurpose:"Identify native plants"}]);
  expect(b.list).toHaveBeenCalledWith(expect.objectContaining({projectId:other,includeHidden:false,archived:false}));
  expect(b.projectList).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalledWith(purposeKey(project,null));
  expect(get).not.toHaveBeenCalledWith(purposeKey(project,"thr_a"));
  expect(JSON.parse(await b.search({projectId:other,query:"footbridges"})).threads).toEqual([]);
  expect(JSON.parse(await b.search({query:"coastal"})).threads).toMatchObject([{id:"thr_a"}]);
  expect(JSON.parse(await b.search({query:"Winter log"})).threads).toEqual([]);
  expect(get).not.toHaveBeenCalledWith("contexts:"+project);
  expect(b.plugins).not.toHaveBeenCalled();
});

it("indexes projects with no chats, including by purpose, without scanning thread pages",async()=>{
  const b=await labeledDirectory();
  await b.save("all");
  b.list.mockClear();
  const empty={id:emptyProject,name:"Archive",purpose:"Preserve field sketches"};
  expect(JSON.parse(await b.search({view:"projects",query:"SKETCHES"}))).toEqual({
    referenceOnly:true,scope:"all",projects:[empty],nextOffset:null,
  });
  expect(b.projectList).toHaveBeenCalledWith(expect.objectContaining({includePersonal:true}));
  expect(JSON.parse(await b.search({view:"projects",projectId:emptyProject})).projects).toEqual([empty]);
  expect(JSON.parse(await b.search({view:"projects",query:"footbridges"})).projects).toEqual([]);
  expect(b.list.mock.calls.every(([cmd])=>cmd.threadIds?.length===1 && cmd.threadIds[0]===bot)).toBe(true);
  expect(JSON.parse(await b.search({projectId:emptyProject})).threads).toEqual([]);
  b.projectList.mockResolvedValueOnce([]);
  expect(JSON.parse(await b.search({view:"projects"}))).toEqual({
    referenceOnly:true,scope:"all",projects:[],nextOffset:null,
  });
});

it("drops corrupt purpose records while keeping valid names, titles and other purposes searchable",async()=>{
  const b=await labeledDirectory();
  await b.save("all");
  await b.kv.set(purposeKey(project,null),{revision:-1,purpose:"Damaged entry"});
  await b.kv.set(purposeKey(other,"thr_b"),{purpose:"Damaged entry"});
  expect(JSON.parse(await b.search({view:"projects",query:"Atlas"})).projects).toEqual([{id:project,name:"Atlas"}]);
  const a=JSON.parse(await b.search({query:"footbridges"})).threads;
  expect(a).toMatchObject([{id:"thr_a",projectName:"Atlas",purpose:"Check footbridges"}]);
  expect(a[0]).not.toHaveProperty("projectPurpose");
  const second=JSON.parse(await b.search({query:"Launch thr_b"})).threads;
  expect(second).toMatchObject([{id:"thr_b",projectPurpose:"Identify native plants"}]);
  expect(second[0]).not.toHaveProperty("purpose");
  expect(JSON.parse(await b.search({query:"Damaged"})).threads).toEqual([]);
  expect(JSON.parse(await b.search({view:"projects",query:"Damaged"})).projects).toEqual([]);
});
