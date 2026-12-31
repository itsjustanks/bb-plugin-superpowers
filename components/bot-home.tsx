import { useRef, useState } from "react";
import { TeamChart, botStatus, type TeamChartProps } from "./bot-team";
import { roles } from "@/lib/assistant-rules";
import { teamPins } from "@/lib/device-toggle";
import { useDeviceToggle } from "./device-settings";
import { BotOrder } from "./sidebar-order";
import { avatarBackground, colorById } from "@/lib/colors";
import { TaskGlyph } from "./bot-work";
import { Icon } from "./ui/icon";
import { useProjectColors } from "./project-colors";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

function InboxGlyph() {
  return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden stroke="currentColor"
    fill="none" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M3 13 7 4h10l4 9v6H3zm0 0h5l2 3h4l2-3h5" />
  </svg>;
}

export type BotTrayProps = { count: number; team: boolean; open: (button: HTMLButtonElement) => void };

export function BotTray({ count, team, open }: BotTrayProps) {
  const label = team ? "Team" : "Tools";
  const title = label + " · Bots and inbox" + (count ? " · " + count + " pending" : "");
  return <button type="button" className="sp-bot-tray sp-strip-button" aria-haspopup="dialog"
    onClick={e => open(e.currentTarget)} title={title} aria-label={title}>
    <span>{label}</span>
    {count > 0 ? <b>{count > 99 ? "99+" : count}</b> : <Icon name="ChevronDown" />}
  </button>;
}

export function BotHome({ shortcuts, counts, close, restore, tasks, ...team }: TeamChartProps & {
  counts: Map<string, number>; close: () => void; restore: () => void;
  shortcuts: string[];
  tasks: TeamChartProps["select"];
}) {
  const { bots, active, select, edit, roster } = team;
  const [showChart, setChart] = useState(false);
  const colors = useProjectColors();
  const [ordering, arrange] = useState(false);
  const orderButton = useRef<HTMLButtonElement>(null);
  const pinned = useDeviceToggle(teamPins);
  const multiple = bots.length > 1;
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className={`sp-children-dialog gap-0 p-0 ${ordering ? "sp-bot-arrange" : "sp-bot-home"}`}
      onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restore}>
      <DialogHeader className="p-4">
        <DialogTitle>{ordering ? "Reorder bots" : multiple ? "Your team" : "Bot tools"}</DialogTitle>
        <DialogDescription className="sr-only">Open an assistant, review tasks and inboxes or manage roles.</DialogDescription>
      </DialogHeader>
      {ordering ? <BotOrder items={bots.map(bot => ({
        id: bot.shortcut, name: bot.profile.name || bot.chat.thread.displayTitle,
      }))} shortcuts={shortcuts} saved={close} cancel={() => {
        arrange(false);
        window.requestAnimationFrame?.(() => orderButton.current?.focus());
      }} /> : <>
        <div className="sp-team-switch" role="group" aria-label="Team view">
          <button type="button" aria-pressed={!showChart} onClick={() => setChart(false)}>Assistants</button>
          <button type="button" aria-pressed={showChart} onClick={() => setChart(true)}>Org chart</button>
          {multiple && <button ref={orderButton} type="button" className="sp-order-start"
            aria-label="Reorder bots" onClick={() => arrange(true)}>Reorder</button>}
        </div>
        <div className="sp-bot-scroll" key={String(showChart)}>
          {showChart ? <TeamChart {...team}/> : <ul>
            {bots.map((bot, index) => {
              const { chat, profile, shortcut } = bot;
              const { thread } = chat;
              const role = roster.get(thread.id);
              const label = profile.name || thread.displayTitle;
              const color = profile.color ?? colors.threadColorOf(thread, chat.project?.id ?? null).id;
              const connected = shortcut === thread.id;
              const count = connected ? counts.get(shortcut) ?? 0 : 0;
              const specialty = role && role !== "assistant" ? roles[role] : null;
              const detail = [index === 0 && "Primary", specialty?.title, botStatus(thread, !specialty)].filter(Boolean).join(" · ");
              return <li key={thread.id}>
                <button type="button" aria-current={active === thread.id ? "page" : undefined}
                  title={thread.displayTitle} onClick={() => select(bot)}>
                  <span style={{ background: avatarBackground(colorById(color)) }}>
                    <Icon name={index > 0 && specialty && profile.icon === "Bot" ? specialty.icon : profile.icon} className="size-4" />
                  </span>
                  <span><strong>{label}</strong><small>{detail}</small></span>
                </button>
                <button type="button" aria-label={"Tasks for " + label} title={"Tasks for " + label}
                  onClick={() => tasks(bot)}><TaskGlyph /></button>
                {connected && <button type="button" aria-label={`Inbox for ${label} · ${count} pending`}
                  title={"Inbox for " + label} onClick={() => edit(bot, true)}>
                  <InboxGlyph />{count > 0 && <b>{count > 99 ? "99+" : count}</b>}
                </button>}
                <button type="button" aria-label={"Settings for " + label} title={"Settings for " + label}
                  onClick={() => edit(bot, false)}>
                  <Icon name="Settings" className="size-4" />
                </button>
              </li>;
            })}
          </ul>}
        </div>
        {!showChart && (multiple ?
          <label className="sp-team-pref sp-phone-choice">
            Show team shortcuts
            <input type="checkbox" role="switch" checked={pinned} onChange={event => teamPins.set(event.currentTarget.checked)}
              aria-description="Show up to two more assistants below the primary bot on this device." />
          </label> :
          <p className="sp-team-pref">Choose “Pin as bot” on another chat to build your team.</p>)}
      </>}
    </DialogContent>
  </Dialog>;
}
