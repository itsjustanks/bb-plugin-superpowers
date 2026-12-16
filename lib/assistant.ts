import type { ColorId } from "./colors";

export const ASSISTANT_CHANNEL = "assistant-card";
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
export const defaultProfile: AssistantProfile = {
  name: "", icon: "Bot", color: null, detail: "provider", everywhere: true, split: false,
};
export type AssistantState = {
  threadId: string;
  revision: number;
  profile: AssistantProfile;
};
