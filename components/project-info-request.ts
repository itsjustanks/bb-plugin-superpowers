import { PROJECT_INFO, contextDetails, noteBook, purposeRecord, agentsResult,
  statusLog,type ProjectLog,type InfoRequest,type Details,type Notebook,type ProjectPurpose,type AgentPage } from "@/lib/project-info";

export function infoFetch(input:Extract<InfoRequest,{action:"status"|"update"|"remove-update"}>,signal?:AbortSignal):Promise<ProjectLog>;
export function infoFetch(input:Extract<InfoRequest,{action:"read"}>,signal?:AbortSignal):Promise<Details>;
export function infoFetch(input:Extract<InfoRequest,{action:"agents"}>,signal?:AbortSignal):Promise<AgentPage>;
export function infoFetch(input:Extract<InfoRequest,{action:"purpose"}>):Promise<ProjectPurpose>;
export function infoFetch(input:Extract<InfoRequest,{action:"save"|"delete"}>):Promise<Notebook>;
export async function infoFetch(input:InfoRequest,signal?:AbortSignal) {
  const result=await fetch("/api/v1/plugins/superpowers/http"+PROJECT_INFO,{
    method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal,
    headers:{"Content-Type":"application/json"},body:JSON.stringify(input),
  });
  if(!result.ok)throw Error(String(result.status));
  const data=await result.json();
  if(input.action==="read" || input.action==="agents") {
    const parsed=input.action==="read"?contextDetails.parse(data):agentsResult.parse(data);
    if(parsed.projectId!==input.projectId || parsed.threadId!==input.threadId)throw Error("Selection changed");
    return parsed;
  }
  if(input.action==="status" || input.action==="update" || input.action==="remove-update"){
    const log=statusLog.parse(data);
    if(log.projectId!==input.projectId || (input.action!=="status" && log.revision!==input.revision+1))throw Error("Selection changed");
    return log;
  }
  const parsed=input.action==="purpose"?purposeRecord.parse(data):noteBook.parse(data);
  if(parsed.revision!==input.revision+1)throw Error("Revision changed");
  return parsed;
}
