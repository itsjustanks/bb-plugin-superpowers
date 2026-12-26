// A quiet, local hint. Only compare a single short request with title words
// and already-visible prompt previews. No classifier service or transcript.
export type Destination = "child" | "root";
const pivot = /^(?:unrelated(?: (?:question|topic))?|(?:on )?(?:a )?(?:different|another) (?:note|topic|subject)|(?:completely )?(?:new topic|changing (?:the )?subject|switching (?:gears|topics))|off[- ]topic)\b/i;
const side = /^(?:while (?:you['’]re|you are|we['’]re|we are) at it|side (?:task|quest|question|project)|as an aside|related question|in parallel|separately|by the way|btw)\b/i;
const action = /^(?:(?:also|and|now|please|can (?:we|you)|could (?:we|you)|i (?:want|need)(?: you to)?|help me|let['’]s)\s+){0,4}(?:book|write|draft|plan|research|design|create|build|prepare|schedule|organize|organise|audit|compare|film|edit)\b/i;
const continuation = /\b(?:this|that|these|those|same|it|them|earlier|again|instead|above|previous|continue|remaining|existing|keep|follow[- ]?up|still)\b/i;
const filler = new Set(("can you please want need could would should what with have about here there them some from " +
  "that this these those just when which while also like let's into they their more make work project help thread " +
  "another review change create draft task make build right check different using will your yourself now " +
  "does next than need use been new chat server").split(" "));
function words(s: string) {
  return new Set((s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !filler.has(w) && !/^\d+$/.test(w)));
}
export function suggestThread(raw: string, title: string, recent: readonly string[]): Destination | null {
  if (raw.length > 800) return null;
  const text = raw.trim();
  if (text.length < 26 || !/^[\p{L}]/u.test(text) ||
      /(?:\n|\x60|https?:\/\/|@thread:|^continue from\b|^\[bb\b)/i.test(text)) return null;
  const scope = words([title.slice(0, 100), ...recent.slice(-4).map(v => v.slice(0, 200))].join(" "));
  if (!scope.size) return null;
  const request = text.replace(pivot, "").replace(side, "").replace(/^[\s,.:—-]+/, "");
  const content = words(request);
  if (content.size < 3 || request.length < 16) return null;
  if (pivot.test(text)) return "root";
  const overlap = Array.from(content).some(word => scope.has(word));
  if (side.test(text)) return overlap || /^(?:related|in parallel|while)/i.test(text) ? "child" : "root";
  if (!action.test(text) || continuation.test(text)) return null;
  if (overlap) return /^(?:also|and)\b/i.test(text) && content.size >= 5 ? "child" : null;
  return scope.size >= 4 && content.size >= 5 && recent.length > 0 ? "root" : null;
}
