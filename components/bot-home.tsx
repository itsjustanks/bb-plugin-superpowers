import { useRef, useState } from "react";
import type { AssistantProfile } from "@/lib/assistant";
import { BotOrder } from "./sidebar-order";
import type { Chat } from "@/lib/model";
import { avatarBackground, colorById } from "@/lib/colors";
import { providerLabel } from "@/lib/provider-sessions";
import { BotCall } from "./bot-call";
import { reasonFor } from "@/lib/chat-activity";
import { Icon } from "./ui/icon";
import { useProjectColors } from "./project-colors";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

export function BotTray({ count, open }: { count: number; open: (button: HTMLButtonElement) => void }) {
  const title = count > 0 ? `Bots and inbox · ${count} pending` : "Bots and inbox";
  return <button type="button" className="sp-bot-tray sp-strip-button" aria-haspopup="dialog"
    onClick={e => open(e.currentTarget)} title={title} aria-label={title}>
    <svg viewBox="0 0 24 24" aria-hidden stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M3 13 7 4h10l4 9v6H3zm0 0h5l2 3h4l2-3h5" />
    </svg>
    {count > 0 && <b>{count > 99 ? "99+" : count}</b>}
  </button>;
}

type Bot = { chat: Chat; profile: AssistantProfile; shortcut: string };
export function BotHome({ bots, shortcuts, counts, active, close, restore, select, edit, tasks, expanded, toggle }: {
  bots: Bot[]; counts: Map<string, number>; active: string | null; close: () => void; restore: () => void;
  shortcuts: string[];
  select: (bot: Bot) => void; edit: (bot: Bot, inbox: boolean) => void; expanded: boolean; toggle?: () => void;
  tasks: (bot: Bot) => void;
}) {
  const colors = useProjectColors();
  const [ordering, arrange] = useState(false);
  const orderButton = useRef<HTMLButtonElement>(null);
  const lead = bots[0];
  const primary = lead?.chat.thread;
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className={`sp-children-dialog gap-0 p-0 ${ordering ? "sp-bot-arrange" : "sp-bot-home"}`}
      onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restore}>
      <DialogHeader className="p-4">
        <DialogTitle>{ordering ? "Reorder bots" : "Bots and inbox"}</DialogTitle>
        <DialogDescription className={ordering ? "sr-only" : "sp-bot-note"}>Open a chat, view its tasks or check its inbox.</DialogDescription>
      </DialogHeader>
      {ordering ? <BotOrder items={bots.map(bot => ({
        id: bot.shortcut, name: bot.profile.name || bot.chat.thread.displayTitle,
      }))} shortcuts={shortcuts} saved={close} cancel={() => {
        arrange(false);
        window.requestAnimationFrame?.(() => orderButton.current?.focus());
      }} /> : <div className="sp-bot-scroll">
        {bots.length > 1 && <button ref={orderButton} type="button" className="sp-order-start"
          onClick={() => arrange(true)}>Reorder bots</button>}
        <ul>{bots.map(bot => {
          const { chat, profile, shortcut } = bot;
          const { thread } = chat;
          const label = profile.name || thread.displayTitle;
          const count = counts.get(shortcut) ?? 0;
          const color = profile.color ?? colors.threadColorOf(thread, chat.project?.id ?? null).id;
          const connected = shortcut === thread.id;
          const state = reasonFor(thread);
          const description = bot === lead ? "Primary · " + providerLabel(thread.providerId) :
            state === "reply" ? "Needs you" : state === "failed" ? "Check error" :
            state === "working" ? "Working" : state === "queued" ? "Queued" : providerLabel(thread.providerId);
          return <li key={thread.id}>
            <button type="button" aria-current={active === thread.id ? "page" : undefined} onClick={() => select(bot)}>
              <span style={{ background: avatarBackground(colorById(color)) }}><Icon name={profile.icon} className="size-4" /></span>
              <span><strong>{label}</strong><small>{description}</small></span>
            </button>
            <button type="button" className="sp-tray-tasks" aria-label={"Tasks for " + label}
              onClick={() => tasks(bot)}>Tasks</button>
            {connected && <button type="button" aria-label={`Inbox for ${label} · ${count} pending`}
              data-count={count > 0 || undefined} onClick={() => edit(bot, true)}>Inbox{count ? ` · ${count}` : ""}</button>}
            <button type="button" aria-label={`Settings for ${label}`} onClick={() => edit(bot, false)}>
              <Icon name="Settings" className="size-4" />
            </button>
          </li>;
        })}</ul>
        {lead && primary && <div className="sp-bot-actions">
          <BotCall key={JSON.stringify([primary.id, primary.providerId, primary.projectId, primary.environment?.id, active])}
            working={primary.status === "active"}
            target={{ id: primary.id, providerId: primary.providerId, projectId: primary.projectId, environmentId: primary.environment?.id ?? null }}
            icon={lead.profile.icon} provider={providerLabel(primary.providerId)}
            name={lead.profile.name || primary.displayTitle} accent="var(--primary)" showLabel openChat={() => select(lead)}/>
          <button type="button" onClick={() => edit(lead,false)}><Icon name="Settings" className="size-4"/>Bot preferences</button>
        </div>}
        {toggle && <div className="sp-browser-foot">
          <button type="button" onClick={toggle}>{expanded ? "Fold other bots" : "Show other bots in sidebar"}</button>
        </div>}
      </div>}
    </DialogContent>
  </Dialog>;
}
