import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { experimental_useProviders, experimental_useThread } from "@get-bb/plugin-sdk/app";
import { threadMentionBadges } from "@/lib/device-toggle";
import { mentionId, observeMentions, type MentionTargets } from "@/lib/mention-targets";
import { providerLabel } from "@/lib/provider-sessions";

// These are BB's nodes, outside the plugin stylesheet scope. Generated
// content leaves the editor document, clipboard and submitted prompt intact.
const styles = `
button[data-sp-mention] {
  display: flex;
  align-items: center;
  gap: .375rem;
}
button[data-sp-mention] > div { flex: 1 1 auto; min-width: 0; }
[data-sp-mention]::after {
  content: attr(data-sp-mention);
  content: attr(data-sp-mention) / "";
  flex: none;
  align-self: center;
  box-sizing: border-box;
  max-width: 60%;
  white-space: normal;
  text-align: center;
  text-wrap: balance;
  text-overflow: ellipsis;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  padding: 0 .3125rem;
  border-radius: .55rem;
  font-size: max(11px, .71875rem);
  line-height: 1.35;
  font-weight: 500;
  color: var(--foreground);
  background: color-mix(in srgb, currentColor 7%, transparent);
  pointer-events: none;
  user-select: none;
}
.prompt-mention-pill[data-sp-mention]::after {
  margin-inline: .125rem -.125rem;
  font-size: max(11px, .6875rem);
  max-width: min(10rem, 70%);
  flex: 0 1 auto;
}
.prompt-mention-pill[data-sp-mention] > span.truncate {
  flex-shrink: 9999;
  align-self: center;
}
[data-sp-mention-state="pinned"]::after {
  background: color-mix(in srgb, #2888ed 15%, transparent);
  color: color-mix(in srgb, #1572ce 43%, var(--foreground));
}
[data-sp-mention-state="archived"]::after {
  background: color-mix(in srgb, #d89521 17%, transparent);
  color: color-mix(in srgb, #bb790c 32%, var(--foreground));
}
/* A project and a relationship can squeeze the name down to two letters.
   Retain both below the title when BB's own menu container is narrow. */
@container mention-menu (max-width: 26rem) {
  button[data-sp-mention] > div:has(> :nth-child(3)) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    row-gap: 0;
  }
  button[data-sp-mention] > div > :nth-child(2) { grid-column: 2 / -1; }
  button[data-sp-mention] > div > :nth-child(3) { grid-column: 2; }
  button[data-sp-mention] > div > :nth-child(3):last-child { grid-column-end: -1; }
  button[data-sp-mention] > div > :nth-child(n+3) {
    min-width: 0;
    margin-inline-start: 0;
    font-size: max(11px, .71875rem);
    line-height: 1.35;
    color: var(--muted-foreground);
  }
  button[data-sp-mention] > div > .ml-auto > span {
    display: flex;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
  }
}
@container mention-menu (max-width: 17rem) {
  button[data-sp-mention]::after { font-size: max(11px, .6875rem); }
  button[data-sp-mention] > div > svg { display: none; }
}
`;

type Props = { id: string; targets: HTMLElement[]; names: Map<string, string> };

function ThreadBadge({ id, targets, names }: Props) {
  const { thread } = experimental_useThread(id);
  const visible = thread?.id === id && thread.visibility === "visible" && thread.deletedAt == null;
  const archived = thread?.archivedAt != null;
  const pinned = thread?.pinnedAt != null;
  const provider = visible && (names.get(thread.providerId) || providerLabel(thread.providerId));

  useLayoutEffect(() => {
    if (!provider) return;
    const state = archived ? "archived" : pinned ? "pinned" : "open";
    const label = archived ? (pinned ? "Archived, pinned" : "Archived") : pinned ? "Pinned" : "Open";
    const short = provider === "Claude Code" ? "Claude" : provider;
    const badge = label + " · " + short;
    const description = [archived ? "Archived" : "Open", pinned ? "pinned" : "not pinned", provider].join(", ");
    const applied = new Map<HTMLElement, string | null>();
    for (const target of targets) {
      if (!target.isConnected || mentionId(target) !== id) continue;
      const prior = target.getAttribute("aria-description");
      applied.set(target, prior);
      target.dataset.spMention = badge;
      target.dataset.spMentionState = state;
      target.setAttribute("aria-description", prior ? prior + ". " + description : description);
    }
    return () => {
      for (const [target, prior] of applied) {
        delete target.dataset.spMention;
        delete target.dataset.spMentionState;
        if (target.getAttribute("aria-description") !== (prior ? prior + ". " + description : description))
          continue;
        if (prior === null) target.removeAttribute("aria-description");
        else target.setAttribute("aria-description", prior);
      }
    };
  }, [targets, id, archived, pinned, provider]);
  return null;
}

function VisibleMentions({ groups }: { groups: MentionTargets }) {
  const { providers } = experimental_useProviders();
  const names = new Map(providers.map(({ id, displayName }) => [id, displayName]));
  return (
    <>
      <style>{styles}</style>
      {Array.from(groups, ([id, targets]) => (
        <ThreadBadge key={id} id={id} targets={targets} names={names} />
      ))}
    </>
  );
}

function WatchMentions() {
  const [groups, setGroups] = useState<MentionTargets>(() => new Map());
  useLayoutEffect(() => observeMentions(setGroups), []);
  return groups.size ? <VisibleMentions groups={groups} /> : null;
}

export function MentionBadges() {
  const { subscribe, get, defaultValue } = threadMentionBadges;
  return useSyncExternalStore(subscribe, get, defaultValue) ? <WatchMentions /> : null;
}
