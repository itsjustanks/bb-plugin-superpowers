// One chat in the list. The row is an anchor on the thread's href, with the
// two data attributes bb's thread shortcuts (⌘1…9, next/previous) look for,
// and with bb's split-drag handler, so it behaves like bb's own row. A pinned
// row is also sortable: its <li> takes the drag, its anchor the split.
import { SwipeActions } from "./swipe-actions";
import { useRowSwipe } from "@/hooks/use-row-swipe";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import {
  ThreadTitle,
  experimental_Icon as RegisteredIcon,
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders,
  experimental_useThreadActions,
  experimental_useSidebarThreadSplit,
  useSidebarThreadDraft,
  useSidebarThreadRowStatus,
  useSidebarThreadShortcut,
} from "@get-bb/plugin-sdk/app";

import { Icon } from "@/components/ui/icon";
import { BotCall } from "./bot-call";
import type { MessageMatch } from "@/hooks/use-message-search";
import { useRefreshMuted } from "@/hooks/use-muted";
import { useSortableItem, type SortableBindings } from "@/hooks/use-sortable";
import { avatarBackground, colorById, swatch } from "@/lib/colors";
import { useSidebarLeads } from "@/hooks/use-project-leads";
import { earlier, sessionOf } from "@/lib/provider-sessions";
import { defaultProfile, shortcutIds, type AssistantProfile } from "@/lib/assistant";
import { roles, type Role } from "@/lib/assistant-rules";
import { avatarLetter, type Chat } from "@/lib/model";
import { laneOf, statusMessage } from "@/lib/status";
import { SidebarRun, sidebarWorker } from "./sidebar-run";
import { BotTray, type BotTrayProps } from "./bot-home";
import { Grip } from "./sidebar-order";
import { reasonFor, type FollowUp } from "@/lib/chat-activity";
import { formatChatTime, shortChatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useChat } from "./chat-context";
import { useChatIcons } from "./chat-icons";
import { ChatMenu } from "./chat-menu";
import { useProjectColors } from "./project-colors";
import { RenameInput } from "./rename-input";
import { RowQuickActions } from "./row-actions";
import { SubThreadToggle } from "./sub-threads";
import { toActionTarget } from "./thread-actions";

export type ProviderSummary = ReturnType<typeof experimental_useProviders>["providers"][number];

export function Avatar({ row, size, profile }: { row: Pick<Chat,"thread"|"project"|"lane">; size: "md" | "sm"; profile?: AssistantProfile }) {
  const { avatar, assistantThreadId } = useChat().settings;
  const color = useProjectColors().threadColorOf(row.thread, row.project?.id ?? null);
  const { iconOf } = useChatIcons();
  const busy = row.lane === "working" || row.lane === "attention";
  return (
    <span
      aria-hidden="true"
      data-sp-avatar={size}
      className={cn(
        "relative grid shrink-0 place-items-center rounded-full font-semibold text-white",
        size === "md" ? "size-9 text-sm" : "size-5",
      )}
      style={{ background: avatarBackground(profile?.color ? colorById(profile.color) : color) }}
    >
      {profile || shortcutIds(assistantThreadId).includes(row.thread.id) ? (
        <Icon name={profile?.icon ?? "Bot"} className={size === "md" ? "size-5" : "size-3.5"} />
      ) : avatar === "icon" ? (
        <Icon name={iconOf(row.thread.id, row.thread.displayTitle)} className={size === "md" ? "size-[18px]" : "size-3"} />
      ) : (
        avatarLetter(row)
      )}
      {busy ? (
        <span
          data-lane={row.lane ?? undefined}
          className="absolute -bottom-0.5 -right-0.5 grid size-3.5 place-items-center rounded-full bg-sidebar"
        >
          <span className="chat-lane-dot chat-pulse size-2 rounded-full" />
        </span>
      ) : null}
    </span>
  );
}

/** Status first, then another plugin's row status, then the draft marker. */
export function StatusBadge({ row, active, short = false, followUp }: { row: Pick<Chat,"thread"|"lane"|"busyChildren">; active: boolean; short?: boolean; followUp?: FollowUp }) {
  const { t } = useChat().i18n;
  const { thread, lane } = row;
  const rowStatus = useSidebarThreadRowStatus(thread.id);
  const { hasUnsubmittedDraft } = useSidebarThreadDraft(thread.id);
  if (lane === "working" || lane === "attention") {
    const [key, params] = statusMessage(thread, lane);
    const detail = t(key, params);
    const reason = reasonFor(thread);
    const label = t(reason === "failed" ? "focus.failed" : reason === "queued" ? "focus.queued" :
      lane === "working" ? "status.working" : "status.waiting");
    return (
      <span
        data-lane={lane}
        title={row.busyChildren > 0 ? `${detail} · ${t("row.subAgents", { count: row.busyChildren })}` : detail}
        className="sp-status chat-lane-text flex min-w-0 shrink items-center gap-1 font-medium"
      >
        {lane === "working" ? (
          <span className="chat-spinner size-2.5 shrink-0 rounded-full" aria-hidden="true" />
        ) : (
          <span className="chat-lane-dot size-1.5 shrink-0 rounded-full" aria-hidden="true" />
        )}
        <span className="truncate">{lane === "working" && !short && reason !== "queued" ? detail : label}</span>
        {row.busyChildren > 0 ? <span className="sp-busy-count shrink-0 tabular-nums">+{row.busyChildren}</span> : null}
      </span>
    );
  }
  if (rowStatus !== null) {
    return (
      <span
        data-tone={rowStatus.tone ?? "default"}
        className="chat-tone-text flex min-w-0 shrink items-center gap-1 font-medium"
      >
        <Icon name={rowStatus.icon} className="size-3 shrink-0" />
        <span className="truncate">{rowStatus.label}</span>
      </span>
    );
  }
  if (followUp === "draft" || (hasUnsubmittedDraft && !active)) {
    return (
      <span className="flex shrink-0 items-center gap-1 font-medium text-destructive">
        <Icon name="Edit" className="size-3" />
        {t("row.draft")}
      </span>
    );
  }
  if (followUp === "suggestion" && !hasUnsubmittedDraft) {
    return <span className="sp-status flex min-w-0 items-center gap-1 text-muted-foreground">
      <Icon name="Sparkles" className="size-3 shrink-0" />
      <span className="truncate">{t("focus.suggestion")}</span>
    </span>;
  }
  if (lane === "done") {
    return (
      <span data-lane="done" className="sp-status chat-lane-text shrink-0 font-medium">
        {t("status.done")}
      </span>
    );
  }
  return null;
}

/** Where the work happens: provider, then project (unless the folder says it), then branch or machine. */
function WhereLine({
  row,
  provider,
  showProject,
  showHost,
  parentTitle,
  simple,
}: {
  row: Chat;
  provider: ProviderSummary | null;
  showProject: boolean;
  showHost: boolean;
  parentTitle?: string;
  simple?: boolean;
}) {
  const { t } = useChat().i18n;
  const { thread } = row;
  const branch = thread.environment?.branchName ?? null;
  const project =
    showProject && row.project !== null ? (row.project.isPersonal ? t("folder.personal") : row.project.name) : null;
  // The machine only tells something when there is more than one.
  const host = showHost ? (thread.host?.name ?? null) : null;
  const parts = (parentTitle ? [parentTitle, project, host] : [project, branch, host]).filter((part): part is string => part !== null && part !== "");
  if (simple && parts.length) {
    const full = [provider?.displayName ?? thread.providerId, ...parts].join(" · ");
    const place = project || branch || host;
    // Contain the absolute screen-reader label even when the visible place
    // truncates. Its static position otherwise widens the sidebar scroller.
    return <span className="sp-where relative min-w-0 flex-1 truncate" title={full}>
      <span aria-hidden="true">{[place, host !== place && host].filter(Boolean).join(" · ")}</span>
      <span className="sr-only start-0 top-0">{full}</span>
    </span>;
  }
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1 text-muted-foreground">
      <ProviderIcon providerKind="agent" provider={provider ?? { id: thread.providerId }} className="size-3 shrink-0" />
      {parentTitle && <Icon name="GitBranch" className="size-3 shrink-0" />}
      {parts.length > 0 ? <span className="min-w-0 truncate" title={parts.join(" · ")}>{parts.join(" · ")}</span> : null}
    </span>
  );
}

const SNIPPET_LEAD = 16;

/** The message search found the chat by: the matched words stand out. */
export function Snippet({ match }: { match: MessageMatch }) {
  const { t } = useChat().i18n;
  const ranges = [...match.highlightRanges].sort((a, b) => a.start - b.start);
  // The sidebar is narrow and the snippet two lines: start a few words before
  // the first match, so the match is what shows.
  const first = ranges[0]?.start ?? 0;
  let from = 0;
  if (first > SNIPPET_LEAD) {
    const space = match.text.lastIndexOf(" ", first - SNIPPET_LEAD);
    from = space === -1 ? first - SNIPPET_LEAD : space + 1;
  }
  const parts: ReactNode[] = from > 0 ? ["…"] : [];
  let at = from;
  for (const range of ranges) {
    if (range.start < at) continue;
    if (range.start > at) parts.push(match.text.slice(at, range.start));
    parts.push(
      <mark key={range.start} className="bg-transparent font-semibold text-foreground">
        {match.text.slice(range.start, range.end)}
      </mark>,
    );
    at = range.end;
  }
  parts.push(match.text.slice(at));
  return (
    <span className="sp-snippet mt-0.5 line-clamp-2 whitespace-normal break-words leading-snug text-muted-foreground">
      {match.from === "user" ? <span className="text-foreground/70">{t("search.you")}</span> : null}
      {parts}
    </span>
  );
}

function UnreadDot({ muted }: { muted: boolean }) {
  const { t } = useChat().i18n;
  return (
    <span
      role="img"
      aria-label={t("row.unread")}
      className={cn("size-2 shrink-0 rounded-full", muted ? "bg-muted-foreground/50" : "chat-unread")}
    />
  );
}

// bb's notifications plugin adds a per-thread level to the thread menu. Its
// evaluated action is the only public read of that level, and its icon says
// which level is in effect, a parent's cap included.
const NOTIFICATIONS_ACTION = "push-notifications/notifications";
const MUTED_ICON = "push-notifications/off";
const NOTIFICATION_KEYS = [NOTIFICATIONS_ACTION];

/** The muted glyph when bb's notifications are off for the thread, else null. */
function useMutedIcon(thread: Chat["thread"]): string | null {
  const target = useMemo(() => toActionTarget(thread), [thread]);
  const [entry] = experimental_useThreadActions(target, { keys: NOTIFICATION_KEYS });
  const muted = entry?.action.icon === MUTED_ICON;
  // The level changed here (from a menu, most likely): the folder badges,
  // which read every thread's level, should follow without waiting.
  const refresh = useRefreshMuted();
  const seen = useRef(muted);
  useEffect(() => {
    if (seen.current === muted) return;
    seen.current = muted;
    refresh();
  }, [muted, refresh]);
  return muted ? MUTED_ICON : null;
}

export function ChatRow({
  row,
  desktop,
  active,
  now,
  provider,
  showProject,
  showHost,
  sortable,
  nestTarget,
  nestSource,
  snippet,
  parentTitle,
  aliasMatch,
  focused = false,
  waiting,
  followUp,
  assistant,
  role,
  onRules,
  onResetPin,
  subThreads = null,
  onOpen,
}: {
  row: Chat;
  desktop?: { activeThreadId:string | null };
  active: boolean;
  now: number;
  provider: ProviderSummary | null;
  /** False inside a project's own folder, where the name would repeat. */
  showProject: boolean;
  /** True when several machines run threads, so the machine name tells something. */
  showHost: boolean;
  /** Only a top-level row can be the destination of an indented drag. */
  nestTarget?: string;
  nestSource?: boolean;
  sortable: SortableBindings | null;
  /** While searching: the message the chat was found by, when its title was not. */
  snippet?: MessageMatch;
  parentTitle?: string;
  aliasMatch?: AssistantProfile;
  focused?: boolean;
  waiting?: boolean;
  followUp?: FollowUp;
  assistant?: { tray: BotTrayProps; profile: AssistantProfile; route: string | null; parent?: string; count?: number; edit: (trigger: HTMLButtonElement) => void };
  role?: Role;
  onRules?: (trigger: HTMLElement) => void;
  onResetPin?: () => void;
  subThreads?: { count: number; bots: number; activity: boolean; expanded: boolean; onToggle: () => void } | null;
  onOpen: (threadId: string, split: boolean) => void;
}) {
  const { settings, i18n } = useChat();
  const { t } = i18n;
  const { thread } = row;
  const placement = useSidebarLeads()?.placed.get(thread.id);
  const filed = placement && row.project
    ? <span className="sp-filed-from" title="Original project for files, instructions and connections">
        From {row.project.isPersonal ? t("folder.personal") : row.project.name}
      </span> : null;
  const ownLane = thread.status === "error" ? "attention" : laneOf(thread);
  const display = focused ? { ...row, busyChildren: 0,
    lane: ownLane ?? (!waiting && !subThreads?.expanded && row.lane === "working" ? "working" : null) } : row;
  // An unread mark already indicates a finished reply. Leave the bot's
  // secondary line for its role, a draft or work that still needs attention.
  const statusRow = assistant && display.lane === "done" ? { ...display, lane: null } : display;
  const { splitProps } = experimental_useSidebarThreadSplit(thread.id);
  const shortcut = useSidebarThreadShortcut(thread.id);
  const stamp = shortcut !== null ? (
    <kbd className="shrink-0 rounded border border-sidebar-border px-1 font-sans sp-mini-text leading-snug text-muted-foreground">
      {shortcut.label}
    </kbd>
  ) : (
    <span title={focused && row.activityAt ? new Date(row.activityAt).toLocaleString(i18n.locale) : undefined} className="sp-chat-time shrink-0 tabular-nums text-muted-foreground">
      {(focused ? shortChatTime : formatChatTime)(row.activityAt, now, i18n)}
    </span>
  );
  const item = useRef<HTMLLIElement>(null);
  const setSortable = sortable?.setNodeRef;
  const bindItem = useCallback((element: HTMLLIElement | null) => {
    item.current = element;
    setSortable?.(element);
  }, [setSortable]);
  const [renameHeight, setRenameHeight] = useState<number | null>(null);
  const renaming = renameHeight !== null;
  const swipe = useRowSwipe(thread.id, !!(renaming || assistant || sortable?.isDragging || thread.isHidden || thread.isArchived));
  // Keep neighbouring chats still when the two-line row becomes one input.
  const rename = () => setRenameHeight(item.current?.getBoundingClientRect().height || 0);
  const details = assistant?.profile.detail;
  const agent = role && roles[role];
  const avatarProfile = assistant?.profile ?? aliasMatch ?? (agent
    ? { ...defaultProfile, color: agent.color, icon: agent.icon } : undefined);
  const colors = useProjectColors();
  const accent = agent || assistant || thread.isPinned ? swatch(avatarProfile?.color
    ? colorById(avatarProfile.color) : colors.threadColorOf(thread, row.project?.id ?? null)) : undefined;
  const compact = details === "minimal" || (!assistant && settings.density === "compact");
  // Keep search matches, handoff counts, bot preferences and placement visible.
  const sessions = sessionOf(thread);
  const worker = desktop && !compact && !assistant && !sessions && !filed && !waiting &&
    !followUp && display.lane === "working" && thread.status !== "error"
    ? sidebarWorker(subThreads?.expanded ? [thread] : [thread, ...row.children], desktop.activeThreadId)
    : undefined;
  const providerName = provider?.displayName ?? thread.providerId;
  const mutedIcon = useMutedIcon(thread);
  const muted = mutedIcon !== null ? (
    <RegisteredIcon name={mutedIcon} aria-label={t("row.muted")} className="size-3 shrink-0 text-muted-foreground" />
  ) : null;

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // Shift and Alt keep the browser's own link behaviour.
    if (event.button !== 0 || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen(thread.id, event.metaKey || event.ctrlKey);
  };

  const toggle =
    subThreads === null ? null : (
      <SubThreadToggle mixed={!!sessions} {...subThreads} />
    );

  const portrait = <Avatar row={display} size={compact && !assistant ? "sm" : "md"} profile={avatarProfile} />;
  const title = (
    <span className={cn("sp-title min-w-0 flex-1 truncate", row.unread ? "font-semibold text-foreground" : "font-medium")}>
      {assistant?.profile.name || aliasMatch?.name || <ThreadTitle threadId={thread.id} />}
    </span>
  );

  return (
    <li
      ref={bindItem}
      {...swipe.bind}
      style={accent ? { ...sortable?.style, "--sp-agent": accent } as CSSProperties : sortable?.style}
      data-chat-row={thread.id}
      data-nest-target={nestTarget !== undefined || undefined}
      data-nest-source={nestSource || undefined}
      data-row-lifted={sortable?.isDragging || undefined}
      data-sp-placed={!!onResetPin || undefined}
      data-sp-pinned={thread.isPinned || undefined}
      data-sp-agent={agent?.title ?? (assistant ? "Shortcut" : undefined)}
      className={cn("group/row relative list-none", sortable?.isDragging && "rounded-lg bg-sidebar shadow-lg")}
    >
      {!renaming && assistant && <button type="button" className="sp-bot-portrait sp-strip-button"
        aria-haspopup="dialog" aria-label="Bot settings" aria-description={assistant.profile.name || thread.displayTitle}
        title={"Bot settings · " + (assistant.profile.name || thread.displayTitle)}
        onClick={e => assistant.edit(e.currentTarget)}>
        {portrait}
        <span className="sp-avatar-gear"><Icon name="Settings" className="size-3" /></span>
      </button>}
      {renaming ? (
        <div className="flex min-h-8 items-center gap-2 rounded-lg bg-sidebar-accent px-2"
          style={{ minHeight: renameHeight || undefined }}>
          <Avatar row={row} size={compact && !assistant ? "sm" : "md"} profile={avatarProfile} />
          <RenameInput thread={thread} onDone={() => setRenameHeight(null)} />
        </div>
      ) : (
        <ChatMenu row={row} onResetPin={onResetPin} onOpen={onOpen} onRename={rename} onRules={onRules ? () => {
          const trigger = item.current?.querySelector<HTMLElement>("[data-chat-anchor]");
          if (trigger) onRules(trigger);
        } : undefined}>
          <a
            {...sortable?.handleProps}
            onMouseDown={undefined}
            onTouchStart={undefined}
            aria-description={sortable ? t("nest.hint") : undefined}
            href={thread.href}
            data-sidebar-thread-shortcut-target=""
            title={assistant ? assistant.profile.name || thread.displayTitle : undefined}
            data-chat-parent={assistant?.parent}
            data-chat-depth={assistant?.parent ? 1 : undefined}
            data-sidebar-thread-id={thread.id}
            data-sp-peek={worker?.id ?? thread.id}
            data-chat-anchor=""
            aria-current={active ? "page" : undefined}
            aria-keyshortcuts={shortcut?.ariaKeyshortcuts}
            draggable={false}
            onClick={onClick}
            onPointerDown={event => {
              if (!(event.target as Element).closest(".sp-row-grip")) splitProps.onPointerDown?.(event);
            }}
            onDoubleClick={(event) => {
              event.preventDefault();
              rename();
            }}
            className={cn(
              "flex select-none items-center rounded-lg text-sidebar-foreground no-underline outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              compact
                ? cn("sp-compact gap-2 px-2", snippet === undefined && !parentTitle ? "h-8" : "min-h-8 py-1")
                : "sp-roomy gap-3 px-2 py-2",
              active ? "bg-sidebar-accent text-foreground" : "group-hover/row:bg-sidebar-accent/60",
            )}
          >
            {sortable ? (
              <span className={cn("sp-row-grip", thread.isPinned && "sp-pin-grip")} title={t("nest.hint")}
                onMouseDown={sortable.handleProps.onMouseDown} onTouchStart={sortable.handleProps.onTouchStart}>
                {portrait}<Grip />
              </span>
            ) : !assistant && portrait}
            {assistant?.count ? <span className="sr-only">
              {assistant.count} pending inbox {assistant.count === 1 ? "event" : "events"}
            </span> : null}
            {agent && <span className="sr-only">{agent.title} rules enabled</span>}
            {compact && (snippet !== undefined || parentTitle) ? (
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  {title}
                  {stamp}
                </span>
                {parentTitle && <span className="sp-search-trail"><Icon name="GitBranch" className="size-3 shrink-0" />
                  <span className="truncate">{parentTitle}</span></span>}
                {snippet && <Snippet match={snippet} />}
              </span>
            ) : compact ? (
              <>
                {title}
                <span className="sp-compact-info flex shrink-0 items-center gap-1.5"
                  data-urgent={display.lane === "attention" || display.lane === "working" || undefined}
                >
                  {filed}
                  {sessions && <span title={providerName} className="sp-provider">
                    <ProviderIcon providerKind="agent" provider={provider ?? { id: thread.providerId }} className="size-3" />
                  </span>}
                  <StatusBadge followUp={followUp} row={statusRow} active={active} short />
                  {muted}
                  {thread.isPinned ? (
                    <Icon name="Pin" aria-label={t(onResetPin ? "order.placed" : "row.pinned")} className="sp-pin size-3 shrink-0 text-muted-foreground" />
                  ) : null}
                  {row.unread ? <UnreadDot muted={mutedIcon !== null} /> : null}
                  <span className="sp-compact-time">{stamp}</span>
                </span>
              </>
            ) : (
              <span className="min-w-0 flex-1" data-stack-time={!assistant && shortcut === null && !snippet || undefined}>
                <span className="sp-title-line flex items-center gap-1.5">
                  <span className="sp-identity contents">
                    {title}
                    {assistant && row.unread && <UnreadDot muted={mutedIcon !== null} />}
                    {muted}
                    {thread.isPinned ? (
                      <Icon name="Pin" aria-label={t(onResetPin ? "order.placed" : "row.pinned")} className="sp-pin size-3 shrink-0 text-muted-foreground" />
                    ) : null}
                  </span>
                  {!shortcut && (worker || (focused && (subThreads || thread.isPinned))) ?
                    <span className="sr-only">{stamp}</span> : stamp}
                </span>
                <span className="sp-location flex items-center">
                  {worker ? <SidebarRun thread={worker} selected={worker.id===desktop?.activeThreadId}
                    named={worker.id!==thread.id} now={now}/> : <>
                    <StatusBadge followUp={followUp} row={statusRow} active={active} short={focused} />
                    {agent && (!assistant || role !== "assistant") && (!details || details === "provider") && !parentTitle && !snippet &&
                      <span className="sp-agent-role" aria-hidden="true">{agent.title}</span>}
                    {filed ?? (details === "provider" || (sessions && !parentTitle && details !== "workspace") || (agent && !parentTitle && !snippet && !details) ?
                      <span className="sp-provider-caption" data-role-detail={agent && !details && !sessions || undefined} title={providerName}>
                        <ProviderIcon providerKind="agent" provider={provider ?? { id: thread.providerId }} className="size-3 shrink-0" />
                        <span className="truncate">{providerName}</span>
                        {sessions && !earlier(thread) && <span className="sp-previous-count">+{sessions.ids.length - 1} earlier</span>}
                      </span> :
                      <WhereLine row={row} provider={provider} showProject={showProject || details === "workspace"}
                        showHost={showHost} parentTitle={parentTitle} simple={focused && !parentTitle && !snippet && !assistant} />)}
                  </>}
                  {!assistant && row.unread && <UnreadDot muted={mutedIcon !== null} />}
                </span>
                {snippet !== undefined ? <Snippet match={snippet} /> : null}
              </span>
            )}
          </a>
        </ChatMenu>
      )}
      {!renaming && toggle}
      {!renaming && assistant && <BotCall
        working={thread.status === "active"}
        key={JSON.stringify([thread.id, thread.providerId, thread.projectId, thread.environment?.id, assistant.route])}
        target={{ id: thread.id, providerId: thread.providerId, projectId: thread.projectId, environmentId: thread.environment?.id ?? null }}
        name={assistant.profile.name || thread.displayTitle} provider={providerName}
        openChat={() => onOpen(thread.id, false)} icon={assistant.profile.icon} accent={accent ?? "var(--primary)"} />}
      {!renaming && assistant && <BotTray {...assistant.tray} />}
      {nestTarget !== undefined && <span className="sp-nest-tag" data-compact={compact || undefined} role="status">
        <span className="sr-only">{t("nest.drop")}</span>
        <bdi>{thread.displayTitle}</bdi>
        <span><svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor"
          strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5">
          <path d="M3 2v5a3 3 0 0 0 3 3h7M10 7l3 3-3 3"/>
        </svg><bdi>{nestTarget}</bdi></span>
      </span>}
      {swipe.open && <SwipeActions thread={thread} close={swipe.close}
        leaf={!row.children.length && !subThreads?.count && !row.mainChat}/>}
      {renaming || assistant ? null : <RowQuickActions thread={thread} onRename={rename} />}
    </li>
  );
}

/** Keep the same anchor for opening, renaming, keyboard dragging and split view. */
export function SortableChatRow(props: Omit<Parameters<typeof ChatRow>[0], "sortable">) {
  const sortable = useSortableItem(props.row.thread.id);
  return <ChatRow {...props} sortable={sortable} />;
}
