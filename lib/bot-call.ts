import type { useSdk } from "@get-bb/plugin-sdk/app";

type Sdk = ReturnType<typeof useSdk>;
export type CallTarget = { id: string; projectId: string; providerId: string; environmentId: string | null };
export type CallThreads = Pick<Sdk["threads"], "get" | "send" | "timeline"> & {
  interactions: Pick<Sdk["threads"]["interactions"], "list">;
  queuedMessages?: Pick<Sdk["threads"]["queuedMessages"], "list">;
  events: Pick<Sdk["threads"]["events"], "wait" | "list">;
};
type Delivery = Awaited<ReturnType<CallThreads["send"]>>;

export const callProblems = {
  changed: "This bot or its workspace changed. Reopen the bot from the sidebar.",
  busy: "This bot is working on a reply. Your call won’t interrupt it.",
  pending: "The bot needs your answer or approval. Open the chat to respond.",
  queue: "Messages are waiting to run. Check the queue in the chat.",
  error: "The last turn failed. Open the chat to review it.",
  other: "This chat isn’t ready yet. Check again in a moment.",
  unknown: "Couldn’t check the chat. Check again before starting a call.",
};
export type CallProblem = keyof typeof callProblems;

type BotIdentity = Pick<Awaited<ReturnType<CallThreads["get"]>>, keyof CallTarget | "visibility" |
  "parentThreadId" | "lifecycleOwnerThreadId" | "archivedAt" | "deletedAt">;
export function sameBot(live: BotIdentity, target: CallTarget) {
  return live.id === target.id && live.projectId === target.projectId &&
    live.providerId === target.providerId && live.environmentId === target.environmentId &&
    live.visibility === "visible" && !live.parentThreadId && !live.lifecycleOwnerThreadId &&
    live.archivedAt === null && live.deletedAt === null;
}

// BB includes future scheduled posts in queuedMessageCount. Check the exact
// queue only when needed. Never dispatch, reschedule or group those posts.
export async function callProblem(threads: CallThreads, target: CallTarget, signal: AbortSignal): Promise<CallProblem | null> {
  const args = { threadId: target.id, signal };
  try {
    const [live, pending] = await Promise.all([threads.get(args), threads.interactions.list(args)]);
    if (signal.aborted || !sameBot(live, target)) return "changed";
    if (pending.length) return "pending";
    if (live.status === "active") return "busy";
    if (live.status === "error") return "error";
    if (live.status !== "idle") return "other";
    if (live.queuedMessageCount === 0) return null;
    const queue = await threads.queuedMessages?.list(args);
    if (signal.aborted || !queue || queue.length !== live.queuedMessageCount) return "unknown";
    const now = Date.now();
    return queue.every(m => m.threadId === target.id && m.state === "scheduled" &&
      m.waitingOn?.kind === "time" && typeof m.sendAt === "number" && Number.isFinite(m.sendAt) &&
      m.sendAt > now) ? null : "queue";
  } catch { return "unknown"; }
}

export async function checkBot(threads: CallThreads, target: CallTarget, signal: AbortSignal) {
  return await callProblem(threads, target, signal) === null;
}

// "start" requests a new turn without steering an existing one. A waiting
// host or dispatch policy can still queue it. Never retry a queued message.
export async function sendToBot(threads: CallThreads, target: CallTarget, text: string, signal: AbortSignal) {
  const problem = await callProblem(threads, target, signal);
  if (problem || signal.aborted || !text.trim()) return { status: "blocked", problem } as const;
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
async function matchesOpening(threads: Pick<CallThreads, "events">, threadId: string, seq: number, turnId: string, end: number | undefined, signal?: AbortSignal) {
  const [requests, accepted] = await Promise.all([
    threads.events.list({ threadId, afterSeq: seq - 1, beforeSeq: seq + 1, types: ["client/turn/requested"], limit: 1, signal }),
    threads.events.list({ threadId, afterSeq: seq, beforeSeq: end, types: ["turn/input/accepted"], limit: 2, signal }),
  ]);
  const request = requests[0], input = accepted[0];
  return !signal?.aborted && request?.type === "client/turn/requested" && request.seq === seq &&
    request.threadId === threadId && request.data.target.kind === "thread-start" &&
    accepted.length === 1 && input?.type === "turn/input/accepted" && input.threadId === threadId &&
    input.scope.kind === "turn" && input.scope.turnId === turnId && input.data.clientRequestId === request.data.requestId;
}

type Rows = Extract<Awaited<ReturnType<CallThreads["timeline"]>>, {rows: unknown}>["rows"];
// A callback requested from a voice send must still refer to that sole
// user message, including BB's thread-start case. A steer changes the scope.
export async function matchesVoiceSend(threads: Pick<CallThreads, "events">, rows: Rows,
  threadId: string, turnId: string, seq: number, end?: number) {
  const users = rows.filter(row => row.kind === "conversation" && row.role === "user" &&
    row.threadId === threadId && (row.turnId === turnId || row.messageSeq === seq));
  const row = users[0];
  if (users.length !== 1 || row?.kind !== "conversation" || row.role !== "user" ||
      row.messageSeq !== seq || row.turnRequest?.isGrouped || row.turnRequest?.kind === "steer") return false;
  return row.turnId === turnId || (row.turnId === null && await matchesOpening(threads, threadId, seq, turnId, end));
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
