import { z } from "zod";
import type { MailPreview } from "./agent-mail-contract";

export const address = z.string().trim().toLowerCase().max(254).email();
const identity = z.object({
  inbox_id: address, email: address, pod_id: z.string().min(1).max(256),
  created_at: z.string().min(1).max(64),
});
export const mailLink = identity.extend({
  threadId: z.string(), projectId: z.string(), connection: z.string().uuid(),
}).strict();
export type MailLink = z.infer<typeof mailLink>;
// AgentMail "inactive" is an idle but functional address. "deactivated" is disabled.
const inbox = identity.extend({ status:z.enum(["active","inactive"]).optional(), client_id:z.string().nullish() });
const listing = z.object({messages:z.array(z.object({
  inbox_id: address, labels:z.array(z.string()), timestamp:z.string().datetime({offset:true}),
  from:z.string(), subject:z.string().nullish(), preview:z.string().nullish(),
})).max(25)});
const skipped = new Set(["spam","sent","trash","draft","blocked","unauthenticated","quarantined"]);
const cap = 256 * 1024;

// A static origin, no user-supplied URLs, no redirects, no retries. Never
// reflect upstream responses, errors or headers in either the UI or a tool.
async function request(key: string, path: string, signal: AbortSignal, create?: {username:string; client_id:string}) {
  const response = await fetch("https://api.agentmail.to/v0/inboxes" + path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    method: create ? "POST" : "GET", redirect: "error", cache: "no-store", credentials: "omit",
    headers: {Authorization:"Bearer " + key, Accept:"application/json", ...(create && {"Content-Type":"application/json"})},
    ...(create && {body:JSON.stringify(create)}),
  });
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > cap ||
    response.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    await response.body?.cancel();
    throw Error();
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > cap || signal.aborted) throw Error();
      parts.push(value);
    }
    return JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(Buffer.concat(parts))) as unknown;
  } finally { await reader.cancel().catch(() => {}); }
}

export function creatable(email: string) {
  return /^[a-z0-9][a-z0-9_-]{1,62}[a-z0-9]@agentmail\.to$/.test(email);
}

export async function identifyInbox(key: string, email: string, signal: AbortSignal,
  intent?: {action:"create" | "recover"; clientId:string}) {
  const create = intent?.action === "create";
  if (create && !creatable(email)) throw Error();
  const data = await request(key, create ? "" : "/" + encodeURIComponent(email), signal,
    create ? {username:email.split("@")[0]!, client_id:intent.clientId} : undefined);
  const verified = inbox.parse(data);
  if (verified.email !== email) throw Error();
  if (intent && (intent.action === "recover" || verified.client_id) && verified.client_id !== intent.clientId) throw Error();
  return identity.parse(verified);
}

const clean = (s: string, limit: number) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g," ")
  .replace(/\s+/g," ").trim().slice(0,limit);
export async function recentMail(key: string, link: MailLink, signal: AbortSignal): Promise<MailPreview[]> {
  // An inbox ID can be an old primary address. Refuse re-created addresses,
  // account changes, disabled inboxes and aliases that changed owners.
  const current = await identifyInbox(key, link.email, signal);
  if (current.inbox_id !== link.inbox_id || current.pod_id !== link.pod_id ||
    current.created_at !== link.created_at || signal.aborted) throw Error();
  const path = "/" + encodeURIComponent(link.inbox_id) +
    "/messages?limit=25&include_spam=false&include_blocked=false&include_unauthenticated=false&include_trash=false";
  const data = listing.parse(await request(key, path, signal));
  if (data.messages.some(row => row.inbox_id !== link.inbox_id)) throw Error();
  return data.messages.filter(m => !m.labels.some(label => skipped.has(label.toLowerCase()))).slice(0,5).map(m => ({
    from:clean(m.from,100), subject:clean(m.subject ?? "",140), time:m.timestamp,
    preview:clean(m.preview ?? "",180),
  }));
}
