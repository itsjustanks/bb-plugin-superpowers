import type { PluginComposerApi,PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { ownsDraft,type DraftOwner } from "./composer-action";
import { threadIdPattern } from "./provider-sessions";

export const CHECK_IN_LIMIT=5;
export const checkInPrompt="Review the latest relevant updates in these chats. Start with a short project status draft covering verified progress, blockers and the next decision. Separate ongoing work from completed work. Leave running work with its current owner.";

// Use one synchronous append, including the native mentions, after checking
// the current panel and every selected row. No provider calls or chat bodies.
export function appendCheckIn(
  composer:PluginComposerApi,owner:DraftOwner,threads:readonly Thread[],ids:readonly string[],
) {
  if (!ids.length || ids.length>CHECK_IN_LIMIT || new Set(ids).size!==ids.length) return false;
  if (!ownsDraft(composer,owner) || composer.isSubmitting) return false;
  const visible=new Map(threads.filter(t=>t.projectId===owner.projectId && !t.isHidden && !t.isArchived && t.archivedAt==null)
    .map(t=>[t.id,t]));
  if (!visible.has(owner.threadId)) return false;
  const prior=composer.text;
  const gap=!prior || prior.endsWith("\n\n") ? "" : prior.endsWith("\n") ? "\n" : "\n\n";
  const refs=[];
  for(const id of ids) {
    const t=visible.get(id);
    if (!threadIdPattern.test(id) || !t || id===owner.threadId) return false;
    refs.push("\n",{kind:"thread" as const,threadId:t.id,projectId:t.projectId,
      label:t.displayTitle,from:0,to:0});
  }
  composer.insert([gap+checkInPrompt,...refs],{at:"end"});
  return true;
}
