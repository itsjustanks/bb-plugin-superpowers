// Only these projections are shared with the browser.
export const MAIL_CONTROL = "/bot-mail";
export const MAIL_TOOL = "superpowers_bot_mail";
export type MailAction = "view" | "recover" | "link" | "create" | "check" | "disconnect";
export interface MailPreview { from: string; subject: string; time: string; preview: string }
export interface MailState {
  threadId: string;
  configured: boolean;
  revision: number;
  connection: string | null;
  address: string | null;
  pending: boolean;
  messages?: MailPreview[];
}
