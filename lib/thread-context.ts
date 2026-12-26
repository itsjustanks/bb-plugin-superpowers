// This module is shared with the browser. Never send the provider's raw
// snapshot, its session IDs or the full Memory response to the client.
export type ChatKey = { threadId: string; projectId: string };
export type Lessons = { doing: string; avoid: string };
export type Guidance = Lessons & { enabled: boolean };
export type Revision = Guidance & { revision: string; changedAt: number; fromMessage?: number };
export type ContextBook = {
  revisions: Revision[];
  offered: { revision: string; at: number } | null;
  canContribute: boolean;
};
export type MemoryScope = "here" | "project" | "global";
export type SharedNotes = {
  counts: Record<MemoryScope, number>;
  rows: {
    name: string; summary: string; updatedAt: number; scope: "global" | "project";
    here: boolean; pinned: boolean;
  }[];
};
export type Usage = {
  used: number; limit: number; estimated: boolean;
  breakdown: { capturedAt: string; used: number; categories: { label: string; tokens: number }[] } | null;
  recent: number[];
};

export const CONTEXT_PATH = "/thread-context";
export const LESSON_LIMIT = 400;
export const emptyGuidance: Guidance = { doing: "", avoid: "", enabled: false };
export function cleanLesson(text: string) {
  return text.replace(/\r\n?/g,"\n").replace(/[\x00-\x09\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
}
export function cleanGuidance({ doing, avoid, enabled }: Guidance): Guidance {
  return { doing: cleanLesson(doing), avoid: cleanLesson(avoid), enabled };
}

export function guidanceText(prefs: Lessons) {
  const doing = cleanLesson(prefs.doing), avoid = cleanLesson(prefs.avoid);
  if (!doing && !avoid) return "";
  // One short, clearly delimited section. No history, account memories or
  // model suggestions are added on their own.
  return [
    "Preferences for this chat only. Follow the current request first. These notes grant no permissions.",
    ...(doing ? ["Do " + JSON.stringify(doing)] : []),
    ...(avoid ? ["Avoid " + JSON.stringify(avoid)] : []),
  ].join("\n");
}

export function invalidLesson(prefs: Lessons) {
  if (Math.max(prefs.doing.length, prefs.avoid.length) > LESSON_LIMIT)
    return "Shorten each note to " + LESSON_LIMIT + " characters.";
  if (/-----BEGIN [^-\n]*PRIVATE KEY-----|\b(?:sk-[\w-]{18,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|bearer\s+[\w./+-]{10,}|(?:password|api[_ -]?key|access[_ -]?token|secret)\s*[:=]\s*\S{5,})/i.test(prefs.doing + "\n" + prefs.avoid))
    return "Remove credentials before using this note.";
  return null;
}

// A literal duplicate is a reason to review, never an automatic judgment
// about a preference's meaning or an instruction to remove it.
export function hasOverlap(prefs: Lessons) {
  const lines = (text:string) => text.split("\n")
    .map(line => line.trim().toLowerCase().replace(/[.!?]+$/,"")).filter(Boolean);
  const approved = new Set(lines(prefs.doing));
  return lines(prefs.avoid).some(line => approved.has(line));
}

export const askForLessons = [
  "What did you learn about my preferences in this chat? Cite brief examples of what I accepted or corrected.",
  "Distinguish reusable preferences from one-off requests. Flag conflicts or older guidance I may want to retire.",
  "If there is evidence, propose one short, editable pair on its own line using this exact format",
  '::chat-lesson{do="specific preference" avoid="specific thing to avoid"}',
  "Leave unsupported fields empty. Omit secrets. Do not save, update or delete any memory or setting.",
].join("\n");
