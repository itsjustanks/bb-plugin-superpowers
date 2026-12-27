import { Fragment, type ReactNode } from "react";
import { experimental_useSidebarNavigation, experimental_useSidebarThreadSplit } from "@get-bb/plugin-sdk/app";
import { activityGroups, type ChatActivity, type Destination, type FocusView } from "@/lib/chat-activity";
import { shortChatTime } from "@/lib/time";
import { useChat, useT } from "./chat-context";
import { Avatar } from "./chat-row";
import { Icon } from "./ui/icon";

type Open = (id: string, split: boolean) => void;

// BB normally places both shortcuts just above the list. Only supply
// missing actions here, so a custom navigation choice keeps them reachable.
export function FocusTabs({ view, choose, count, optional = 0, options, toggleOptions, folder, search, create, top }: {
  search: ReactNode; create: ReactNode; top: ReactNode;
  view: FocusView; choose: (view: FocusView) => void; count: number; optional?: number;
  options: boolean; toggleOptions: () => void; folder: boolean;
}) {
  const t = useT();
  const navigation = experimental_useSidebarNavigation();
  const visible = navigation.items.filter(i => i.isVisible && !i.isDisabled);
  const has = (kind: "new-thread" | "search-threads") => visible.some(i => i.action.kind === kind);
  const showSearch = !options && !has("search-threads") && search;
  const showCreate = !options && !has("new-thread") && create;
  const needs = t("status.waiting") + (count ? " " + count : "");
  return <div className="sp-focus-tabs" role="group" aria-label={t("focus.views")}
    data-shortcuts={Number(!!showSearch) + Number(!!showCreate)}>
    {showSearch}
    <button type="button" className="sp-all-tab" aria-pressed={view === "all" && !folder} onClick={() => choose("all")}>
      {t("folder.all")}
    </button>
    <button type="button" className="sp-needs-tab" aria-pressed={view === "needs"} onClick={() => choose("needs")}
      aria-label={needs} title={needs} data-optional={optional > 0 && count === optional || undefined}>
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M12 7v5m0 2.5v1M6 4h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H9l-5 3v-4a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3Z"/>
      </svg>
      <span>{t("status.waiting")}</span>{count > 0 && <b data-wide={count >= 10 || undefined}>{count > 99 ? "99+" : count}</b>}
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
    <button type="button" className="sp-focus-options" aria-expanded={options} data-folder={folder || undefined}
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
  return <a href={thread.href} data-sidebar-thread-id={thread.id} data-chat-anchor="" data-reason={reason}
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

export function FocusList({ snapshot, view, active, open, more, limit, now }: {
  snapshot: ChatActivity; view: "needs" | "activity"; active: string | null; open: Open;
  more: () => void; limit: number; now: number;
}) {
  const { i18n } = useChat();
  const { t } = i18n;
  const entries = snapshot[view].slice(0, limit);
  const needs = view === "needs";
  const summary = activityGroups.filter(key => snapshot.totals[key])
    .map(key => t(`focus.${key}Count`, { count: snapshot.totals[key] })).join(" · ");
  return <section className="sp-focus-list" aria-label={t(needs ? "status.waiting" : "focus.activity")}>
    {!entries.length && <p role="status">{t(needs ? "focus.clear" : "focus.empty")}</p>}
    {entries.map((item, i) => {
      const { thread, reason, root } = item;
      const project = root.project?.name || t("folder.personal");
      const parent = item.parent ?? (thread.id !== root.thread.id ? root.thread : null);
      const optional = reason === "draft" || reason === "suggestion";
      const previous = entries[i - 1];
      const section = optional ? t("focus.followUps") : reason === "reply" || reason === "failed"
        ? project : t(labels[reason]) + " · " + snapshot.totals[reason];
      const heading = !previous || (optional
        ? previous.reason !== "draft" && previous.reason !== "suggestion"
        : needs ? previous.root.project?.id !== root.project?.id : previous.reason !== reason);
      const failedSend = thread.queuedWork === "failed" || thread.indicator === "queued-failed";
      return <Fragment key={thread.id}>
        {heading && <h3>{section}</h3>}
        <Target item={item} active={active} open={open}>
          {!needs && <Avatar size="md" row={{ ...root, thread, lane: null }} />}
          {optional ? <small>
            <Icon name={reason === "draft" ? "Edit" : "Sparkles"} className="size-3" />
            {t(reason === "draft" ? "row.draft" : "focus.suggestion")}
          </small> : needs && <small><i />{t(reason === "reply" ? "status.waitingReply" : failedSend ? "status.sendFailed" : "status.error")}</small>}
          <strong title={thread.displayTitle}>{thread.displayTitle}</strong>
          {needs ? <span aria-hidden>→</span> : <time title={new Date(thread.updatedAt).toLocaleString()}>
            {shortChatTime(thread.updatedAt, now, i18n)}
          </time>}
          {(parent || !needs || optional) && <div>
            {reason === "working" && <span className="chat-lane-text" data-lane="working">
              <i aria-hidden className="chat-spinner" />{t("status.working")} · </span>}
            {reason === "unread" && thread.indicator === "unread-success" &&
              <span data-lane="done" className="chat-lane-text">{t("status.done")} · </span>}
            {parent && needs && <><SubthreadArrow />{" "}</>}
            {parent?.displayTitle ?? project}</div>}
        </Target>
      </Fragment>;
    })}
    {needs && summary && <button type="button" onClick={more} className="sp-other-activity">
      <i className={snapshot.totals.working ? "chat-spinner" : "chat-lane-dot"} data-lane="working" />
      <span><strong>{t("focus.other")}</strong><small>{summary}</small></span>
      <Icon name="ChevronRight" className="size-3" />
    </button>}
  </section>;
}
