import type { PluginComposerApi } from "@get-bb/plugin-sdk/app";

type Scope = Extract<PluginComposerApi["scope"], { kind: "thread" }>;
export type DraftOwner = Scope & { key: string };
export function ownsDraft(c: PluginComposerApi, owner: DraftOwner) {
  const s = c.scope;
  return c.key === owner.key && s.kind === "thread" && s.threadId === owner.threadId &&
    s.projectId === owner.projectId && s.environmentId === owner.environmentId;
}

export type Addition = string |
  { kind: "path"; source: "workspace" | "thread-storage"; path: string; label: string; entryKind: "file" } |
  { kind: "thread"; threadId: string; projectId: string; label: string };

// The editor may still hold a selection behind the sheet. Append without
// altering it, existing mention offsets, trailing Markdown spaces or files.
// BB computes the new mention range when serializing each insert part.
export function appendToDraft(c: PluginComposerApi, owner: DraftOwner, part: Addition) {
  if (!ownsDraft(c, owner) || c.isSubmitting) return false;
  const prior = c.text;
  if (typeof part === "string") {
    if (!part.trim()) return false;
    const gap = !prior || prior.endsWith("\n\n") ? "" : prior.endsWith("\n") ? "\n" : "\n\n";
    c.insert(gap + part, { at: "end" });
  } else {
    const space = !prior || /\s$/.test(prior) ? "" : " ";
    c.insert([space, { ...part, from: 0, to: 0 }, " "], { at: "end" });
  }
  return true;
}
