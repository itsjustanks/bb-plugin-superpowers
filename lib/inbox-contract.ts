import { z } from "zod";
import { MAX_EVENTS } from "./assistant-events";

const threadId = z.string().regex(/^[\w-]{1,160}$/);
const endpoint = z.string().regex(/^[a-f0-9]{40}$/);
const revision = z.number().int().nonnegative();
const target = z.object({ threadId }).strict();
export const inboxCommand = z.union([
  target.extend({ action: z.literal("view") }),
  target.extend({ action: z.enum(["create", "rotate", "revoke", "clear"]), endpoint: endpoint.nullable(), revision }),
]);
// Notifications are references. Customer text, URLs, chat IDs and prompts have no field.
export const eventPayload = z.object({
  type: z.string().regex(/^[a-z][a-z0-9_-]{0,23}(?:\.[a-z][a-z0-9_-]{0,23}){1,2}$/),
  reference: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
    .refine(v => !/^(?:sk[-_]|ck_|gh[pousr]_|github_pat_|xox[baprs]-|eyJ|whsec_|thr_)/i.test(v)),
}).strict();
const events = z.array(eventPayload.extend({ receivedAt: z.number().int().nonnegative() })).max(MAX_EVENTS);
export const savedInbox = target.extend({
  endpoint, revision, events,
  receipts: z.array(z.object({ hash: z.string().regex(/^[a-f0-9]{64}$/), until: z.number().int().positive() }).strict()).max(180),
});
export const inboxRpc = {
  // The sidebar receives counts only. URLs and event references require
  // the owner HTTP handler or the thread-bound agent tool.
  assistant_inboxes: { input: z.null(), output: z.array(target.extend({
    count: z.number().int().min(0).max(MAX_EVENTS),
  })) },
};
