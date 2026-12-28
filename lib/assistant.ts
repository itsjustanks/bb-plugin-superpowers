import type { ColorId } from "./colors";

export const ASSISTANT_CHANNEL = "assistant-card";
// Keep existing installations valid. BB stores this setting as a single string.
// One thread id is also a valid ordered list with one element.
export const MAX_SHORTCUTS = 36;
export function shortcutIds(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw || raw.length > MAX_SHORTCUTS * 161) return [];
  const ids = [...new Set(raw.split(",").map(id => id.trim()).filter(Boolean))];
  return ids.length <= MAX_SHORTCUTS && ids.every(id => /^[\w-]{1,160}$/.test(id)) ? ids : [];
}

export type ShortcutChange = { expected: string[]; threadId: string; add: boolean };
export type ShortcutOrder = { expected: string[]; order: string[] };

/** Move only the requested shortcuts. Keep filtered and unavailable bots in
 * their saved slots. A reorder must never turn into an unpin or re-key. */
export function reorderShortcuts(value: unknown, { expected, order }: ShortcutOrder): string[] {
  const saved = shortcutIds(value);
  const unique = new Set(order);
  if (expected.length < 2 || saved.join(",") !== expected.join(",") ||
      order.length < 2 || unique.size !== order.length || order.some(id => !saved.includes(id)))
    throw new Error("Bot shortcuts changed. Reopen the menu.");
  let next = 0;
  return saved.map(id => unique.has(id) ? order[next++]! : id);
}

export function changeShortcut(value: unknown, { expected, threadId, add }: ShortcutChange): string[] {
  const ids = shortcutIds(value);
  if ((value && !ids.length) || ids.join(",") !== expected.join(",") || ids.includes(threadId) === add)
    throw new Error("Bot shortcuts changed. Reopen the menu.");
  if (add && ids.length >= MAX_SHORTCUTS) throw new Error("Bot shortcut limit reached.");
  return add ? [...ids, threadId] : ids.filter(id => id !== threadId);
}
export const assistantIcons = ["Bot", "Sparkles", "Zap", "Star", "GitBranch", "Search", "Check"] as const;
export const assistantDetails = ["provider", "workspace", "minimal"] as const;
export type AssistantProfile = {
  name: string;
  icon: typeof assistantIcons[number];
  color: ColorId | null;
  detail: typeof assistantDetails[number];
  everywhere: boolean;
  split: boolean;
};
// The primary bot gets a display label only. Keep its native BB chat title
// and any explicit profile name unchanged when the primary slot changes.
export const PRIMARY_BOT_LABEL = "BB Bot";
export const defaultProfile: AssistantProfile = {
  name: "", icon: "Bot", color: null, detail: "provider", everywhere: true, split: false,
};
export type AssistantState = {
  threadId: string;
  revision: number;
  profile: AssistantProfile;
};
