// The host already has short message previews for the open pane. Keep the
// text here, never in plugin storage, prompts, drafts or a second model.
type Preview = {
  role: "assistant" | "user";
  messageSeq: number;
  preview: string;
  senderThreadId: string | null;
};
export type WorkPoint = { seq: number; text: string };

export function conciseUpdate(input: string, limit = 190) {
  const line = input.slice(0, 1200).split(/```|::(?:mcp-app|scene)\{|<script\b/i, 1)[0]!
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\s]+/g, " ").trim();
  if (/^\[bb (?:system|message)|^(?:data:|\{["']|<\/?\w)|\b(?:access[_ -]?token|api[_ -]?key|password|secret|authorization)\s*[:=]|\bbearer\s+\S+|[A-Za-z\d_-]{40,}/i.test(line)) return "";
  const text = line
    .replace(/!?\[([^\]]*)\]\([^)]*(?:\)|$)/g, "$1")
    .replace(/(?:https?:\/\/|file:\/\/|data:|@thread:)\S+/gi, "")
    .replace(/(?:^|\s)\/{1,2}(?:Users|home|private|tmp)\/\S*/g, "")
    .replace(/^(?:#{1,6}|[-+*>])\s+|\*\*|__|`/g, "")
    .replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  const excerpt = text.slice(0, limit - 1);
  const sentence = Math.max(excerpt.lastIndexOf(". "), excerpt.lastIndexOf("! "), excerpt.lastIndexOf("? "));
  if (sentence > limit * .5) return excerpt.slice(0, sentence + 1);
  const space = excerpt.lastIndexOf(" ");
  return (space > limit * .6 ? excerpt.slice(0, space) : excerpt).trim() + "…";
}

// Keep a short timeline of distinct outcomes. Prefer the last update per
// prompt so a stream of progress notes doesn't displace all earlier work.
export function workPoints(prompts: readonly Preview[], replies: readonly Preview[]) {
  const user = prompts.slice(-16).filter(row => row.role === "user" && !row.senderThreadId &&
    Number.isSafeInteger(row.messageSeq) && row.messageSeq > 0 && !/^\[bb /i.test(row.preview));
  const latest = user.at(-1);
  const goal = latest && { seq: latest.messageSeq, text: conciseUpdate(latest.preview) };
  const newestFirst = user.reverse();
  const recent: WorkPoint[] = [];
  const turns = new Set<number>();
  for (const row of replies.slice(-32).reverse()) {
    if (row.role !== "assistant" || row.senderThreadId || !Number.isSafeInteger(row.messageSeq) || row.messageSeq <= 0) continue;
    const prompt = newestFirst.find(p => p.messageSeq < row.messageSeq)?.messageSeq ?? 0;
    if (prompt && turns.has(prompt)) continue;
    const text = conciseUpdate(row.preview);
    if (!text || recent.some(point => point.text === text)) continue;
    recent.push({ seq: row.messageSeq, text });
    turns.add(prompt);
    if (recent.length === 3) break;
  }
  return { goal: goal?.text ? goal : undefined, recent };
}
