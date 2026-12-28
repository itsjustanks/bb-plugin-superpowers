import { createHmac, randomBytes } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { boundedBody } from "./webhook";
import {
  createProjectGuide, GuideConflict, maxContent, projectFiles, readProjectDoc, recheckCheckout, saveProjectDoc, type Checkout,
} from "./project-context";
import { guideCheckout, type GuideCheckout } from "./guide-checkout";
import { guideRequest, PROJECT_GUIDES, type GuideFile, type GuideRequest } from "./project-guides";

const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const empty=(status:number)=>new Response(null,{status,headers});

export function registerProjectGuides(bb:BbPluginApi) {
  if(!bb.http?.route || !bb.http.experimental_caller)return;
  const key=randomBytes(32);
  function bind(source:Checkout,file:GuideFile,revision:string|null,checkout:GuideCheckout|null){
    if(!checkout)return null;
    return createHmac("sha256",key).update(JSON.stringify([source,file,revision,checkout])).digest("hex");
  }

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
      await recheckCheckout(bb.sdk,source,signal);
      if(input.action==="preview")return send({path:input.path});

      const {file}=input;
      const before=await guideCheckout(bb.sdk,source,signal);
      const branch=before?.branch??(before?.head?"Detached · "+before.head.slice(0,10):null);
      if(input.action==="open"){
        const doc=await readProjectDoc(bb.sdk,source,{file},signal).catch(()=>null);
        const revision=doc?.revision??null;
        const after=before && await guideCheckout(bb.sdk,source,signal);
        await recheckCheckout(bb.sdk,source,signal);
        const binding=bind(source,file,revision,after);
        if(binding!==bind(source,file,revision,before))return empty(409);
        const writable=file!==".bb/AGENTS.md" ? binding : null;
        return send({file,revision,text:doc?.text??null,branch,binding:writable,editable:!!writable});
      }
      if(file===".bb/AGENTS.md" || !before || bind(source,file,input.revision,before)!==input.binding)return empty(409);
      // BB offers digest CAS, but no atomic checkout-and-write operation.
      // Once dispatched, a lost response or changed checkout is ambiguous.
      // Verify even after disconnect and never retry or roll back the write.
      try {
        const doc=input.revision===null ? await createProjectGuide(bb.sdk,source,file,input.text,signal) :
          await saveProjectDoc(bb.sdk,source,{file},{text:"",editable:true,revision:input.revision},input.text,signal);
        const after=await guideCheckout(bb.sdk,source);
        await recheckCheckout(bb.sdk,source);
        if(bind(source,file,input.revision,after)!==input.binding)return empty(502);
        return send({file,...doc,branch,binding:bind(source,file,doc.revision,after)});
      } catch (error) {
        return empty(error instanceof GuideConflict?409:502);
      }
    } catch {return empty(409);}
  },{auth:"local"});
}
