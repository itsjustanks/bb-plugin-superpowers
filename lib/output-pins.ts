import { z } from "zod";
import type { useSdk } from "@get-bb/plugin-sdk/app";
import type { DraftOwner } from "./composer-action";
import type { ReviewTarget } from "./media-review";

// A pin is an address in BB, never a copy of the message, a download URL,
// or an attachment. One metadata key per address lets unrelated edits merge.
const prefix = "pinned-output:";
const limit = 32;
export function relativeFile(path: string) {
  return !!path && !/[\\\x00-\x1f\x7f]|^[a-z][a-z0-9+.-]*:|^\//i.test(path) &&
    !path.split("/").some(p => !p || p === "." || p === "..");
}

const path = z.string().max(1024).refine(relativeFile);
const target = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("message"), seq: z.number().int().positive(), role: z.enum(["assistant", "user"]) }),
  z.object({ kind: z.literal("thread-storage"), path }),
  z.object({ kind: z.literal("workspace"), environmentId: z.string().min(1).max(160), path }),
]);
const info = z.object({
  at: z.number().int().positive(),
  label: z.string().trim().min(1).max(96).regex(/^[^\u0000-\u001f\u007f]+$/).optional(),
});
export type OutputTarget = z.infer<typeof target>;
export type OutputPin = z.infer<typeof info> & { target: OutputTarget; key: string };
type Threads = Pick<ReturnType<typeof useSdk>["threads"], "getPluginMetadata" | "updatePluginMetadata">;

// A BB outline is plain text but may still include Markdown. Prefer a short
// heading or link caption. Never render the preview as HTML or store it.
export function outputTitle(text: string) {
  const line = text.slice(0, 512).trim().split(/\r?\n/, 1)[0]!
    .replace(/^(?:#{1,6}|[-*>]|\d+[.)])\s+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*(?:\)|$)/g, "$1")
    .replace(/^(\*\*|__)(.+?)\1(?:\s.*)?$/, "$2")
    .replace(/\*\*|~~|`/g, "").replace(/\s+/g, " ").trim();
  return line.length > 96 ? Array.from(line).slice(0, 95).join("").trimEnd() + "…" : line;
}

export function outputKey(value: OutputTarget) {
  const parsed = target.safeParse(value);
  return parsed.success ? prefix + JSON.stringify(parsed.data) : undefined;
}

// Only an explicit file opener identifies the backing storage. An absolute
// host path or a path without a source is never guessed to be a workspace file.
export function reviewOutput(owner: DraftOwner, { source, path }: ReviewTarget): OutputTarget | undefined {
  if (!source || source.experimental_hostId || (source.threadId && source.threadId !== owner.threadId) ||
      (source.projectId && source.projectId !== owner.projectId) ||
      (source.environmentId && source.environmentId !== owner.environmentId)) return;
  if (source.kind === "workspace" && source.environmentId)
    return target.safeParse({ kind: source.kind, path, environmentId: source.environmentId }).data;
  if (source.kind === "thread-storage" && source.threadId === owner.threadId)
    return target.safeParse({ kind: source.kind, path }).data;
}

export function readOutputs(metadata: Record<string, unknown>): OutputPin[] {
  const pins: OutputPin[] = [];
  for (const [key, value] of Object.entries(metadata)) {
    if (!key.startsWith(prefix) || key.length > 4096) continue;
    try {
      const entry = target.parse(JSON.parse(key.slice(prefix.length)));
      if (outputKey(entry) === key) pins.push({ target: entry, key, ...info.parse(value) });
    } catch { /* Ignore unrelated or damaged records individually. */ }
  }
  return pins.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key));
}

type Change = { kind: "pin"; target: OutputTarget } | { kind: "unpin"; pin: OutputPin } |
  { kind: "rename"; pin: OutputPin; label: string };
type Result = "pinned" | "already" | "changed" | "full" | "unavailable" | "removed" | "renamed";
const listeners = new Set<(id: string) => void>();
export function observeOutputs(fn: (id: string) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export async function changeOutput(threads: Threads, threadId: string, change: Change): Promise<Result> {
  const key = outputKey(change.kind === "pin" ? change.target : change.pin.target);
  if (!key || !threadId) return "unavailable";
  let refresh = false;
  try {
    const metadata = await threads.getPluginMetadata({ threadId });
    const pins = readOutputs(metadata);
    const existing = pins.find(p => p.key === key);
    if (change.kind === "pin") {
      if (existing) { refresh = true; return "already"; }
      if (Object.hasOwn(metadata, key)) return "unavailable";
      if (pins.length >= limit) return "full";
    } else if (!existing || key !== change.pin.key ||
        existing.at !== change.pin.at || existing.label !== change.pin.label) {
      refresh = true;
      return "changed";
    }
    const label = change.kind === "rename" ? change.label.trim() : "";
    const value = { at: existing?.at ?? Date.now(), ...(label ? { label } : {}) };
    if (!info.safeParse(value).success) return "unavailable";
    refresh = true;
    const updated = await threads.updatePluginMetadata({
      threadId, ...(change.kind === "unpin" ? { remove: [key] } : { set: { [key]: value } }),
    });
    const saved = readOutputs(updated).find(p => p.key === key);
    if (change.kind === "unpin") return Object.hasOwn(updated, key) ? "changed" : "removed";
    if (!saved || saved.at !== value.at || saved.label !== value.label) return "changed";
    return change.kind === "pin" ? "pinned" : "renamed";
  } catch {
    return "unavailable";
  } finally {
    if (refresh) for (const listener of listeners) listener(threadId);
  }
}

export const outputNotice: Record<Result, string> = {
  pinned: "Pinned to this chat. Find it in Chat tools → Pinned outputs.",
  already: "Already in this chat’s pinned outputs.",
  full: "This chat has 32 pinned outputs. Unpin one first.",
  changed: "Your pins changed. Check the list and try again.",
  unavailable: "Couldn’t confirm the change. Check your pinned outputs.",
  removed: "Output unpinned.",
  renamed: "Label updated.",
};
