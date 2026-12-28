// The host already has short message previews for the open pane. Keep the
// text here, never in plugin storage, prompts, drafts or a second model.
type Preview = {
  role: "assistant" | "user";
  messageSeq: number;
  preview: string;
  senderThreadId: string | null;
};
export type WorkPoint = { seq: number; text: string; unavailable?: true };

function prosePrefix(input: string) {
  return input.slice(0, 1200).split(/```|::(?:mcp-app|scene)\{|<script\b/i, 1)[0]!
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\s]+/g, " ").trim();
}

const markdownLink = /!?\[([^\]]*)\]\([^)]*(?:\)|$)/g;
const rawUrl = /(?:https?:\/\/|file:\/\/|data:|@thread:)\S+/gi;

export function conciseUpdate(input: string, limit = 190) {
  return excerpt(prosePrefix(input), limit);
}

function excerpt(line: string, limit: number) {
  if (/^\[bb (?:system|message)|^(?:data:|\{["']|<\/?\w)|\b(?:access[_ -]?token|api[_ -]?key|password|secret|authorization)\s*[:=]|\bbearer\s+\S+|[A-Za-z\d_-]{40,}/i.test(line)) return "";
  const text = line
    .replace(markdownLink, "$1")
    .replace(rawUrl, "")
    .replace(/(?:^|\s)\/{1,2}(?:Users|home|private|tmp)\/\S*/g, "")
    .replace(/^(?:#{1,6}|[-+*>])\s+|\*\*|__|`/g, "")
    // BB flattens Markdown lists into prose in timeline previews.
    .replace(/([.!?。！？])\s+[-•]\s+(?=\p{L})/gu, "$1 ")
    .replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  const head = text.slice(0, limit - 1);
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (sentence > limit * .5) return head.slice(0, sentence + 1);
  const space = head.lastIndexOf(" ");
  return (space > limit * .6 ? head.slice(0, space) : head).trim() + "…";
}

// BB flattens outline previews and can stop mid-word at 200 characters.
// Extract prose, preserving the agent's wording (including failures). A
// sign-off or a collection of links shouldn't displace a substantive answer.
export function summaryText(input: string, limit = 200) {
  const raw = prosePrefix(input);
  const prose = raw.replace(markdownLink, "").replace(rawUrl, "");
  if (!/[\p{L}\p{N}]/u.test(prose)) return "";
  // Keep link labels used in a sentence, drop trailing evidence galleries.
  const clean = raw.replace(/([.!?。！？][*_`]{0,3})\s+(?:!?\[[^\]]*\]\([^)]*(?:\)|$)[\s·|,–—-]*)+$/u, "$1");
  let text = excerpt(clean, limit);
  if (clean.length >= limit && !/[.!?。！？]$/u.test(text)) {
    const end = Array.from(text.matchAll(/[.!?。！？](?=\s|$)/gu)).at(-1);
    if (end) text = text.slice(0, end.index + 1);
    else if (text && !text.endsWith("…")) text = text.slice(0, limit - 1).trimEnd() + "…";
  }
  return /^(?:ok(?:ay)?|done|sure|thanks|got it|all done)[.!…\s]*$/i.test(text) ? "" : text;
}

// Prefer the last useful update per prompt. A stream of progress notes
// shouldn't displace all earlier work.
export function workPoints(prompts: readonly Preview[], replies: readonly Preview[]) {
  const user = prompts.slice(-16).filter(row => row.role === "user" && !row.senderThreadId &&
    Number.isSafeInteger(row.messageSeq) && row.messageSeq > 0 && !/^\[bb /i.test(row.preview));
  const latest = user.at(-1);
  const goal = latest && { seq: latest.messageSeq, text: conciseUpdate(latest.preview) };
  const newestFirst = user.reverse();
  const recent: WorkPoint[] = [];
  let replySeq: number | undefined;
  const turns = new Set<number>();
  for (const row of replies.slice(-32).reverse()) {
    if (row.role !== "assistant" || row.senderThreadId || !Number.isSafeInteger(row.messageSeq) || row.messageSeq <= 0) continue;
    if (/^\[bb /i.test(row.preview)) continue;
    if (latest && row.messageSeq > latest.messageSeq) replySeq ??= row.messageSeq;
    const prompt = newestFirst.find(p => p.messageSeq < row.messageSeq)?.messageSeq ?? 0;
    if (prompt && turns.has(prompt)) continue;
    const text = summaryText(row.preview);
    if (!text || recent.some(point => point.text === text)) continue;
    recent.push({ seq: row.messageSeq, text });
    turns.add(prompt);
    if (recent.length === 3) break;
  }
  // Link- or attachment-only answers are still answers. Keep a jump to
  // the original without repeating the link or calling the turn pending.
  if (replySeq && latest && !turns.has(latest.messageSeq)) {
    recent.unshift({seq:replySeq, text:"No text preview", unavailable:true});
    if (recent.length > 3) recent.pop();
  }
  return { goal: goal?.text ? goal : undefined, requestSeq: latest?.messageSeq, recent };
}
