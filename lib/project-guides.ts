import { z } from "zod";
import { editableText, safeProjectPath, type Checkout } from "./project-context";
import { rootGuides } from "./project-documents";
import { projectKey } from "./project-home";

export const PROJECT_GUIDES = "/project-guides";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/);
const source = z.strictObject({
  projectId: projectKey, environmentId: id.nullable(), root: z.string().min(1).max(4096),
  hostId: id, branch: z.string().max(1024).nullable(),
});
const editable = z.enum(rootGuides);
const file = editable.or(z.literal(".bb/AGENTS.md"));
export type GuideFile = z.infer<typeof file>;
const revision = z.string().regex(/^[a-f0-9]{64}$/);
const path = z.string().refine(safeProjectPath);
export const guideRequest = z.discriminatedUnion("action", [
  z.strictObject({action:z.literal("open"), source, file}),
  z.strictObject({action:z.literal("save"), source, file:editable, revision:revision.nullable(), binding:revision,
    text:z.string().refine(editableText).refine(value=>!!value.trim())}),
  z.strictObject({action:z.literal("list"), source, folder:z.union([z.literal(""),path]), query:z.string().max(160)}),
  z.strictObject({action:z.literal("preview"), source, path}),
]);
export type GuideRequest = z.infer<typeof guideRequest>;

export const guideResult = z.object({
  file, text:z.string().refine(editableText).nullable(), revision:revision.nullable(),
  binding:revision.nullable(), branch:z.string().nullable(),
}).refine(doc=>(doc.text===null)===(doc.revision===null));
export type GuideDocument = z.infer<typeof guideResult>;
export const folderResult = z.object({
  rows:z.array(z.object({path,name:z.string(),kind:z.enum(["directory","file"])})).max(500),
  truncated:z.boolean(),
});

function same(a:Checkout,b:Checkout) {
  return a.projectId===b.projectId && a.environmentId===b.environmentId && a.hostId===b.hostId &&
    a.root===b.root && a.branch===b.branch;
}

export async function requestGuide(input:GuideRequest, signal:AbortSignal) {
  const response=await fetch("/api/v1/plugins/superpowers/http"+PROJECT_GUIDES,{
    method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",redirect:"error",
    cache:"no-store",body:JSON.stringify(input),signal,
  });
  if(!response.ok)throw Error(String(response.status));
  const result=await response.json();
  signal.throwIfAborted();
  if(!same(input.source,source.parse(result.source)) || result.action!==input.action)throw Error();
  if(input.action==="preview" && result.path!==input.path)throw Error();
  return result as unknown;
}

export async function guideDocument(input:Extract<GuideRequest,{file:GuideFile}>, signal:AbortSignal) {
  const result=await requestGuide(input,signal);
  const doc=guideResult.parse(result);
  if(doc.file!==input.file || (input.action==="save" && (input.text!==doc.text || !doc.binding)))throw Error();
  return doc;
}

export function previewTarget(s:Checkout, path:string) {
  if(!safeProjectPath(path))throw Error();
  if(s.environmentId)return {kind:"workspace" as const,environmentId:s.environmentId,path};
  const separator=s.root.includes("\\")?"\\":"/";
  return {kind:"host" as const,hostId:s.hostId,
    path:s.root.replace(/[/\\]+$/,"")+separator+path.replaceAll("/",separator)};
}
