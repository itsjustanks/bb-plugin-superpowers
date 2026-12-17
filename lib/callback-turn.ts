import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { assistantTarget } from "./assistant-context";
import { matchesVoiceSend, sameBot, spokenExcerpt } from "./bot-call";
import type { CallbackAnchor, StoredCallback } from "./callback-contract";
import { latestStart } from "./turn-events";

type Sdk = BbPluginApi["sdk"];
type Cursor = { anchorId: string; anchorSeq: number };
type Origin = Pick<StoredCallback, "target" | "sentSeq">;
function readPage(sdk: Sdk, threadId: string, cursor: Cursor | null) {
  return sdk.threads.timeline({
    threadId, segmentLimit: cursor ? 12 : 4, includeNestedRows: false, deferContent: true,
    ...(cursor ? {beforeAnchorId:cursor.anchorId, beforeAnchorSeq:cursor.anchorSeq} : {}),
  });
}

// Only follow cursors issued by BB. Normally the reply is on page one.
// After a long absence skip newer pages without holding their bodies.
async function replyRows(sdk: Sdk, threadId: string, turnId: string, boundary: number) {
  let cursor: Cursor | null = null;
  for (let page = 0; page < 10; page++) {
    const { rows, timelinePage } = await readPage(sdk, threadId, cursor);
    if (rows.some(row => row.kind === "conversation" && row.threadId === threadId &&
        (row.turnId === turnId || row.messageSeq <= boundary))) return rows;
    const next: Cursor | null | undefined = timelinePage?.olderCursor;
    if (!next || (cursor && next.anchorSeq === cursor.anchorSeq && next.anchorId === cursor.anchorId)) break;
    cursor = next;
  }
  return [];
}

// Idle and failure notifications belong to the thread. Use them only to
// wake up, never to choose the reply. A subsequent turn may already be live.
async function completed(sdk: Sdk, threadId: string, { turnId, startSeq }: CallbackAnchor) {
  let afterSeq = startSeq;
  for (let page = 0; page < 10; page++) {
    const events = await sdk.threads.events.list({
      threadId, types: ["turn/completed"], afterSeq, order: "asc", limit: 100,
    });
    for (const event of events) {
      if (event.type === "turn/completed" && event.scope.kind === "turn" && event.threadId === threadId &&
          event.seq > startSeq && event.scope.turnId === turnId) return event;
    }
    const last = events.at(-1);
    if (!last || events.length < 100 || last.seq <= afterSeq) return;
    afterSeq = last.seq;
  }
  throw Error("Could not verify this turn.");
}

export async function currentReply(sdk: Sdk, { target, sentSeq }: Origin) {
  const threadId = target.id;
  const bot = await assistantTarget(sdk, threadId);
  if (!sameBot(bot, target) || bot.status !== "active" || bot.hasPendingInteraction) return;
  const marker = await latestStart(sdk, threadId);
  if (!marker || await completed(sdk, threadId, marker)) return;
  if (sentSeq !== null) {
    const rows = await replyRows(sdk, threadId, marker.turnId, sentSeq);
    if (!await matchesVoiceSend(sdk.threads, rows, threadId, marker.turnId, sentSeq)) return;
  }
  return marker;
}

export async function finishedReply(sdk: Sdk, entry: StoredCallback): Promise<StoredCallback["result"]> {
  const { target: { id: threadId }, sentSeq, turnId, startSeq } = entry;
  const event = await completed(sdk, threadId, entry);
  if (!event) {
    const latest = await latestStart(sdk, threadId);
    // A lost completion cannot follow a bot into a new top-level turn.
    if (latest && latest.startSeq > startSeq && latest.turnId !== turnId)
      return {finishedAt: Date.now(), messageSeq: null, state: "missed"};
    return null;
  }
  const failed = { finishedAt: event.createdAt, messageSeq: null, state: "missed" } as const;
  if (event.data.status !== "completed") return failed;
  const rows = await replyRows(sdk, threadId, turnId, event.seq);
  if (sentSeq !== null && !await matchesVoiceSend(sdk.threads, rows, threadId, turnId, sentSeq, event.seq))
    return failed;
  let messageSeq: number | null = null;
  for (const row of rows) {
    if (row.kind === "conversation" && row.role === "assistant" && row.threadId === threadId &&
        row.turnId === turnId && row.messageSeq > Math.max(startSeq, sentSeq ?? 0, messageSeq ?? 0) &&
        row.messageSeq <= event.seq) messageSeq = row.messageSeq;
  }
  return messageSeq === null ? failed : { finishedAt: event.createdAt, messageSeq, state: "incoming" };
}

export async function callbackExcerpt(sdk: Sdk, entry: StoredCallback) {
  const threadId = entry.target.id;
  const seq = entry.result?.messageSeq;
  if (!seq) return null;
  const { message } = await sdk.threads.message({ threadId, seq, before: 0, after: 0 });
  if (message.kind !== "conversation" || message.role !== "assistant" || message.threadId !== threadId ||
      message.turnId !== entry.turnId || message.messageSeq !== seq) return null;
  return spokenExcerpt(message.text) || null;
}
