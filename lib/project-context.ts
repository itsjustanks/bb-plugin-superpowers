import type { useSdk } from "@get-bb/plugin-sdk/app";
import { isRootGuide, type GuidePath, type RootGuide } from "./project-documents";
import { relativeFile } from "./output-pins";

type BrowserSdk = ReturnType<typeof useSdk>;
type Sdk = Pick<BrowserSdk, "projects" | "files" | "skills" | "system"> & {
  environments: Pick<BrowserSdk["environments"], "get">;
};
export type Checkout = {
  projectId:string; environmentId:string|null; hostId:string; root:string; branch:string|null;
};
export type ProjectSkill = Awaited<ReturnType<Sdk["skills"]["list"]>>["skills"][number];
export type DocumentTarget = {file:GuidePath} | {skill:ProjectSkill};
export type ProjectDoc = {text:string;revision:string;editable:boolean};
export const maxContent = 128 * 1024;
const digest = /^[a-f0-9]{64}$/;
const normalize=(path:string)=>path.replaceAll("\\","/").replace(/\/+$/,"");
const invalid=/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
const systemFolders=new Set([".git",".svn","node_modules",".env",".ssh",".gnupg",".aws"]);
export function safeProjectPath(path:string) {
  return path.length<=1200 && relativeFile(path) && !invalid.test(path) && !/:|[. ](?:\/|$)/.test(path) &&
    !path.split("/").some(name=>systemFolders.has(name.toLowerCase()) || /^\.env\./i.test(name));
}

export async function checkout(sdk:Sdk,projectId:string,environmentId:string|null,signal?:AbortSignal):Promise<Checkout>{
  let hostId:string,root:string,branch:string|null=null;
  if(environmentId){
    const env=await sdk.environments.get({environmentId,signal});
    if(env.id!==environmentId || env.projectId!==projectId || env.status!=="ready" || !env.path ||
      env.hostLifecycle!=="active" || env.lifecycle.phase!=="active")throw Error();
    hostId=env.hostId;root=env.path;branch=env.branchName;
  }else{
    const project=await sdk.projects.get({projectId,signal});
    if(project.id!==projectId || project.kind==="personal")throw Error();
    const sources=project.sources.filter(s=>s.projectId===projectId && (s.isDefault || project.sources.length===1));
    if(sources.length!==1)throw Error();
    hostId=sources[0]!.hostId;root=sources[0]!.path;
  }
  const folder=normalize(root);
  if(!hostId || !/^(?:[a-z]:)?\/[^/]/i.test(folder) || folder.split("/").some(p=>p==="." || p==="..") ||
      invalid.test(root))throw Error();
  return {projectId,environmentId,hostId,root,branch};
}

export async function recheckCheckout(sdk:Sdk,source:Checkout,signal?:AbortSignal){
  signal?.throwIfAborted();
  const fresh=await checkout(sdk,source.projectId,source.environmentId,signal);
  if(fresh.root!==source.root || fresh.hostId!==source.hostId || fresh.branch!==source.branch)throw Error();
  signal?.throwIfAborted();
}

type PathRow={kind:"directory"|"file";path:string;name:string;folderPath?:string|null};
export function folderEntries(rows:PathRow[],folder:string,search=false) {
  const result=new Map<string,PathRow>();
  const prefix=folder?folder+"/":"";
  for(const {path,kind,folderPath} of rows) {
    if(folderPath!=null || !safeProjectPath(path) || !path.startsWith(prefix))continue;
    const rest=path.slice(prefix.length);
    if(!rest)continue;
    const name=search?rest:rest.split("/")[0]!;
    const key=prefix+name;
    const type=rest===name?kind:"directory";
    if(!result.has(key) || type==="directory")result.set(key,{name,path:key,kind:type});
  }
  return [...result.values()].sort((a,b)=>a.kind===b.kind?a.name.localeCompare(b.name):a.kind==="directory"?-1:1);
}

export async function projectFiles(sdk:Sdk,source:Checkout,folder:string,query:string,signal:AbortSignal) {
  if(folder && !safeProjectPath(folder))throw Error();
  await recheckCheckout(sdk,source,signal);
  const {environmentId,hostId,projectId}=source;
  const term=((folder?folder+"/":"")+query).slice(0,256);
  const result=await sdk.projects.paths({projectId,...(environmentId?{environmentId}:{hostId}),signal,
    folders:"main",...(term?{query:term}:{}),includeFiles:true,includeDirectories:true,limit:500});
  await recheckCheckout(sdk,source,signal);
  return {rows:folderEntries(result.paths,folder,!!query),truncated:result.truncated};
}

export function projectSkillPath(source:Checkout,item:ProjectSkill){
  const root=normalize(source.root)+"/";
  const file=normalize(item.filePath);
  if(item.pluginId!==null || !["bb-project","shared-project","provider-project"].includes(item.scope) ||
    !file.startsWith(root) || !file.endsWith("/SKILL.md"))return;
  const path=file.slice(root.length);
  return safeProjectPath(path)?path:undefined;
}

function location(s:Checkout) {
  return {projectId:s.projectId,environmentId:s.environmentId};
}
export async function projectSkills(sdk:Sdk,source:Checkout,signal?:AbortSignal) {
  // The skill SDK accepts an environment, but no explicit host. Never look up
  // a second machine's default catalog on behalf of a project source.
  if(!source.environmentId && (await sdk.system.config({signal})).primaryHostId!==source.hostId)throw Error();
  const {skills}=await sdk.skills.list({...location(source),signal});
  signal?.throwIfAborted();
  return skills.filter(item=>projectSkillPath(source,item)).sort((a,b)=>a.name.localeCompare(b.name));
}

function readPath(s:Checkout,name:string){
  if(name!==".bb/AGENTS.md")return pathOf(s,name);
  const separator=s.root.includes("\\")?"\\":"/";
  return s.root.replace(/[/\\]+$/,"")+separator+".bb"+separator+"AGENTS.md";
}

// Writes remain limited to root guides. BB workspace instructions are view only.
function pathOf(s:Checkout,name:string){
  if(!isRootGuide(name))throw Error();
  return s.root.replace(/[/\\]+$/,"")+(s.root.includes("\\")?"\\":"/")+name;
}

async function skillIn(sdk:Sdk,source:Checkout,item:ProjectSkill,signal?:AbortSignal){
  const found=(await projectSkills(sdk,source,signal)).filter(t=>t.id===item.id);
  if(found.length!==1 || found[0]!.filePath!==item.filePath || found[0]!.scope!==item.scope)throw Error();
  return found[0]!;
}

export function editableText(text:string) {
  return !/[\0\ud800-\udfff]/u.test(text) && new TextEncoder().encode(text).length<=maxContent;
}

export async function readProjectDoc(sdk:Sdk,s:Checkout,target:DocumentTarget,signal:AbortSignal):Promise<ProjectDoc>{
  await recheckCheckout(sdk,s,signal);
  let text:string,revision:string,editable=true;
  if("skill" in target){
    const item=await skillIn(sdk,s,target.skill,signal);
    const doc=await sdk.skills.getContent({...location(s),skillId:item.id,path:"SKILL.md",signal});
    text=doc.content;revision=doc.revision;editable=item.manageable;
  }else{
    editable=target.file!==".bb/AGENTS.md";
    const path=readPath(s,target.file);
    const doc=await sdk.files.read({rootPath:s.root,path,hostId:s.hostId,signal});
    if(doc.contentEncoding!=="utf8" || doc.path!==path ||
      (doc.sizeBytes!==undefined && new TextEncoder().encode(doc.content).length!==doc.sizeBytes))throw Error();
    text=doc.content;revision=doc.sha256;
  }
  if(!digest.test(revision) || !editableText(text))throw Error();
  await recheckCheckout(sdk,s,signal);
  return {text,revision,editable};
}

export class GuideConflict extends Error {}

// Writes are explicit, scoped to the same origin and revision as the open
// document. No path from the tree, chat text or URL is writable.
export async function saveProjectDoc(sdk:Sdk,s:Checkout,target:DocumentTarget,doc:ProjectDoc,content:string,signal?:AbortSignal){
  if(!doc.editable || !digest.test(doc.revision) || !content.trim() || !editableText(content))throw Error();
  await recheckCheckout(sdk,s,signal);
  let revision:string;
  if("skill" in target){
    const item=await skillIn(sdk,s,target.skill);
    if(!item.manageable)throw Error();
    const result=await sdk.skills.update({...location(s),skillId:item.id,revision:doc.revision,content});
    if(normalize(result.filePath)!==normalize(item.filePath))throw Error();
    revision=result.revision;
  }else{
    const result=await sdk.files.write({rootPath:s.root,path:pathOf(s,target.file),hostId:s.hostId,
      content,contentEncoding:"utf8",expectedSha256:doc.revision,createParents:false});
    if(result.outcome==="conflict")throw new GuideConflict();
    if(result.outcome!=="written")throw Error();
    revision=result.sha256;
  }
  if(!digest.test(revision))throw Error();
  return {text:content,revision,editable:true};
}

// Null is BB's create-only precondition. A failed read (including a missing
// file, a decode error or an offline machine) never authorizes replacement.
export async function createProjectGuide(
  sdk: Sdk, source: Checkout, file: RootGuide, content: string, signal?: AbortSignal,
): Promise<ProjectDoc> {
  if (!content.trim() || !editableText(content)) throw Error();
  const path = pathOf(source, file);
  await recheckCheckout(sdk, source, signal);
  const result = await sdk.files.write({
    rootPath: source.root, path, hostId: source.hostId, content, contentEncoding: "utf8",
    expectedSha256: null, createParents: false,
  });
  if(result.outcome==="conflict")throw new GuideConflict();
  if (result.outcome !== "written" || !digest.test(result.sha256)) throw Error();
  return { text: content, revision: result.sha256, editable: true };
}
