import type { BbPluginApi } from "@get-bb/plugin-sdk";

export async function latestStart(sdk: BbPluginApi["sdk"], threadId: string) {
  // One event normally suffices. A nested agent can start several turns
  // before the parent publishes its next update.
  const query = { threadId, types: ["turn/started"], order: "desc" } as const;
  const [first] = await sdk.threads.events.list({ ...query, limit: 1 });
  if (first?.type !== "turn/started" || first.threadId !== threadId) return;
  if (!first.data.parentToolCallId && first.scope.kind === "turn") return { turnId: first.scope.turnId, startSeq: first.seq };
  let beforeSeq = first.seq;
  for (let page = 0; page < 10; page++) {
    const recent = await sdk.threads.events.list({ ...query, beforeSeq, limit: 100 });
    for (const start of recent) {
      if (start.type === "turn/started" && start.threadId === threadId &&
          start.scope.kind === "turn" && !start.data.parentToolCallId) return { turnId: start.scope.turnId, startSeq: start.seq };
    }
    const last = recent.at(-1);
    if (!last || recent.length < 100 || last.seq >= beforeSeq) return;
    beforeSeq = last.seq;
  }
}
