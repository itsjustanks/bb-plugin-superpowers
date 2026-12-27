import type { useSdk } from "@get-bb/plugin-sdk/app";
import type { CatalogueChat } from "./artefacts";
import type { VisitRecap } from "./companion-data";
import type { ChatPlan } from "./task-contract";
import { conciseUpdate, summaryText, workPoints } from "./work-so-far";

type Timeline = Awaited<ReturnType<ReturnType<typeof useSdk>["threads"]["timeline"]>>;
type Point = {seq?:number; label:string; text:string};
export type Brief = {points:Point[]; bounded:boolean; text:string};

// Rebuild the short, inspectable brief only when requested. No second copy
// of the transcript or prompts to a provider. A recap is useful only after
// the last visible message, and is never a substitute for a pending request.
export function makeHandoff(chat: CatalogueChat, timeline: Timeline, recap?: VisitRecap|null, plan?: ChatPlan|null): Brief {
  if (!("rows" in timeline)) throw Error("Expected a fresh page");
  let at = chat.latestAttentionAt;
  const previews: Parameters<typeof workPoints>[0][number][] = [];
  for (const row of timeline.rows) {
    if (row.threadId!==chat.id || row.kind!=="conversation" ||
        (row.role==="user" && (row.senderThreadId || row.systemMessageKind)) ||
        !Number.isSafeInteger(row.messageSeq) || row.messageSeq<=0 || typeof row.text!=="string" ||
        /^\s*\[bb /i.test(row.text)) continue;
    at = Math.max(at,row.createdAt);
    previews.push({role:row.role, messageSeq:row.messageSeq,preview:row.text.slice(0,1200),senderThreadId:null});
  }
  const {goal,requestSeq,recent}=workPoints(previews,previews);
  const points:Point[]=[];
  const current = recent[0] && (!requestSeq || recent[0].seq>requestSeq);
  const busy = !chat.isArchived && ["active","starting","stopping"].includes(chat.status);
  const saved = !busy && current && recap?.threadId===chat.id && recap.projectId===chat.projectId &&
    recap.summary && recap.generatedAt && recap.generatedAt>=at && summaryText(recap.summary,420);
  if (goal) points.push({label:"Latest request",...goal});
  if (busy && plan?.live && plan.threadId===chat.id && plan.projectId===chat.projectId) {
    const step=plan.steps.find(s=>s.status==="blocked") ?? plan.steps.find(s=>s.status==="active");
    const text=step && conciseUpdate(step.text);
    if (step && text) points.push({label:step.status==="blocked" ? "Blocked" : "In progress",text});
  }
  if (saved) points.push({label:"Saved recap",text:saved});
  else for (const reply of recent) {
    if (reply.unavailable) continue;
    points.push({label:current && reply===recent[0] ? "Latest update" : "Previous update",
      text:reply.text,seq:reply.seq});
  }
  const state = chat.isArchived ? "Archived chat. Check which original files are still available."
    : busy ? "Work is still running. Verify its outcome before continuing."
    : chat.status==="error" ? "The last run reported an error. Check the original chat."
    : requestSeq && !current ? "No later reply in this view. Check the original chat before continuing."
    : "";
  const reference = "@thread:"+chat.id;
  const title=conciseUpdate(chat.displayTitle,96);
  const text=[
    "Handoff · "+(title ? title+" · " : "")+reference,
    "Historical context only. Check the original chat for the current state and permissions.",
    state,
    ...points.map(row=>row.label+(row.seq ? " ("+reference+"#msg="+row.seq+")" : "")+" — "+row.text),
  ].filter(Boolean).join("\n");
  if (state) points.unshift({label:"Status",text:state});
  return {points,bounded:!!timeline.timelinePage.olderCursor,text};
}
