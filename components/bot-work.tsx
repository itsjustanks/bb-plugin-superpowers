import { useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { experimental_useSidebarThreads, useBbNavigate } from "@get-bb/plugin-sdk/app";
import { activitySummary, indexBotWork, openCount, type BotWork, type WorkEntry } from "@/lib/bot-work";
import type { AssistantProfile } from "@/lib/assistant";
import { avatarBackground, colorById, colorForKey, swatch } from "@/lib/colors";
import { beforeOpen } from "@/lib/visits";
import { BotSchedules } from "./bot-companions";
import { TaskBody, useTaskPlan } from "./chat-tasks";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";

const groups = ["needs","running","queued","recent"] as const;
const groupLabels = { needs: "Needs you", running: "In progress", queued: "Queued", recent: "Recently active" };
const labels = { reply: "Needs you", failed: "Check error", working: "Working", queued: "Queued", unread: "Unread" };
export type WorkSection = "Activity" | "Tasks" | "Upcoming";

export function TaskGlyph() {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="m2.25 5.75 1.6 1.6 3.3-3.6M10.25 5.75h7.25M2.25 14l1.6 1.6L7.15 12M10.25 14h7.25" />
  </svg>;
}

export function BotWorkStrip({ work, name, show, open }: {
  work: BotWork; name: string;
  show: (button: HTMLButtonElement, section: WorkSection) => void;
  open: (id: string, split: boolean) => void;
}) {
  const count = openCount(work);
  // The team menu keeps plans and schedules available while the bot is idle.
  if (!count) return null;
  const first = work.needs[0] ?? work.running.find(r => r.thread.id !== work.bot.id) ?? work.queued[0];
  const target = first && first.thread.id !== work.bot.id ? first.thread : null;
  const summary = activitySummary(work);
  const label = "Tasks for " + name + (summary ? " · " + summary : "");
  return <li className="sp-work-strip" data-state={first?.reason ?? "working"}>
    <button type="button" title={label} aria-haspopup="dialog" aria-label={label}
      onClick={event => show(event.currentTarget, "Activity")}>
      <TaskGlyph />Tasks<span>{count}</span>
    </button>
    {target && first?.reason ?
      <a href={target.href} title={target.displayTitle} onClick={event => {
        if (event.altKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        open(target.id, event.metaKey || event.ctrlKey);
      }}>
        <span className="sp-work-subject">{target.displayTitle}</span>
        <span className="sp-work-reason">{labels[first.reason]}</span>
        <Icon name="ChevronRight" className="size-3" />
      </a> :
      <button type="button" aria-haspopup="dialog"
        onClick={event => show(event.currentTarget, "Tasks")}>
        <span className="sp-work-subject">View plan</span>
        <Icon name="ChevronRight" className="size-3" />
      </button>}
  </li>;
}

type WorkProps = {
  work: BotWork; profile: AssistantProfile; initial: WorkSection; connected: boolean;
  close: () => void; restore: () => void; open: (id: string, split: boolean) => void;
  onNavigate?: () => void;
};

// Only the first three running rows can sample steps and only while visible.
// Together these have the same polling budget as one open checklist.
function LiveStep({ thread, children }: { thread: WorkEntry["thread"]; children: ReactNode }) {
  const { plan, root } = useTaskPlan<HTMLElement>(
    { threadId: thread.id, projectId: thread.projectId }, true, 0, 15_000,
  );
  const step = typeof plan === "object" && plan.live && plan.total > 0 &&
    plan.steps.find(item => item.status === "active");
  return <small className="sp-work-live" ref={root}>
    {step && typeof plan === "object" ? <>
      <span className="sp-work-step" title={step.text}>{step.text}</span>
      <span className="sp-work-fraction">
        <span aria-hidden><i style={{ width: (100 * plan.completed / plan.total) + "%" }} /></span>
        {plan.completed} of {plan.total} done
      </span>
    </> : children}
  </small>;
}

function RowGroup({ group, rows, botId, name, visit, inspect }: {
  group: typeof groups[number]; rows: WorkEntry[]; botId: string; name: string;
  visit: (id: string, split: boolean) => void; inspect: (id: string) => void;
}) {
  const [all, expand] = useState(false);
  if (!rows.length) return null;
  const label = groupLabels[group];
  const displayed = all ? rows : rows.slice(0, 5);
  return <section className="sp-work-group" data-group={group}>
    <h3>{label} <span>{rows.length}</span></h3>
    <ul aria-label={label}>{displayed.map(({ thread, reason }, index) => {
      const title = thread.id === botId ? name : thread.displayTitle;
      const time = new Date(Math.max(thread.updatedAt, thread.latestAttentionAt ?? 0));
      const detail = <>{reason ? labels[reason] : "Idle"} · <time dateTime={time.toISOString()}>
        {time.toLocaleString(undefined, {day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})}
      </time></>;
      return <li key={thread.id} data-state={reason ?? "idle"}>
        <a href={thread.href} onClick={event => {
          if (event.altKey || event.shiftKey || event.button !== 0) return;
          event.preventDefault();
          visit(thread.id, event.metaKey || event.ctrlKey);
        }}>
          <span aria-hidden className="sp-work-indicator" />
          <span>
            <strong>{title}</strong>
            {group === "running" && index < 3 && thread.status === "active"
              ? <LiveStep thread={thread}>{detail}</LiveStep> : <small>{detail}</small>}
          </span>
        </a>
        <button type="button" aria-label={"View tasks for " + title} title="View tasks"
          onClick={() => inspect(thread.id)}><TaskGlyph /></button>
      </li>;
    })}</ul>
    {rows.length > 5 && <button className="sp-work-more" type="button" aria-expanded={all}
      onClick={() => expand(!all)}>{all ? "Show fewer" : "Show " + (rows.length - 5) + " more"}</button>}
  </section>;
}

export function BotWorkDialog({ work, profile, initial, connected, close, restore, open, onNavigate }: WorkProps) {
  const [section, select] = useState<WorkSection>(initial);
  const [childId, choose] = useState<string | null>(null);
  const taskButton = useRef<HTMLButtonElement>(null);
  const { bot } = work;
  const name = profile.name || bot.displayTitle;
  const tint = profile.color ? colorById(profile.color) : colorForKey(bot.id);
  const summary = activitySummary(work);
  const entries = groups.flatMap(group => work[group]).filter(entry => entry.thread.id !== bot.id);
  const target = childId ? entries.find(item => item.thread.id === childId)?.thread : bot;
  const chat = section === "Tasks" && target ? target : bot;
  const visit = (id: string, split = false) => { close(); open(id, split); };
  function inspect(id: string) {
    choose(id === bot.id ? null : id);
    select("Tasks");
    taskButton.current?.focus({ preventScroll: true });
  }
  function follow(event: MouseEvent<HTMLElement>) {
    if (event.target instanceof Element && event.target.closest("a.sp-task-link") && event.button === 0 &&
        !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      // Let BB's link receive the click before closing the drawer.
      close();
      onNavigate?.();
    }
  }
  return <Dialog open onOpenChange={value => { if (!value) close(); }}>
    <DialogContent className="sp-children-dialog sp-work-panel gap-0 p-0"
      style={{ "--work-accent": swatch(tint) } as CSSProperties}
      onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restore}>
      <DialogHeader className="sp-work-header">
        <span className="sp-work-avatar" aria-hidden style={{ background: avatarBackground(tint) }}>
          <Icon name={profile.icon} className="size-5" />
        </span>
        <div>
          <DialogTitle aria-label={"Tasks for " + name}>{name}</DialogTitle>
          <DialogDescription aria-live="polite">{summary || "No chats running or waiting"}</DialogDescription>
        </div>
      </DialogHeader>
      <div className="sp-work-tabs" role="group" aria-label="Bot work">
        {(["Activity", "Tasks", "Upcoming"] as const).map(key =>
          <button type="button" key={key} ref={key === "Tasks" ? taskButton : undefined}
            aria-label={key} aria-pressed={section === key} onClick={() => select(key)}>
            <span>{key}</span><span aria-hidden>{key === "Activity" ? "Now" : key === "Upcoming" ? "Next" : key}</span>
          </button>)}
      </div>
      <div key={section} className="sp-work-body">
        <div className="sp-work-pane" onClick={follow}>
          {section === "Activity" && <>
            {!openCount(work) && !work.recent.length && <p>When this bot or one of its subthreads starts work, it will appear here.</p>}
            {groups.map(group => <RowGroup key={group} group={group} rows={work[group]} name={name}
              botId={bot.id} visit={visit} inspect={inspect} />)}
          </>}
          {section === "Tasks" && <>
            {(entries.length > 0 || childId) && <label className="sp-work-select">Chat
              <select value={childId ?? ""} onChange={e => choose(e.target.value || null)}>
                <option value="">{name} · Main chat</option>
                {!target && <option value={childId!} disabled>Chat unavailable</option>}
                {entries.map(({thread}) => <option value={thread.id} key={thread.id}>{thread.displayTitle}</option>)}
              </select>
            </label>}
            {target ? <TaskBody key={target.id} threadId={target.id} projectId={bot.projectId}
              active={target.status === "active"}
              chatLabel={"“" + (target === bot ? name : target.displayTitle) + "”"} /> :
              <p role="status">This chat is no longer under this bot. Choose another chat.</p>}
          </>}
          {section === "Upcoming" && (connected ?
            <BotSchedules projectId={bot.projectId} threadId={bot.id} dirty={false}
              close={() => { close(); onNavigate?.(); }} /> :
            <p>Schedules belong to the original bot chat. This provider session has its own tasks.</p>)}
        </div>
        <div className="sp-work-foot">
          <button type="button" onClick={() => visit(chat.id)}>
            {chat === bot ? "Open bot chat" : "Open subthread"} <Icon name="ArrowRight" className="size-4" />
          </button>
        </div>
      </div>
    </DialogContent>
  </Dialog>;
}

// Subscribe to the sidebar only when requested from the bot's composer.
function ComposerWorkDialog({ id, project, profile, close, restore }: {
  id: string; project: string; profile: AssistantProfile; close: () => void; restore: () => void;
}) {
  const navigate = useBbNavigate();
  const { threads, status } = experimental_useSidebarThreads({ experimental_lifecycles: ["active"] });
  const work = useMemo(() => indexBotWork(threads)(id), [threads, id]);
  if (status !== "ready" || !work || work.bot.projectId !== project)
    return <Dialog open onOpenChange={value => { if (!value) close(); }}>
      <DialogContent onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restore}>
        <DialogTitle>Bot tasks</DialogTitle>
        <DialogDescription>{status === "loading" ? "Checking chats…" : "Can’t verify this bot in the sidebar."}</DialogDescription>
      </DialogContent>
    </Dialog>;
  return <BotWorkDialog work={work} profile={profile} connected initial={openCount(work) ? "Activity" : "Tasks"}
    close={close} restore={restore} open={(threadId, split) => {
      if (threadId === id) return;
      beforeOpen(threads.find(t => t.id === threadId));
      navigate.toThread(threadId, { split });
    }} />;
}

export function ComposerTasks({ id, project, profile }: { id: string; project: string; profile: AssistantProfile }) {
  const [trigger, change] = useState<HTMLButtonElement | null>(null);
  return <>
    <button type="button" className="sp-bot-tasks" title="Bot tasks" aria-label="Bot tasks" aria-haspopup="dialog"
      onClick={e => change(e.currentTarget)}><TaskGlyph /><span>Tasks</span></button>
    {trigger && <ComposerWorkDialog id={id} project={project} profile={profile} close={() => change(null)}
      restore={() => { if (trigger.isConnected) trigger.focus({ preventScroll: true }); }} />}
  </>;
}
