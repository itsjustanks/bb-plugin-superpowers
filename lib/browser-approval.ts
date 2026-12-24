import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { randomBytes } from "node:crypto";
import { browserStep, reviewId, reviewUsage } from "./browser-review";
import { visibleThreads } from "./assistant-context";
import { latestStart } from "./turn-events";

const refused = {exitCode:1,stderr:"No approval. Stop. Do not perform or retry this action."};

// This is the agent's proposal, not an execution permission or a substitute for
// BB's own approval. There is no browser invocation in this handler.
export async function requestBrowserReview(bb:BbPluginApi,args:readonly string[],
  ctx:{projectId?:string|null;threadId?:string|null;signal?:AbortSignal}) {
  const {threadId,projectId,signal} = ctx;
  const step = browserStep(args);
  if (!step) return {exitCode:1,stderr:"Review public actions only. Leave sensitive input to the user. Usage: " + reviewUsage};
  if (!bb.ui?.requestInput || !threadId || !projectId || signal?.aborted) return refused;
  const current = async () => {
    const thread = (await visibleThreads(bb.sdk,[threadId],"chat")).get(threadId);
    if (thread?.projectId !== projectId || thread.status !== "active") return;
    const turn = await latestStart(bb.sdk,threadId);
    if (turn) return JSON.stringify([thread.environmentId,thread.providerId,turn.turnId,turn.startSeq]);
  };
  try {
    const key = await current();
    if (!key || signal?.aborted) return refused;
    const id = randomBytes(16).toString("hex");
    const limit = 120_000;
    const expires = Date.now()+limit;
    const reply = await bb.ui.requestInput({
      threadId,rendererId:reviewId,title:"Review browser action",payload:{id,...step},timeoutMs:limit,
      describeSubmission: value => ({title:value === id ? "Reviewed one browser action" : "Declined browser action"}),
    },{signal});
    if (reply.outcome !== "submitted" || reply.value !== id || await current() !== key ||
        signal?.aborted || Date.now() >= expires) return refused;
    return {exitCode:0,stdout:"Reviewed this action once. Verify the same origin and exact target before acting. Respect all native approvals. Stop if anything changed."};
  } catch { return refused; }
}
