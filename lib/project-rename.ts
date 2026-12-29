import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { projectKey } from "./project-home";
import { boundedBody } from "./webhook";

export const PROJECT_RENAME = "/project-rename";
// BB 0.52 accepts a nonempty string. Keep the new label on one visible
// line, but compare the old name verbatim, including legacy whitespace.
const rename = z.strictObject({
  projectId:projectKey,
  expectedName:z.string(),
  name:z.string().regex(/^[^\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]*$/).trim().min(1),
}).refine(value=>value.expectedName!==value.name);
export type ProjectRenameRequest = z.infer<typeof rename>;

const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty=(status:number)=>new Response(null,{status,headers});

export function registerProjectRename(bb:BbPluginApi,renamed?:(id:string)=>void) {
  if(typeof bb.http?.route!=="function" || typeof bb.http.experimental_caller!=="function")return;
  const writing=new Set<string>();
  bb.http.route("POST",PROJECT_RENAME,async c=>{
    if(bb.http.experimental_caller(c).kind!=="owner")return empty(403);
    const raw=c.req.raw;
    const bytes=await boundedBody(raw,16*1024);
    if(!bytes)return empty(400);
    let input:ProjectRenameRequest;
    try {input=rename.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));}
    catch {return empty(400);}
    const {projectId,expectedName,name}=input;
    if(projectId==="proj_personal")return empty(404);
    if(writing.has(projectId))return empty(409);
    writing.add(projectId);
    try {
      // The SDK has no conditional update. Serialize local attempts, compare
      // immediately before writing, then verify even if the panel has closed.
      const {projects}=bb.sdk;
      const current=await projects.get({projectId,signal:raw.signal});
      if(current.id!==projectId || current.kind!=="standard")return empty(404);
      if(current.name!==expectedName)return empty(409);
      raw.signal.throwIfAborted();
      const saved=await projects.update({projectId,name});
      const latest=await projects.get({projectId});
      if(![saved,latest].every(p=>p.id===projectId && p.kind==="standard" && p.name===name))return empty(503);
      renamed?.(projectId);
      return Response.json({projectId,name},{headers});
    } catch {return empty(503);}
    finally {writing.delete(projectId);}
  },{auth:"local"});
}
