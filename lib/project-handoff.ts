import type {
  ComposerInsertPart, PluginSidebarProject as Project, PluginSidebarThread as Thread, useSdk,
} from "@get-bb/plugin-sdk/app";
import type { Brief } from "./artifact-handoff";
import { projectKey } from "./project-home";
import { threadIdPattern } from "./provider-sessions";
import { conciseUpdate } from "./work-so-far";

export const HANDOFF_LIMIT=2400;

type Origin=Pick<Thread,"id"|"projectId"|"displayTitle"|"isArchived"|"archivedAt"|"isHidden">;
export function eligibleOrigin(chat:Omit<Origin,"displayTitle"|"isArchived"> & {isArchived?:boolean}) {
  return !chat.isHidden && !chat.isArchived && chat.archivedAt===null &&
    threadIdPattern.test(chat.id) && projectKey.safeParse(chat.projectId).success;
}

// Only the short visible points become editable text. A cross-project handoff
// can omit the original chat (and every message reference) entirely.
export function handoffText(chat:Origin,brief:Brief|null) {
  const title=conciseUpdate(chat.displayTitle,100);
  return [
    title ? "Handoff · "+title : "Handoff",
    "Background only. Verify the current workspace and outstanding work before acting.",
    ...(brief?.points??[]).map(p=>p.label+" — "+p.text),
  ].join("\n").slice(0,HANDOFF_LIMIT);
}

export function continuationDraft(chat:Origin,destination:string,text:string,link:boolean) {
  const body=text.trim();
  if (!eligibleOrigin(chat) || !projectKey.safeParse(destination).success ||
      !body || text.length>HANDOFF_LIMIT) return null;
  // With parts, only an explicit native reference is a mention. Never invoke
  // BB's provider replacement flow or ask it to overwrite a pre-existing draft.
  const initialPrompt:ComposerInsertPart[]=[body];
  if (link) initialPrompt.push("\n\nOriginal chat · ",{
    kind:"thread",threadId:chat.id,projectId:chat.projectId,label:chat.displayTitle,from:0,to:0,
  });
  return {projectId:destination,initialPrompt,focusPrompt:true,placement:{sectionId:null,pinned:false}};
}

type Sdk=ReturnType<typeof useSdk>;
export async function confirmContinuation(sdk:Sdk,source:Origin,target:Project,signal:AbortSignal) {
  signal.throwIfAborted();
  if(!eligibleOrigin(source) || !projectKey.safeParse(target.id).success)return false;
  const [rows,project]=await Promise.all([
    sdk.threads.list({threadIds:[source.id],archived:false,includeHidden:false,limit:1,signal}),
    sdk.projects.get({projectId:target.id,signal}),
  ]);
  signal.throwIfAborted();
  const row=rows[0];
  return !!row && row.id===source.id && row.projectId===source.projectId && row.visibility==="visible" &&
    row.archivedAt===null && row.deletedAt===null && project.id===target.id &&
    (target.isPersonal ? project.kind==="personal" : project.kind==="standard" && project.name===target.name);
}

type Reading=Awaited<ReturnType<Sdk["threads"]["context"]>>["usage"];
export function contextLevel(reading:Reading) {
  if(!reading)return null;
  const {modelContextWindow:limit,usedTokens:used,estimated}=reading;
  if(!Number.isSafeInteger(limit) || limit<=0 || !Number.isSafeInteger(used) || used<0)return null;
  return {used,limit,estimated,percent:Math.min(100,Math.floor(100*used/limit)),high:used/limit>=.8};
}
