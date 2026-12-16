// Shared identifiers only. The browser never imports signing or storage code.
export const INBOX_CHANNEL = "assistant-events";
export const INBOX_TOOL = "superpowers_assistant_events";
export const INBOX_PATH = "/assistant-events";
export const CONTROL_PATH = "/assistant-events-control";
export const MAX_EVENTS = 25;
export type InboxAction = "create" | "rotate" | "revoke" | "clear";
export type AssistantEvent = { type: string; reference: string; receivedAt: number };
export type InboxView = {
  threadId: string;
  enabled: boolean;
  endpoint: string | null;
  revision: number;
  events: AssistantEvent[];
};
