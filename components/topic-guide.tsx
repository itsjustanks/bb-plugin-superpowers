import { useEffect, useState } from "react";
import {
  experimental_useConversationOutline, experimental_useThread, useBbNavigate, useComposer,
  useSdk, useSettings, type PluginComposerApi,
} from "@get-bb/plugin-sdk/app";
import { shortcutIds } from "@/lib/assistant";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { topicGuide } from "@/lib/device-toggle";
import { sendSeparately, separateSendBlocked } from "@/lib/subthread-send";
import { suggestThread } from "@/lib/topic-guide";
import { useDeviceToggle } from "./device-settings";
import { Icon } from "./ui/icon";

export function TopicGuide() {
  const composer = useComposer();
  const { scope, key } = composer;
  const on = useDeviceToggle(topicGuide);
  const { values } = useSettings();
  if (!on || scope.kind !== "thread" || composer.isEmpty ||
    shortcutIds(values?.assistantThreadId).includes(scope.threadId)) return null;
  return <Check key={JSON.stringify([key,scope.threadId,scope.projectId,scope.environmentId])}
    composer={composer} owner={{...scope, key}} />;
}

function Check({composer, owner}: {composer: PluginComposerApi; owner: DraftOwner}) {
  const [dismissed, dismiss] = useState(false);
  const [settled, settle] = useState<PluginComposerApi["draft"] | null>(null);
  const draft = composer.draft;
  const eligible = !dismissed && !separateSendBlocked(composer) &&
    draft.text.length >= 26 && draft.text.length <= 800 && !draft.mentions.length && !draft.attachments.length;
  useEffect(() => {
    if (!eligible) return;
    const timer = setTimeout(() => settle(draft), 800);
    return () => clearTimeout(timer);
  }, [draft, eligible]);
  if (!eligible || draft !== settled) return null;
  return <Suggestion owner={owner} composer={composer} keep={() => dismiss(true)} />;
}

function Suggestion({owner, composer, keep}: {owner: DraftOwner; composer: PluginComposerApi; keep: () => void}) {
  const {thread} = experimental_useThread(owner.threadId);
  // BB explicitly retains the open pane's previews when enabled is false.
  // Never request older history, store prompt text or pass the draft to a model.
  const {items} = experimental_useConversationOutline(owner.threadId, "user", {enabled:false});
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const {draft, selection} = composer;
  if (!thread || thread.id !== owner.threadId || thread.projectId !== owner.projectId ||
    thread.environmentId !== owner.environmentId || thread.archivedAt !== null || thread.deletedAt !== null ||
    thread.visibility !== "visible" || thread.lifecycleOwnerThreadId || !ownsDraft(composer, owner)) return null;
  const kind = suggestThread(draft.text, thread.title ?? "", items.slice(-8)
    .filter(m => m.role === "user" && !m.senderThreadId && !/^\[bb /i.test(m.preview)).map(m => m.preview));
  // BB computes nesting depth only on threads.get. Check it on click, never on every draft.
  if (!kind) return null;
  const child = kind === "child";
  function send() {
    if (!kind || !ownsDraft(composer, owner) || composer.draft !== draft || composer.selection !== selection) return;
    keep();
    void sendSeparately({composer, sdk, navigate}, kind);
  }
  return <div className="sp-topic-guide" role="group" aria-label="Thread suggestion">
    <span><Icon name={child ? "GitBranch" : "Plus"} className="size-4 shrink-0" />
      {child ? "Related task? Keep progress separate." : "New topic? Start with a clean chat."}</span>
    <div>
      <button type="button" onClick={send}>{child ? "Send as subthread" : "Send as new chat"}</button>
      <button type="button" onClick={keep}>Keep here</button>
    </div>
  </div>;
}
