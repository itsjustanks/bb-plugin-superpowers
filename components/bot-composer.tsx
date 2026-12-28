import type { CSSProperties } from "react";
import { experimental_useThread, useComposer, useSettings } from "@get-bb/plugin-sdk/app";
import { defaultProfile, PRIMARY_BOT_LABEL, shortcutIds } from "@/lib/assistant";
import { sameBot, type CallTarget } from "@/lib/bot-call";
import { colorById, swatch } from "@/lib/colors";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { botComposer } from "@/lib/device-toggle";
import { providerLabel } from "@/lib/provider-sessions";
import { useAssistants } from "./assistant-settings";
import { BotCall } from "./bot-call";
import { ComposerTasks } from "./bot-work";
import { useDeviceToggle } from "./device-settings";
import { openBrief } from "./inline-brief";
import { Icon } from "./ui/icon";
import { BotActions } from "./bot-actions";

// Only the bot's own draft gets a bar. Pins, child chats, quoted threads
// and provider continuations never inherit another chat's call target.
export function BotComposer() {
  const {scope, key} = useComposer();
  const {values} = useSettings();
  const enabled = useDeviceToggle(botComposer);
  if (!enabled || scope.kind !== "thread" || !shortcutIds(values?.assistantThreadId).includes(scope.threadId))
    return null;
  return <PinnedBot owner={{...scope, key}} key={JSON.stringify([key, scope.threadId, scope.projectId, scope.environmentId])} />;
}

function PinnedBot({owner}: {owner: DraftOwner}) {
  // A bot may be outside the sidebar page or hidden by its active filter.
  const {thread} = experimental_useThread(owner.threadId);
  if (!thread || thread.sourceThreadId || thread.originKind === "fork") return null;
  const target = {id:owner.threadId, providerId:thread.providerId, projectId:owner.projectId, environmentId:owner.environmentId};
  if (!sameBot(thread, target)) return null;
  return <BotBar key={thread.providerId} owner={owner} target={target}
    title={thread.title || thread.titleFallback || "Bot"} working={thread.runtime.displayStatus === "active"} />;
}

function BotBar({owner, target, title, working}: {owner: DraftOwner; target: CallTarget; title: string; working: boolean}) {
  const composer = useComposer();
  const {profiles} = useAssistants(target.id);
  const primary = shortcutIds(useSettings().values?.assistantThreadId)[0] === target.id;
  if (!ownsDraft(composer, owner)) return null;
  const profile = profiles.get(target.id)?.profile ?? defaultProfile;
  const label = profile.name || (primary ? PRIMARY_BOT_LABEL : title);
  const accent = profile.color ? swatch(colorById(profile.color)) : "var(--primary)";
  const provider = providerLabel(target.providerId);
  return <div className="sp-bot-composer" data-sp-composer-glow={profile.color ?? "bot"}
    style={{"--sp-bot-tint":accent} as CSSProperties}>
    <div className="sp-bot-bar" role="group" aria-label={"Bot controls for " + label}>
      <BotActions owner={owner} label={label} providerId={target.providerId} icon={profile.icon}/>
      <ComposerTasks id={target.id} project={target.projectId} profile={profile} />
      <button type="button" className="sp-bot-brief" disabled={composer.isSubmitting}
        title="Request an inline brief" aria-label="Inline brief" aria-haspopup="dialog"
        onClick={() => { if (ownsDraft(composer, owner)) openBrief(composer); }}>
        <Icon name="ListTodo" className="size-4" /><span>Brief</span>
      </button>
      <BotCall composer name={label} provider={provider} icon={profile.icon} accent={accent}
        working={working} target={target}
        openChat={() => { if (ownsDraft(composer,owner)) composer.focus(); }} />
    </div>
  </div>;
}
