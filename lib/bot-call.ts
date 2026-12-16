import type { useSdk } from "@get-bb/plugin-sdk/app";

type Sdk = ReturnType<typeof useSdk>;
export type CallTarget = { id: string; projectId: string; providerId: string; environmentId: string | null };
export type CallThreads = Pick<Sdk["threads"], "get" | "send" | "timeline"> & {
  interactions: Pick<Sdk["threads"]["interactions"], "list">;
  events: Pick<Sdk["threads"]["events"], "wait" | "list">;
};
type Delivery = Awaited<ReturnType<CallThreads["send"]>>;

// "start" requests a new turn without steering an existing one. A waiting
// host or dispatch policy can still queue it. Never retry a queued message.
export async function checkBot(threads: CallThreads, target: CallTarget, signal: AbortSignal) {
  const args = { threadId: target.id, signal };
  const [live, pending] = await Promise.all([threads.get(args), threads.interactions.list(args)]);
  return !signal.aborted && live.id === target.id && live.projectId === target.projectId &&
    live.providerId === target.providerId && live.environmentId === target.environmentId &&
    live.visibility === "visible" && !live.parentThreadId && !live.lifecycleOwnerThreadId &&
    live.archivedAt === null && live.deletedAt === null && live.status === "idle" &&
    live.queuedMessageCount === 0 && pending.length === 0;
}

export async function sendToBot(threads: CallThreads, target: CallTarget, text: string, signal: AbortSignal) {
  const ready = await checkBot(threads, target, signal).catch(() => false);
  if (!ready || signal.aborted || !text.trim()) return { status: "blocked" } as const;
  let receipt: Delivery;
  try {
    receipt = await threads.send({ threadId: target.id, mode: "start", input: [{ type: "text", text: text.trim(), mentions: [] }] });
  } catch {
    // Network failure might come after admission. Never retry automatically.
    return { status: "uncertain" } as const;
  }
  if (receipt.delivery === "queued") return { status: "queued" } as const;
  if (receipt.messageSequence === null) return { status: "untracked" } as const;
  return { status: "sent", seq: receipt.messageSequence } as const;
}

// BB leaves the first user row's turnId null when a session starts. Only
// accept it if the exact request sequence links to an accepted turn.
async function matchesOpening(threads: CallThreads, threadId: string, seq: number, turnId: string, end: number, signal: AbortSignal) {
  const [requests, accepted] = await Promise.all([
    threads.events.list({ threadId, afterSeq: seq - 1, beforeSeq: seq + 1, types: ["client/turn/requested"], limit: 1, signal }),
    threads.events.list({ threadId, afterSeq: seq, beforeSeq: end, types: ["turn/input/accepted"], limit: 2, signal }),
  ]);
  const request = requests[0], input = accepted[0];
  return !signal.aborted && request?.type === "client/turn/requested" && request.seq === seq &&
    request.threadId === threadId && request.data.target.kind === "thread-start" &&
    accepted.length === 1 && input?.type === "turn/input/accepted" && input.threadId === threadId &&
    input.scope.kind === "turn" && input.scope.turnId === turnId && input.data.clientRequestId === request.data.requestId;
}

// A completion is a wake-up, not proof that a reply belongs to this call.
// Only speak the final top-level answer to this exact, sole user message.
export async function waitForBot(threads: CallThreads, threadId: string, seq: number, signal: AbortSignal) {
  for (let attempt = 0; attempt < 50 && !signal.aborted; attempt++) {
    const event = await threads.events.wait({
      threadId, type: "turn/completed", afterSeq: seq, waitMs: 12_000, signal,
    });
    if (signal.aborted) return null;
    if (!event) {
      // Allow up to ten minutes for tool-heavy turns, only while active.
      if (attempt >= 9 && (attempt + 1) % 5 === 0) {
        const [live, pending] = await Promise.all([
          threads.get({ threadId, signal }), threads.interactions.list({ threadId, signal }),
        ]);
        if (live.id !== threadId || live.status !== "active" || live.archivedAt !== null ||
            live.deletedAt !== null || live.visibility !== "visible" || pending.length) return null;
      }
      continue;
    }
    if (event.type !== "turn/completed" || event.threadId !== threadId || event.scope.kind !== "turn" ||
        event.seq <= seq || event.data.status !== "completed") return null;
    const { turnId } = event.scope;
    // Bounded page. No previous-chat search, raw tool content or transcript polling.
    const { rows } = await threads.timeline({
      threadId, segmentLimit: 2, includeNestedRows: false, deferContent: true, signal,
    });
    if (signal.aborted) return null;
    let ours = false;
    let answer: string | null = null;
    for (const row of rows) {
      if (row.kind !== "conversation" || row.threadId !== threadId) continue;
      if (row.turnId !== turnId) {
        if (row.role !== "user" || row.turnId !== null || row.messageSeq !== seq) continue;
        if (!await matchesOpening(threads, threadId, seq, turnId, event.seq, signal)) return null;
      }
      if (row.role === "user") {
        if (ours || row.messageSeq !== seq || row.turnRequest?.isGrouped) return null;
        ours = true;
      } else if (ours && row.messageSeq > seq && row.messageSeq <= event.seq) {
        answer = row.text.trim();
      }
    }
    return answer || null;
  }
  return null;
}

// Read a short, plain excerpt. Leave code, links, cards and long answers
// in the conversation. This is a speech formatter, not a secret scanner.
export function spokenExcerpt(answer: string) {
  const text = answer.slice(0, 6000)
    .replace(/(?:```|~~~)[\s\S]*?(?:```|~~~|$)/g, " ")
    .replace(/!\[[^\]\n]*\]\([^\n)]*\)/g, " ")
    .replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, "$1")
    .replace(/https?:\/\/\S+|@thread:\S+|\b[\w-]{32,}\b/gi, " ")
    .replace(/^[ \t]*[>#*-]+[ \t]*/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ").trim();
  if (text.length <= 480 && answer.length <= 6000) return text;
  const prefix = text.slice(0, 440);
  const end = Math.max(prefix.lastIndexOf(". "), prefix.lastIndexOf("! "), prefix.lastIndexOf("? "));
  return (end > 60 ? prefix.slice(0, end + 1) : prefix.replace(/\s+\S*$/, "") + "…") +
    " More in the chat.";
}
