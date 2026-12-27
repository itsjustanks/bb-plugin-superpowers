import { z } from "zod";

export const BOT_FORM = "superpowers_bot_form";
export const preferencesRenderer = "bot-preferences";
export const fields = {
  scope:"What should I cover?",
  priority:"What should I focus on first?",
  audience:"Who is this for?",
  format:"How would you like the result?",
};
export const parameters = z.object({
  subject:z.string().trim().min(1).max(80),
  questions:z.array(z.object({
    field:z.enum(["scope","priority","audience","format"]),
    options:z.array(z.string().trim().min(1).max(64)).min(2).max(5),
  }).strict()).min(1).max(3),
}).strict();

// These are preference labels. The host controls all questions, buttons
// and submission text. The form cannot take free text or grant permission.
const unsuitable = /[\p{Cc}\p{Cf}<>]|(?:https?|data|file|javascript):|www\.|@thread:|\b(?:api[ _-]?key|secret|authorization|token|password|passcode|otp|credentials?|approve|authorize|grant access|confirm payment|allow access)\b|[\w-]{36,}/iu;
export function validPreferences(value:z.infer<typeof parameters>) {
  if (unsuitable.test(value.subject)) return false;
  const seen=new Set<string>();
  for (const {field,options} of value.questions) {
    if (seen.has(field) || options.some(label=>unsuitable.test(label))) return false;
    seen.add(field);
    if (new Set(options.map(label=>label.normalize("NFKC").toLowerCase().replace(/\s+/g," "))).size!==options.length)
      return false;
  }
  return true;
}

const id=z.string().regex(/^[a-f0-9]{32}$/);
export const preferencePayload=parameters.extend({id}).refine(validPreferences);
export const preferenceAnswer=z.object({id, indices:z.array(z.number().int().min(0).max(4)).min(1).max(3)}).strict();
