import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { z } from "zod";
import { attentionTime } from "./chat-activity";
import { projectKey } from "./project-home";

export const PROJECT_PROGRESS = "/project-progress";
const limit = 3;
const chat = z.object({
  id: z.string().regex(/^thr_[\w-]{1,128}$/),
  at: z.number().int().nonnegative().max(8640000000000000),
}).strict();
export const progressRequest = z.object({
  projectId: projectKey,
  chats: z.array(chat).min(1).max(limit),
}).strict().refine(({chats}) => new Set(chats.map(t => t.id)).size === chats.length);
export const progressReply = z.object({
  projectId: projectKey,
  rows: z.array(chat.extend({
    source: z.enum(["recap","reply"]), text: z.string().trim().min(1).max(240),
  })).max(limit),
}).strict();
export type ProgressRow = z.infer<typeof progressReply>["rows"][number];

// A rename or a pinned lead shouldn't push recent results out of the sample.
// Use the same durable activity clock as the sidebar, including child finishes.
export function progressChats(projectId:string, threads:Thread[], leadId?:string) {
  const recent: Thread[] = [];
  for (const t of threads) {
    if (t.projectId!==projectId || t.isHidden || t.isArchived || t.archivedAt!=null ||
        t.status==="pending" || recent.some(row=>row.id===t.id)) continue;
    recent.push(t);
    recent.sort((a,b)=>attentionTime(b)-attentionTime(a) ||
      Number(b.id===leadId)-Number(a.id===leadId) || a.id.localeCompare(b.id));
    if (recent.length>limit) recent.pop();
  }
  return recent;
}
