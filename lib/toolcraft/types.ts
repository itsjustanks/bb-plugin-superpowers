// Narrow inputs for the unmodified Toolcraft runtime helpers beside this
// file. Source and MIT terms are in THIRD_PARTY_NOTICES.md.
export type ToolcraftTimelineState = {
  currentTimeSeconds: number;
  durationSeconds: number;
  isLooping: boolean;
};
export type ToolcraftLayer = { id: string; visible: boolean; parentGroupId?: string };
