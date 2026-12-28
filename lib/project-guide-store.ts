import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { boundedBody } from "./webhook";
import { createProjectGuide, maxContent, projectFiles, readProjectDoc, recheckCheckout, saveProjectDoc } from "./project-context";
import { guideRequest, PROJECT_GUIDES, type GuideRequest } from "./project-guides";

const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty=(status:number)=>new Response(null,{status,headers});

export function registerProjectGuides(bb:BbPluginApi) {
  if(!bb.http?.route || !bb.http.experimental_caller)return;
  bb.http.route("POST",PROJECT_GUIDES,async c=>{
    if(bb.http.experimental_caller(c).kind!=="owner")return empty(403);
    const {signal}=c.req.raw;
    // JSON escapes can occupy up to six bytes per source character.
    const bytes=await boundedBody(c.req.raw,6*maxContent+32768);
    if(!bytes)return empty(400);
    let input:GuideRequest;
    try {input=guideRequest.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));}
    catch {return empty(400);}
    const {source,action}=input;
    const send=(data:object)=>Response.json({source,action,...data},{headers});
    try {
      if(input.action==="list")return send(await projectFiles(bb.sdk,source,input.folder,input.query,signal));
      if(input.action==="preview"){
        await recheckCheckout(bb.sdk,source,signal);
        return send({path:input.path});
      }
      const {file}=input;
      // Never accept an arbitrary file path or a client-supplied editable flag.
      if(input.action==="open"){
        try {return send({file,...await readProjectDoc(bb.sdk,source,{file},signal)});}
        catch {
          // A stale workspace must never unlock draft recovery or creation.
          await recheckCheckout(bb.sdk,source,signal);
          return send({file,unreadable:true});
        }
      }
      const doc=input.revision===null ? await createProjectGuide(bb.sdk,source,file,input.text,signal) :
        await saveProjectDoc(bb.sdk,source,{file},{text:"",editable:true,revision:input.revision},input.text,signal);
      await recheckCheckout(bb.sdk,source,signal);
      return send({file,...doc});
    } catch {return empty(409);}
  },{auth:"local"});
}
