// Composer Predictions' read-only "get" is a lookup in its current state.
// Never call "ensure" or "regenerate" from the sidebar: those can start work.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { visibleThreads } from "./assistant-context";
import { REPLY_BATCH } from "./chat-activity";

const id = z.string().regex(/^[\w-]{1,160}$/);
const prediction = z.object({
  threadId: id,
  status: z.enum(["idle", "generating", "ready", "dismissed", "abstained", "error"]),
  updatedAt: z.number().int().nonnegative(),
});
export const replyRpc = {
  reply_status: {
    input: z.object({ ids: z.array(id).min(1).max(REPLY_BATCH) }).strict(),
    output: z.object({ available: z.boolean(), ready: z.array(id), generating: z.array(id) }).strict(),
  },
};

type Host = BbPluginApi["sdk"];
export async function replyStatus(sdk: Host, { ids }: { ids: string[] }) {
  const rows = await visibleThreads(sdk, [...new Set(ids)], "chat");
  const ready: string[] = [];
  const generating: string[] = [];
  for (const row of rows.values()) {
    if (row.status !== "idle" || row.hasPendingInteraction || row.queuedWork !== "none") continue;
    try {
      const result = await sdk.plugins.callRpc({
        pluginId: "composer-predictions", method: "get", input: { threadId: row.id }, outputSchema: prediction,
      });
      if (result.threadId !== row.id || result.updatedAt < row.latestAttentionAt) continue;
      if (result.status === "ready") ready.push(row.id);
      if (result.status === "generating") generating.push(row.id);
    } catch {
      // Optional plugin missing or incompatible. Do not probe each remaining row.
      return { available: false, ready: [], generating: [] };
    }
  }
  return { available: true, ready, generating };
}
