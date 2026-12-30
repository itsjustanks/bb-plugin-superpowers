import { Fragment, useId, useMemo, type ReactNode } from "react";
import { type PluginSidebarProject, experimental_useSidebarNavigation, experimental_useSidebarThreadSplit } from "@get-bb/plugin-sdk/app";
import { activityGroups, attentionTime, type ChatActivity, type Destination, type FocusView } from "@/lib/chat-activity";
import { shortChatTime } from "@/lib/time";
import { useChat, useT } from "./chat-context";
import { DecisionLabel } from "./decision-label";
import { ActivitySheet } from "./activity-sheet";
import { activityDuration, liveStatus } from "@/lib/thread-activity";
import { Avatar } from "./chat-row";
import { Icon } from "./ui/icon";

export function RequestIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M12 7v5m0 2.5v1M6 4h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H9l-5 3v-4a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3Z"/>
      </svg>;
}

type Open = (id: string, split: boolean) => void;

// BB normally places both shortcuts just above the list. Only supply
// missing actions here, so a custom navigation choice keeps them reachable.
export function FocusTabs({ view, choose, count, optional = 0, recent = 0, options, toggleOptions, folder, folderName, search, create, top }: {
  search: ReactNode; create: ReactNode; top: ReactNode;
  view: FocusView; choose: (view: FocusView) => void; count: number; optional?: number; recent?: number;
  options: boolean; toggleOptions: () => void; folder: boolean; folderName?: string | null;
}) {
  const t = useT();
  const navigation = experimental_useSidebarNavigation();
  const visible = navigation.items.filter(i => i.isVisible && !i.isDisabled);
  const has = (kind: "new-thread" | "search-threads") => visible.some(i => i.action.kind === kind);
  const showSearch = !options && !has("search-threads") && search;
  const showCreate = !options && !has("new-thread") && create;
  const needs = t("status.waiting") + (count ? " " + count : "");
  const optionalHint = optional ? t("focus.followUps") + " · " + optional : undefined;
  return <div className="sp-focus-tabs" role="group" aria-label={t("focus.views")}
    data-shortcuts={Number(!!showSearch) + Number(!!showCreate)}>
    {showSearch}
    <label className="sp-view-select">
      <span aria-hidden="true">{folder ? folderName || t("folder.tabs") : view === "needs" ? t("status.waiting") :
        view === "activity" ? t("focus.activity") : <>
          <span className="sp-view-long">{t("focus.allChats")}</span><span className="sp-view-short">{t("folder.all")}</span>
        </>}</span>
      {!folder && view === "needs" && count > 0 && <b aria-hidden="true">{count > 99 ? "99+" : count}</b>}
      <Icon name="ChevronDown" />
      <select aria-label={t("focus.views")} value={folder ? "folder" : view} onChange={event => {
        const value = event.currentTarget.value;
        if (value === "all" || value === "needs" || value === "activity") choose(value);
      }}>
        {folder && <option disabled value="folder">{folderName || t("folder.tabs")}</option>}
        <option value="all">{t("focus.allChats")}</option>
        <option value="needs">{[needs, optionalHint].filter(Boolean).join(" · ")}</option>
        <option value="activity">{t("focus.activity")}{recent > 0 && " · " + recent}</option>
      </select>
    </label>
    <button type="button" className="sp-all-tab" aria-pressed={view === "all" && !folder} onClick={() => choose("all")}>
      {t("folder.all")}
    </button>
    <button type="button" className="sp-needs-tab" aria-pressed={view === "needs"} onClick={() => choose("needs")}
      aria-label={needs} aria-description={optionalHint} title={optionalHint ? needs + " · " + optionalHint : needs}
      data-optional={optional > 0 && !count || undefined}>
      <RequestIcon />
      <span>{t("status.waiting")}</span>{count > 0 && <b data-wide={count >= 10 || undefined}>{count > 99 ? "99+" : count}</b>}
      {!count && optional > 0 && <i aria-hidden="true">{optional > 99 ? "99+" : optional}</i>}
    </button>
    <button type="button" aria-pressed={view === "activity"} onClick={() => choose("activity")}
      title={t("focus.activity")} aria-label={t("focus.activity")} className="sp-activity-tab">
      <span>{t("focus.activity")}</span>
      <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <path d="M2 12h5l3-9 4 18 3-9h5" />
      </svg>
    </button>
    {showCreate && <span className="sp-focus-create">{showCreate}</span>}
    {!options && top}
    <button type="button" className="sp-focus-options" aria-expanded={options} data-folder={folder && options || undefined}
      title={t("focus.options")} aria-label={t("focus.options")} onClick={toggleOptions}>
      <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M3 7h8m4 0h6M3 17h3m4 0h11" /><circle cx="13" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>
      </svg>
    </button>
  </div>;
}

function Target({ item, open, active, children, preview = false }: {
  item: Destination; open: Open; active: string | null; preview?: boolean; children: ReactNode;
}) {
  const { thread, root, reason } = item;
  const { splitProps } = experimental_useSidebarThreadSplit(thread.id);
  return <a href={thread.href} data-sp-peek={thread.id} data-sidebar-thread-id={thread.id} data-chat-anchor="" data-reason={reason}
    aria-current={active === thread.id ? "page" : undefined} draggable={false}
    data-chat-parent={preview ? root.thread.id : undefined} data-chat-depth={preview ? 1 : undefined}
    onPointerDown={splitProps.onPointerDown} onClick={e => {
      if (e.button !== 0 || e.altKey || e.shiftKey) return;
      e.preventDefault();
      open(thread.id, e.ctrlKey || e.metaKey);
    }}>{children}</a>;
}

function SubthreadArrow() {
  return <svg aria-hidden="true" viewBox="0 0 16 16" width="1em" height="1em" className="inline-block shrink-0 align-text-bottom"
    fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 2.75V8a2 2 0 0 0 2 2h8m-3-3 3 3-3 3" />
  </svg>;
}

export function WaitingChild({ items, active, open, more }: {
  items: Destination[]; active: string | null; open: Open; more: () => void;
}) {
  const t = useT();
  const item = items[0];
  if (!item) return null;
  return <li className="sp-waiting-child">
    <Target item={item} open={open} active={active} preview>
      <SubthreadArrow />
      <strong title={item.thread.displayTitle}>{item.thread.displayTitle}</strong>
      <span>{t(item.reason === "failed" ? "focus.failed" : "status.waiting")}</span>
      {items.length === 1 && <Icon name="ChevronRight" className="size-3" />}
    </Target>
    {items.length > 1 && <button type="button" onClick={more} title={t("status.waiting")}
      aria-label={t("status.waiting") + " +" + (items.length - 1)}>+{items.length - 1}</button>}
  </li>;
}

const labels = { working: "status.working", queued: "focus.queued", unread: "focus.unread" } as const;

type FocusProps = {
  snapshot: ChatActivity; view: "needs" | "activity"; active: string | null; open: Open;
  more: () => void; limit: number; now: number; projects: readonly PluginSidebarProject[];
  followUpsOpen: boolean; toggleFollowUps: () => void;
};

function NeedsList({ snapshot, active, open, more, limit, now, projects, followUpsOpen, toggleFollowUps }: FocusProps) {
  const { i18n } = useChat();
  const { t } = i18n;
  const disclosure = useId();
  const names = useMemo(() => new Map(projects.map(project => [project.id, project.name])), [projects]);
  const { counts, required, needs, totals } = snapshot;
  const optional = snapshot.followUps.size;
  const summary = activityGroups.filter(key => totals[key])
    .map(key => t(`focus.${key}Count`, { count: totals[key] })).join(" · ");
  const detail = [
    counts.draft && t("focus.draftCount", { count: counts.draft }),
    counts.suggestion && t("focus.suggestionCount", { count: counts.suggestion }),
  ].filter(Boolean).join(" · ");

  function row(item: Destination,index:number) {
    const { thread, reason, root } = item;
    const parent = item.parent ?? (thread.id !== root.thread.id ? root.thread : null);
    const project = names.get(thread.projectId) || t("folder.personal");
    const failedSend = thread.queuedWork === "failed" || thread.indicator === "queued-failed";
    const label = t(reason === "reply" ? "status.waitingReply" : reason === "failed"
      ? failedSend ? "status.sendFailed" : "status.error"
      : reason === "draft" ? "row.draft" : "focus.suggestion");
    const time = reason === "reply" || reason === "failed" ? attentionTime(thread) : thread.updatedAt;
    const context = parent ? project + " · " + parent.displayTitle : project;
    return <Target key={thread.id} item={item} active={active} open={open}>
      <span className="sp-need-icon" title={label} aria-hidden="true">
        {reason === "reply" ? <RequestIcon /> : reason === "failed" ?
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
            <circle cx="12" cy="12" r="9"/><path d="M12 7.5v5m0 3.5v.1" />
          </svg> : <Icon name={reason === "draft" ? "Edit" : "Sparkles"} />}
      </span>
      <strong title={thread.displayTitle}>{thread.displayTitle}</strong>
      <time title={new Date(time).toLocaleString()}>{shortChatTime(time, now, i18n)}</time>
      <div title={label + " · " + context}>
        {reason === "reply" && index<6
          ? <DecisionLabel key={thread.id+"-"+time} thread={thread}/> : label} · {""}
        {project}
        {parent && <> <SubthreadArrow /> <span>{parent.displayTitle}</span></>}
      </div>
    </Target>;
  }

  return <section className="sp-focus-list sp-needs-list" aria-label={t("status.waiting")}>
    {!required && !optional && <p role="status"><Icon name="Check" className="size-4" />{t("focus.clear")}</p>}
    {counts.reply > 0 && <h3>{t("pulse.decisions")} <span>{counts.reply}</span></h3>}
    {needs.slice(0, Math.min(counts.reply, limit)).map(row)}
    {counts.failed > 0 && limit > counts.reply && <h3>{t("pulse.failed")} <span>{counts.failed}</span></h3>}
    {needs.slice(counts.reply, Math.min(required, limit)).map(row)}
    {optional > 0 && limit >= required && <>
      <button type="button" className="sp-follow-toggle" aria-controls={disclosure}
        aria-expanded={followUpsOpen} onClick={toggleFollowUps}>
        <span><strong>{t("focus.followUps")}</strong><small>{detail}</small></span>
        <Icon name={followUpsOpen ? "ChevronDown" : "ChevronRight"} className="size-4 shrink-0" />
      </button>
      <div id={disclosure} hidden={!followUpsOpen}>{followUpsOpen && <>
        {counts.draft>0 && <h3>{t("row.draft")} <span>{counts.draft}</span></h3>}
        {needs.slice(required,Math.min(required+counts.draft,limit)).map(row)}
        {counts.suggestion>0 && required+counts.draft<limit && <h3>{t("focus.suggestion")} <span>{counts.suggestion}</span></h3>}
        {needs.slice(required+counts.draft,limit).map(row)}
      </>}</div>
    </>}
    {summary && limit >= (followUpsOpen ? needs.length : required) &&
      <button type="button" onClick={more} className="sp-other-activity">
        <i className={totals.working ? "chat-spinner" : "chat-lane-dot"} data-lane="working" />
        <span><strong className="sr-only">{t("focus.other")} </strong><small>{summary}</small></span>
        <Icon name="ChevronRight" className="size-3 shrink-0" />
      </button>}
  </section>;
}

export function FocusList(props: FocusProps) {
  const {snapshot,projects,open}=props;
  const t=useT();
  const names=useMemo(()=>new Map(projects.map(p=>[p.id,p.name])),[projects]);
  return <>
    <ActivitySheet title={t("pulse.label")} subtitle={t("pulse.subtitle")}
      centre threads={snapshot.threads} onOpen={open} projects={names} followUps={snapshot.followUps}>
      <Icon name="Layers"/><span>{t("pulse.label")}</span>
      <small>{snapshot.totals.working} {t("status.working").toLocaleLowerCase()}</small><Icon name="ChevronRight"/>
    </ActivitySheet>
    <Feed {...props}/>
  </>;
}

function Feed(props: FocusProps) {
  const { i18n } = useChat();
  if (props.view === "needs") return <NeedsList {...props} />;
  const { snapshot, active, open, limit, now } = props;
  const { t } = i18n;
  const entries = snapshot.activity.slice(0, limit);
  return <section className="sp-focus-list" aria-label={t("focus.activity")}>
    {!entries.length && <p role="status">{t("focus.empty")}</p>}
    {entries.map((item, i) => {
      const { thread, reason, root } = item;
      if (reason !== "working" && reason !== "queued" && reason !== "unread") return null;
      const parent = item.parent ?? (thread.id !== root.thread.id ? root.thread : null);
      const status=liveStatus(thread);
      const duration=activityDuration({thread,status},now);
      return <Fragment key={thread.id}>
        {entries[i - 1]?.reason !== reason && <h3>{t(labels[reason])} · {snapshot.totals[reason]}</h3>}
        <Target item={item} active={active} open={open}>
          <Avatar size="md" row={{ ...root, thread, lane: null }} />
          <strong title={thread.displayTitle}>{thread.displayTitle}</strong>
          <time title={new Date(thread.updatedAt).toLocaleString()}>{duration || shortChatTime(thread.updatedAt, now, i18n)}</time>
          <div>
            {reason === "working" && <span className="chat-lane-text" data-lane="working">
              <i aria-hidden className="chat-spinner" />{status==="Working"?t("status.working"):status} · </span>}
            {reason==="queued" && <span>{status==="Waiting for host"?t("status.waitingForHost"):t("focus.queued")} · </span>}
            {reason === "unread" && thread.indicator === "unread-success" &&
              <span data-lane="done" className="chat-lane-text">{t("status.done")} · </span>}
            {parent?.displayTitle ?? (root.project?.name || t("folder.personal"))}</div>
        </Target>
      </Fragment>;
    })}
  </section>;
}
