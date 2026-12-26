// Backend only. Project the small part of each optional plugin's response
// used in the app. These reads never create a recap, memory or automation.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { appList } from "./assistant-contract";
import { assistantApps, assistantTarget, threadBrief, visibleThreads } from "./assistant-context";
import { NOTES_LIMIT } from "./assistant-rules";

type Host = BbPluginApi["sdk"];
const id = z.string().regex(/^[\w-]{1,160}$/);
const target = z.object({ threadId: id, projectId: id }).strict();
type Target = z.infer<typeof target>;
const stamp = z.number().int().nonnegative().max(8640000000000000);
const result = z.enum(["running", "succeeded", "failed", "skipped"]).nullable();
const scope = z.enum(["global","project"]);
const memory = z.object({
  scope, name: z.string().max(120), summary: z.string().max(320), updatedAt: stamp,
}).strict();
const schedule = z.object({
  name: z.string().max(120), enabled: z.boolean(), nextRunAt: stamp.nullable(), lastRunStatus: result,
}).strict();
export const companionRpc = {
  thread_apps: { input: target, output: appList.extend({ projectId: id }) },
  visit_recap: { input: target,
    output: target.extend({ summary: z.string().max(NOTES_LIMIT).nullable(), generatedAt: stamp.nullable() }) },
  bot_memories: { input: target, output: target.extend({ total: z.number().int(), rows: z.array(memory).max(12) }) },
  bot_schedules: { input: target, output: target.extend({ total: z.number().int(), rows: z.array(schedule).max(24) }) },
};
export type MemoryList = z.infer<typeof companionRpc.bot_memories.output>;
export type ScheduleList = z.infer<typeof companionRpc.bot_schedules.output>;
export type VisitRecap = z.infer<typeof companionRpc.visit_recap.output>;

const memories = z.object({ memories: z.array(z.object({
  sourceThreadId: z.string().nullable(), scope, projectId: z.string().nullable(),
  name: z.string(), summary: z.string(), updatedAt: stamp, pinned: z.boolean().optional(),
})) });
export async function readMemorySummaries(sdk: Host) {
  const data = await sdk.plugins.callRpc({
    pluginId:"memory", method:"listMemories", input:null, outputSchema:memories,
  }).catch(() => { throw Error("Memory unavailable."); });
  return data.memories;
}
const schedules = z.array(z.object({
  projectId: z.string(), name: z.string(), enabled: z.boolean(), nextRunAt: stamp.nullable(),
  lastRunStatus: result, execution: z.object({mode: z.string(), targetThreadId: z.string().optional()}),
}));
export function plain(text: string, max = 120) {
  return text.slice(0, max * 3).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\s]+/g," ").trim().slice(0,max);
}

export function companionReads(sdk: Host) {
  async function verify({ threadId, projectId }: Target, root: boolean) {
    const row = root ? await assistantTarget(sdk, threadId) : (await visibleThreads(sdk, [threadId], "chat")).get(threadId);
    if (!row || row.projectId !== projectId) throw Error("Chat unavailable.");
    return row;
  }
  return {
    async thread_apps(input: Target) {
      const row = await verify(input, false);
      const result = await assistantApps(sdk, row);
      const current = await verify(input, false);
      if (row.providerId !== current.providerId || row.environmentId !== current.environmentId ||
        row.environmentHostId !== current.environmentHostId || row.environmentPath !== current.environmentPath) {
        throw Error("The chat moved. Refresh connections.");
      }
      return { ...result, projectId: current.projectId };
    },
    async visit_recap(input: Target): Promise<VisitRecap> {
      const row = await verify(input, false);
      const { summary, generatedAt } = await threadBrief(sdk,row);
      await verify(input, false);
      return { ...input, summary, generatedAt };
    },
    async bot_memories(input: Target): Promise<MemoryList> {
      await verify(input, true);
      // Memory has no per-thread query. Do not call on mount. Its full details,
      // tags, unrelated projects and records without provenance stay out of BB's UI.
      const rows = await readMemorySummaries(sdk);
      const matches = rows.filter(m => m.sourceThreadId === input.threadId &&
        (m.scope === "global" ? m.projectId === null : m.projectId === input.projectId))
        .sort((a,b) => b.updatedAt - a.updatedAt);
      await verify(input, true);
      return { ...input, total: matches.length, rows: matches.slice(0,12).map(m => ({
        name: plain(m.name), summary: plain(m.summary,320), scope:m.scope, updatedAt:m.updatedAt,
      })) };
    },
    async bot_schedules(input: Target): Promise<ScheduleList> {
      await verify(input, true);
      const data = await sdk.plugins.callRpc({
        pluginId:"automations", method:"automations_list", input:{ targetThreadId: input.threadId }, outputSchema:schedules,
      }).catch(() => { throw Error("Schedules unavailable."); });
      const matches = data.filter(row => row.execution.mode === "agent" &&
        row.execution.targetThreadId === input.threadId && row.projectId === input.projectId)
        .sort((a,b) => Number(b.enabled) - Number(a.enabled) ||
          (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity));
      await verify(input, true);
      return { ...input, total: matches.length, rows: matches.slice(0,24).map(row => ({
        name:plain(row.name), enabled:row.enabled, nextRunAt:row.nextRunAt, lastRunStatus:row.lastRunStatus,
      })) };
    },
  };
}
