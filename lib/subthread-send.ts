import type { ComposerSendMenuItem, ExperimentalComposerActionContext, PluginComposerApi } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { Destination } from "./topic-guide";
import { ownsDraft } from "./composer-action";

type Spawn = Parameters<ExperimentalComposerActionContext["sdk"]["threads"]["spawn"]>[0];
type Draft = PluginComposerApi["draft"];
const sending = new Set<string>();
const attempted = new WeakSet<Draft>();

// The SDK exposes mention ranges in the editor's UTF-16 offsets. Preserve
// them exactly, including the plugin namespace BB uses to resolve a pill.
function inputOf(draft: Draft): NonNullable<Spawn["input"]> {
  const input: NonNullable<Spawn["input"]> = [];
  if (draft.text.trim() || draft.mentions.length) {
    const mentions = draft.mentions.map(({ from: start, to: end, ...resource }) => {
      if (resource.kind !== "plugin") return { start, end, resource };
      const { provider, id, ...plugin } = resource;
      return { start, end, resource: { ...plugin, itemId: provider + ":" + id } };
    });
    input.push({ type: "text", text: draft.text, mentions });
  }
  for (const file of draft.attachments) {
    if (file.type === "localFile") input.push({ ...file, type: "localFile" });
    else {
      const { name: _name, mimeType: _mime, sizeBytes: _size, ...location } = file;
      input.push({ ...location, type: "localImage" });
    }
  }
  return input;
}

export function separateSendBlocked(c: PluginComposerApi) {
  return c.scope.kind !== "thread" || c.isEmpty || c.isSubmitting ||
    c.isSubmittingBlocked || !c.selection?.providerId || !c.selection.model || !c.selection.permissionMode ||
    sending.has(c.key) || attempted.has(c.draft);
}

export async function sendSeparately(
  { composer, sdk, navigate }: Pick<ExperimentalComposerActionContext, "composer" | "sdk" | "navigate">,
  destination: Destination,
) {
  const nested = destination === "child";
  const { scope, key, selection, draft } = composer;
  if (scope.kind !== "thread" || !selection || separateSendBlocked(composer)) return;
  // A thread-storage mention resolves relative to the receiving chat. It
  // must never silently point at an unrelated file in the new child.
  if (draft.mentions.some(m => m.kind === "path" && m.source === "thread-storage")) {
    toast.error("Attach the chat file before sending it to another thread. Your draft is unchanged.");
    return;
  }
  const owner = { ...scope, key };
  const same = () => ownsDraft(composer, owner) && composer.draft === draft && composer.selection === selection &&
    !composer.isSubmitting && !composer.isSubmittingBlocked;
  sending.add(key);
  try {
    const parent = await sdk.threads.get({ threadId: owner.threadId });
    if (parent.id !== owner.threadId || parent.projectId !== owner.projectId ||
      parent.environmentId !== owner.environmentId || parent.archivedAt !== null ||
      parent.deletedAt !== null || parent.visibility !== "visible" || !same()) {
      toast.error("The chat or draft changed. Nothing was sent.");
      return;
    }
    const { providerId, model, permissionMode, reasoningLevel, serviceTier } = selection;
    if (nested && !parent.canSpawnChild) {
      toast.error("BB can’t nest another subthread here. Your draft is unchanged.");
      return;
    }
    if (!scope.environmentId && providerId !== parent.providerId) {
      toast.error("This chat has no workspace. Keep its current provider to start another chat.");
      return;
    }
    const input = inputOf(draft);
    if (!input.length) return;
    // Spawn has no client request id. Never retry the same submitted
    // snapshot on an ambiguous reply or send it to the parent as fallback.
    attempted.add(draft);
    const child = await sdk.threads.spawn({
      ...(nested && { parentThreadId: parent.id, parentNotifications: "auto" as const }),
      projectId: parent.projectId,
      environment: scope.environmentId
        ? { type: "reuse", environmentId: scope.environmentId }
        : { type: "project-default" },
      visibility: "visible",
      input,
      providerId,
      model,
      permissionMode,
      ...(reasoningLevel && { reasoningLevel }),
      ...(serviceTier && { serviceTier }),
    });
    // BB's server-run providers receive the workspace as a hint and always
    // return a null environment. An actual checkout must still match exactly.
    if (!child.id || child.id === parent.id || child.parentThreadId !== (nested ? parent.id : null) ||
      child.providerId !== providerId || child.projectId !== parent.projectId ||
      (child.environmentId !== null && child.environmentId !== parent.environmentId)) throw new Error();

    let cleared = false;
    try {
      if (same()) composer.replace(current => {
        // BB 0.52 wraps the public snapshot with non-enumerable flags.
        // Its atomic updater gets the underlying snapshot with the same arrays.
        if (!same() || current.text !== draft.text || current.mentions !== draft.mentions ||
          current.attachments !== draft.attachments) return current;
        cleared = true;
        return { text: "", mentions: [], attachments: [] };
      });
    } catch {
      cleared = false; // The pane may have closed during creation.
    }
    const sent = nested ? "Sent to a new subthread" : "Sent to a new chat";
    toast.success(cleared ? sent : nested ? "Subthread started. Your current draft was kept." : "Chat started. Your current draft was kept.", {
      action: { label: "Open", onClick: () => navigate.toThread(child.id) },
    });
  } catch {
    toast.error(attempted.has(draft)
      ? (nested ? "Couldn’t confirm creation. Check child threads before editing and retrying. Draft kept."
        : "Couldn’t confirm creation. Check your chats before retrying. Draft kept.")
      : "Couldn’t verify the parent chat. Nothing was sent.");
  } finally {
    sending.delete(key);
  }
}

export const subthreadMenu: ComposerSendMenuItem = {
  id: "send-subthread",
  label: "Send as new subthread",
  description: "Start a child with this draft and the selected model. It reports back here.",
  icon: "GitBranch",
  disabled: separateSendBlocked,
  run: ctx => sendSeparately(ctx, "child"),
};
