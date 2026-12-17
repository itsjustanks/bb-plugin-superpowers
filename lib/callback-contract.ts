import { z } from "zod";
import { threadIdPattern } from "./provider-sessions";

export const CALLBACK_PATH = "/bot-callbacks";
export const CALLBACK_CHANNEL = "bot-callbacks";
export const RING_MS = 30_000;
export const MAX_VOICEMAILS = 3;
export const CALLBACK_TTL = 7 * 86_400_000;

const seq = z.number().int().positive();
const key = z.string().min(1).max(256);
const target = z.object({
  id: z.string().regex(threadIdPattern), projectId: key, providerId: key, environmentId: key.nullable(),
}).strict();
const id = z.string().regex(/^[a-f0-9]{32}$/);
const anchor = { turnId: key, startSeq: seq };
const origin = { target, sentSeq: seq.nullable() };

export const callbackCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }).strict(),
  z.object({ action: z.literal("phone-status") }).strict(),
  z.object({ action: z.literal("test-alert"), confirm: z.literal("all-enabled-devices") }).strict(),
  z.object({ action: z.literal("current"), ...origin }).strict(),
  z.object({ action: z.literal("arm"), ...origin, ...anchor, notify: z.boolean() }).strict(),
  z.object({ action: z.literal("cancel"), id }).strict(),
  z.object({ action: z.literal("later"), id }).strict(),
  z.object({ action: z.literal("read"), id }).strict(),
  z.object({ action: z.literal("clear"), id }).strict(),
]);
export type CallbackCommand = z.infer<typeof callbackCommand>;
export type CallbackAnchor = { turnId: string; startSeq: number };

// Store only pointers. The original conversation owns the text and retention.
export const storedCallback = z.object({
  ...origin, ...anchor, id, notify: z.boolean(), requestedAt: seq,
  result: z.object({
    finishedAt: seq, messageSeq: seq.nullable(), state: z.enum(["incoming", "missed", "read"]),
  }).strict().nullable(),
}).strict();
export type StoredCallback = z.infer<typeof storedCallback>;
export type CallbackSummary = {
  id: string; threadId: string; name: string; notify: boolean;
  state: "waiting" | "incoming" | "missed" | "read";
  time: number; remainingMs: number; messageSeq: number | null;
};
export type CallbackNote = { id: string; note: string | null };
export type PhoneStatus =
  | { state: "enabled"; ios: number; android: number }
  | { state: "off" | "unavailable" };
export type TestAlert = { state: "accepted" | "unconfirmed" | "unavailable" | "cooldown" };
