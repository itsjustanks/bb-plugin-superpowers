import { expect, it, vi } from "vitest";
import {
  checkout, createProjectGuide, editableText, folderEntries, maxContent, projectFiles, projectSkillPath, projectSkills,
  readProjectDoc, saveProjectDoc, type Checkout, type ProjectSkill, type DocumentTarget,
} from "../lib/project-context";

const projectId="proj_library",environmentId="env_work",root="/workspace/project",hostId="host_one";
const source:Checkout={projectId,environmentId,root,hostId,branch:"main"};
const signal=new AbortController().signal;
const revision="a".repeat(64),next="b".repeat(64);
const current={text:"Before",revision,editable:true};
const file={file:"AGENTS.md"} as const;
function item(name:string,changes:Partial<ProjectSkill>={}):ProjectSkill {
  return {id:name,name,filePath:root+"/.bb/skills/"+name+"/SKILL.md",scope:"bb-project",pluginId:null,
    manageable:true,...changes} as ProjectSkill;
}
function setup(){
  const env={id:environmentId,path:root,projectId,hostId,branchName:"main",status:"ready",
    lifecycle:{phase:"active"},hostLifecycle:"active"};
  const project={id:projectId,kind:"standard",sources:[{hostId,projectId,path:root,isDefault:true}]};
  const rows=[item("catalog")];
  const read=vi.fn(async()=>({path:root+"/AGENTS.md",content:"Before",sha256:revision,contentEncoding:"utf8"}));
  const write=vi.fn(async()=>({outcome:"written",sha256:next}));
  const paths=vi.fn(async()=>({paths:[{kind:"directory",path:"src",name:"src"}],truncated:true}));
  const list=vi.fn(async()=>({skills:rows}));
  const getContent=vi.fn(async()=>({content:"Before",revision}));
  const update=vi.fn(async()=>({revision:next,filePath:rows[0]!.filePath}));
  const sdk={projects:{get:async()=>project,paths},environments:{get:async()=>env},system:{config:async()=>({primaryHostId:hostId})},
    files:{read,write},skills:{list,getContent,update}} as unknown as Parameters<typeof checkout>[0];
  return {env,project,read,write,paths,rows,list,getContent,update,sdk};
}

it("requires a ready same-project checkout, or one unambiguous project source",async()=>{
  const {sdk,project,env}=setup();
  expect(await checkout(sdk,projectId,environmentId)).toEqual(source);
  expect(await checkout(sdk,projectId,null)).toEqual({...source,branch:null,environmentId:null});
  project.sources.push({...project.sources[0]!,hostId:"elsewhere"});
  await expect(checkout(sdk,projectId,null)).rejects.toThrow();
  project.sources.pop();
  project.kind="personal";
  await expect(checkout(sdk,projectId,null)).rejects.toThrow();
  env.hostLifecycle="archived";
  await expect(checkout(sdk,projectId,environmentId)).rejects.toThrow();
  env.hostLifecycle="active";
  await expect(checkout(sdk,"proj_other",environmentId)).rejects.toThrow();
  env.path="/";
  await expect(checkout(sdk,projectId,environmentId)).rejects.toThrow();
});

it("shows only first-level paths, with folders first, and only the main root",()=>{
  const paths=["src/ui/button.ts","docs/README.md","src/ui/link.ts","other","../private","/outside","C:/external",
    "lib\\.secrets",".env",".env.local","src/.git/state",".ssh/config",".aws/credentials","node_modules/deps",
    "sub/../out","a/\u202efile","file://draft","source"].map(path=>({path,kind:"file" as const,name:"unused"}));
  expect(folderEntries([...paths,{kind:"file",name:"second",path:"extra",folderPath:"second"}],"")
    .map(r=>r.name)).toEqual(["docs","src","other","source"]);
  expect(folderEntries(paths,"src")).toEqual([{name:"ui",path:"src/ui",kind:"directory"}]);
  expect(folderEntries(paths,"src",true).map(r=>r.name)).toEqual(["ui/button.ts","ui/link.ts"]);
  expect(folderEntries(paths,"src/ui").map(r=>r.name)).toEqual(["button.ts","link.ts"]);
});

it("bounds folder queries, omits an empty filter, respects abort, and never reads file bodies",async()=>{
  const {sdk,paths,read}=setup();
  const result=await projectFiles(sdk,source,"","",signal);
  expect(result.truncated).toBe(true);
  expect(paths).toHaveBeenCalledWith({projectId,environmentId,signal,folders:"main",
    includeFiles:true,includeDirectories:true,limit:500});
  await projectFiles(sdk,{...source,environmentId:null,branch:null},"docs","label",signal);
  expect(paths).toHaveBeenCalledWith(expect.objectContaining({hostId,projectId,query:"docs/label"}));
  await expect(projectFiles(sdk,source,"../other","",signal)).rejects.toThrow();
  await expect(projectFiles(sdk,source,"","",AbortSignal.abort())).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
});

it("shows scoped project skills only, without loading content or looking up another machine",async()=>{
  const {sdk,rows,list,getContent}=setup();
  rows.push(item("plugin",{pluginId:"extra"}),item("outside",{filePath:root+"2/ref/SKILL.md"}),
    item("escape",{filePath:root+"/../outside/SKILL.md"}),item("shared",{scope:"shared-project"}),
    item("foreign",{scope:"global" as ProjectSkill["scope"]}),item("provider",{scope:"provider-project"}));
  expect((await projectSkills(sdk,source,signal)).map(t=>t.name)).toEqual(["catalog","provider","shared"]);
  expect(getContent).not.toHaveBeenCalled();
  expect(list).toHaveBeenCalledWith({projectId,environmentId,signal});
  const other={...source,environmentId:null,hostId:"host_two"};
  await expect(projectSkills(sdk,other,signal)).rejects.toThrow();
  expect(list).toHaveBeenCalledTimes(1);
  expect(projectSkillPath(source,rows[0]!)).toBe(".bb/skills/catalog/SKILL.md");
});

it("allows a revision-checked guide save in this checkout only",async()=>{
  const {sdk,read,write}=setup();
  expect(await readProjectDoc(sdk,source,file,signal)).toEqual(current);
  expect(read).toHaveBeenCalledWith({rootPath:root,path:root+"/AGENTS.md",hostId,signal});
  expect(write).not.toHaveBeenCalled();
  const result=await saveProjectDoc(sdk,source,file,current,"Updated");
  expect(result).toEqual({text:"Updated",revision:next,editable:true});
  expect(write).toHaveBeenCalledWith({rootPath:root,path:root+"/AGENTS.md",hostId,content:"Updated",
    contentEncoding:"utf8",expectedSha256:revision,createParents:false});
  write.mockResolvedValueOnce({outcome:"conflict",sha256:next});
  await expect(saveProjectDoc(sdk,source,file,current,"Local change")).rejects.toThrow();
  expect(write).toHaveBeenCalledTimes(2);
});

it.each(["AGENTS.md","README.md"] as const)("creates %s only when absent, with no replacement retry on conflict",async name=>{
  const {sdk,write,read}=setup();
  const content="Record the shelf number.";
  const request={rootPath:root,path:root+"/"+name,hostId,content,contentEncoding:"utf8",
    expectedSha256:null,createParents:false};
  expect(await createProjectGuide(sdk,source,name,content)).toEqual({text:content,revision:next,editable:true});
  expect(write).toHaveBeenCalledExactlyOnceWith(request);
  write.mockClear().mockResolvedValueOnce({outcome:"conflict",sha256:revision});
  await expect(createProjectGuide(sdk,source,name,content)).rejects.toThrow();
  expect(write).toHaveBeenCalledExactlyOnceWith(request);
  expect(read).not.toHaveBeenCalled();
});

it("does not create a guide if the selected checkout or default source changed",async()=>{
  const {sdk,env,project,write}=setup();
  const selected=await checkout(sdk,projectId,environmentId);
  const initial={...env};
  for(const change of [{path:"/workspace/other"},{branchName:"other"},{hostId:"host_two"},{projectId:"proj_elsewhere"}]){
    Object.assign(env,initial,change);
    await expect(createProjectGuide(sdk,selected,"AGENTS.md","Guide")).rejects.toThrow();
  }
  const fallback=await checkout(sdk,projectId,null);
  project.sources[0]!.path="/workspace/replacement";
  await expect(createProjectGuide(sdk,fallback,"README.md","Guide")).rejects.toThrow();
  expect(write).not.toHaveBeenCalled();
});

it("rejects arbitrary targets, non-text data and edits that cross a branch switch",async()=>{
  const {sdk,env,read,write}=setup();
  const target={file:"../other"} as unknown as DocumentTarget;
  await expect(readProjectDoc(sdk,source,target,signal)).rejects.toThrow();
  await expect(saveProjectDoc(sdk,source,target,current,"No")).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce({path:root+"/README.md",content:"wrong",contentEncoding:"utf8",sha256:revision});
  await expect(readProjectDoc(sdk,source,file,signal)).rejects.toThrow();
  read.mockResolvedValueOnce({path:root+"/AGENTS.md",content:"binary",contentEncoding:"base64",sha256:revision});
  await expect(readProjectDoc(sdk,source,file,signal)).rejects.toThrow();
  expect(editableText("x".repeat(maxContent))).toBe(true);
  expect(editableText("é".repeat(maxContent))).toBe(false);
  expect(editableText("a\0b")).toBe(false);
  await expect(saveProjectDoc(sdk,source,file,current," ")).rejects.toThrow();
  env.branchName="different";
  await expect(saveProjectDoc(sdk,source,file,current,"No")).rejects.toThrow();
  expect(write).not.toHaveBeenCalled();
});

it("fetches a skill by exact identity and only saves manageable, still-local definitions",async()=>{
  const {sdk,rows,update,getContent,write}=setup();
  const target={skill:rows[0]!};
  expect(await readProjectDoc(sdk,source,target,signal)).toEqual(current);
  expect(getContent).toHaveBeenCalledWith({projectId,environmentId,skillId:"catalog",path:"SKILL.md",signal});
  await saveProjectDoc(sdk,source,target,current,"Updated");
  expect(update).toHaveBeenCalledWith({projectId,environmentId,skillId:"catalog",revision,content:"Updated"});
  rows[0]=item("catalog",{manageable:false});
  expect((await readProjectDoc(sdk,source,target,signal)).editable).toBe(false);
  await expect(saveProjectDoc(sdk,source,target,current,"No")).rejects.toThrow();
  rows[0]=item("catalog",{filePath:root+"/.agents/skills/other/SKILL.md"});
  await expect(saveProjectDoc(sdk,source,target,current,"No")).rejects.toThrow();
  expect(update).toHaveBeenCalledTimes(1);
  expect(write).not.toHaveBeenCalled();
});

it("rejects late folder and guide responses after an environment move",async()=>{
  const {sdk,env,paths,read}=setup();
  paths.mockImplementationOnce(async()=>{
    env.path="/workspace/new";
    return {paths:[],truncated:false};
  });
  await expect(projectFiles(sdk,source,"","",signal)).rejects.toThrow();
  env.path=root;
  read.mockImplementationOnce(async()=>{
    env.branchName="different";
    return {path:root+"/AGENTS.md",content:"late",contentEncoding:"utf8",sha256:revision};
  });
  await expect(readProjectDoc(sdk,source,file,signal)).rejects.toThrow();
});

it("does not submit writes after abort or with malformed UTF-16",async()=>{
  const {sdk,write}=setup();
  const controller=new AbortController();
  const saving=saveProjectDoc(sdk,source,file,current,"Updated",controller.signal);
  controller.abort();
  await expect(saving).rejects.toThrow();
  await expect(createProjectGuide(sdk,source,"README.md","\ud800")).rejects.toThrow();
  expect(write).not.toHaveBeenCalled();
});
