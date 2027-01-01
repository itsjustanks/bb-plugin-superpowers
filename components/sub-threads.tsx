// Folded sub-agents, opened under their chat (the "Expandable sub-agents"
// setting). The chat's row gets an arrow with the count; open, the children
// follow as small rows, each nested under the thread that started it, so a
// lead and its workers read as one tree.
//
// Child rows are anchors on the thread's href, reached with the arrow keys
// like any row, but without bb's ⌘1…9 target: those numbers belong to the
// chats, and children appearing would renumber them. Each has bb's own thread
// menu (archive, delete, rename, …) plus "Make a separate chat", and the row's
// quick actions on hover.
import { SwipeActions } from "./swipe-actions";
import { useRowSwipe } from "@/hooks/use-row-swipe";
import { useMemo, useRef, useState } from "react";
import { usePromoteChild } from "@/hooks/use-promote-child";
import {
  ThreadTitle,
  experimental_ProviderIcon as ProviderIcon,
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_THREAD_ACTION_GROUPS as GROUPS,
  experimental_useSidebarThreadSplit,
  type PluginThreadActionsInlineItem,
} from "@get-bb/plugin-sdk/app";

import { Icon } from "@/components/ui/icon";
import type { ProviderSummary } from "./chat-row";
import { childTree, type Chat, type ChildNode } from "@/lib/model";
import { sidebarReason, type Parent } from "@/lib/child-archive";
import { earlier, sessionOf } from "@/lib/provider-sessions";
import type { FollowUp } from "@/lib/chat-activity";
import { laneOf, statusMessage } from "@/lib/status";
import { activityDuration, liveStatus } from "@/lib/thread-activity";
import { formatChatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useChat } from "./chat-context";
import { RenameInput } from "./rename-input";
import { RowQuickActions } from "./row-actions";
import { toActionTarget } from "./thread-actions";
import { Grip } from "./sidebar-order";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

/** Deeper levels stop indenting: the sidebar is narrow. */
const MAX_INDENT = 4;

/** The arrow and count on a chat with sub-agents. A separate control keeps the link and drag targets distinct. */
export function SubThreadToggle({
  count,
  mixed,
  bots = 0,
  activity,
  name,
  expanded,
  onToggle,
}: {
  count: number;
  mixed?: boolean;
  bots?: number;
  activity?: boolean;
  name?: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useChat().i18n;
  const action = mixed ? (expanded ? "Hide threads" : "Show " + count + (count === 1 ? " thread" : " threads")) : expanded ? t("row.hideSubAgents") : t("row.showSubAgents", { count });
  const others = bots === 1 ? "1 other bot" : bots + " other bots";
  const threads = count ? " and " + count + (count === 1 ? " thread" : " threads") : "";
  const label = bots
    ? (expanded ? "Hide " : "Show ") + others + threads + (activity ? " · Bot activity" : "")
    : name ? action + " · " + name : action;
  return (
    <button
      type="button"
      aria-expanded={expanded}
      data-bot-activity={activity || undefined}
      aria-label={label}
      title={label}
      onPointerDown={event => event.stopPropagation()}
      onMouseDown={event => event.stopPropagation()}
      onTouchStart={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        onToggle();
      }}
      className={cn(
        "sp-disclosure flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md px-1 tabular-nums text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
        expanded && "bg-background/50 text-foreground",
      )}
    >
      <Icon name={expanded ? "ChevronDown" : "ChevronRight"} className="size-3" />
      {count + bots}
    </button>
  );
}

function ChildStatus({ node, followUp }: { node: ChildNode; followUp?: FollowUp }) {
  const { t } = useChat().i18n;
  if (followUp) return <span className="shrink-0 text-muted-foreground" title={t(followUp === "draft" ? "row.draft" : "focus.suggestion")}>
    <Icon name={followUp === "draft" ? "Edit" : "Sparkles"} className="size-3" />
    <span className="sr-only">{t(followUp === "draft" ? "row.draft" : "focus.suggestion")}</span>
  </span>;
  const lane = laneOf(node.thread);
  if (lane === null) return <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden="true" />;
  const [key, params] = statusMessage(node.thread, lane);
  const detail = t(key, params);
  return lane === "working" ? (
    <span data-lane={lane} title={detail} className="chat-spinner size-2 shrink-0 rounded-full" />
  ) : (
    <span data-lane={lane} title={detail} className="chat-lane-dot size-1.5 shrink-0 rounded-full" />
  );
}

function ChildRow({
  desktop,
  followUp,
  main, provider, parentId, disclosure,
  onArchive,
  node,
  active,
  now,
  onOpen,
}: {
  followUp?: FollowUp;
  main: boolean;
  desktop:boolean;
  parentId: string;
  disclosure: { count: number; expanded: boolean; onToggle: () => void } | null;
  onArchive?: (button: HTMLButtonElement) => void;
  provider: ProviderSummary | null | undefined;
  node: ChildNode;
  active: boolean;
  now: number;
  onOpen: (threadId: string, split: boolean) => void;
}) {
  const { i18n } = useChat();
  const { t } = i18n;
  const { thread } = node;
  const elapsed = desktop && activityDuration({thread,status:liveStatus(thread)},now);
  const [renaming, setRenaming] = useState(false);
  const [review, setReview] = useState(false);
  const handle = useRef<HTMLButtonElement>(null);
  const drag = usePromoteChild(thread, parentId, renaming);
  const swipe=useRowSwipe(thread.id,!!(renaming || review || drag.overlay || thread.isArchived || thread.isHidden));
  const { splitProps } = experimental_useSidebarThreadSplit(thread.id);
  const target = useMemo(() => toActionTarget(thread), [thread]);
  // Detaching clears the parent link: the thread leaves the tree, takes its
  // own children along, and stops reporting to its former parent. A thread
  // held only by a lifecycle owner (no parent) has nothing to detach.
  const inline: PluginThreadActionsInlineItem[] =
    !drag.allowed
      ? []
      : [
          {
            key: "detach",
            group: GROUPS.organize,
            action: {
              label: t("menu.detach"),
              icon: "Unlink",
              run: drag.promote,
            },
          },
        ];
  const attention = laneOf(thread) === "attention";
  const paddingLeft = `${(Math.min(node.depth, MAX_INDENT) - 1) * 12 + 6}px`;
  const indent = { paddingLeft, "--sp-branch-inset": paddingLeft };
  if (renaming) {
    return (
      <div style={indent} className="flex h-6 items-center rounded-md bg-sidebar-accent pr-1">
        <RenameInput thread={thread} onDone={() => setRenaming(false)} className="min-h-6" />
      </div>
    );
  }
  return (
    <div {...swipe.bind} className="group/row relative sp-child-row" data-archive-action={onArchive ? "" : undefined}>
      {drag.allowed && <button type="button" className="sp-child-grip" ref={handle}
        aria-label={t("row.moveChild") + " · " + thread.displayTitle}
        aria-description={t("row.gripChild")} title={t("row.gripChild")} aria-haspopup="dialog"
        onPointerDown={event => drag.start(event, true)}
        onClick={() => setReview(true)}>
        <Grip />
      </button>}
      {review && drag.allowed && <Dialog open onOpenChange={setReview}>
        <DialogContent className="sp-move-review"
          onCloseAutoFocus={e => e.preventDefault()}
          onAfterCloseAutoFocus={() => handle.current?.focus({ preventScroll: true })}>
          <DialogHeader>
            <DialogTitle>{t("row.moveChild")}</DialogTitle>
            <DialogDescription><bdi>{thread.displayTitle}</bdi>{t("row.moveDetails")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button type="button" onClick={() => setReview(false)}>{t("folders.cancel")}</button>
            <button type="button" onClick={() => { setReview(false); void drag.promote(); }}>{t("row.liftChild")}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
      <ThreadActionsContextMenu thread={target} inline={inline} requestRename={() => setRenaming(true)}>
        <a
          data-main-chat={main || undefined}
          href={thread.href}
          data-chat-anchor=""
          data-chat-id={thread.id}
          data-sp-peek={thread.id}
          data-chat-parent={parentId}
          data-chat-depth={node.depth}
          aria-current={active ? "page" : undefined}
          draggable={false}
          data-promotable={drag.allowed || undefined}
          data-lifted={drag.overlay ? true : undefined}
          title={drag.allowed ? t("row.holdChild") : undefined}
          onPointerDown={(event) => {
            drag.start(event);
            splitProps.onPointerDown?.(event);
          }}
          onClick={(event) => {
            if (event.button !== 0 || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onOpen(thread.id, event.metaKey || event.ctrlKey);
          }}
          onDoubleClick={(event) => {
            event.preventDefault();
            setRenaming(true);
          }}
          style={indent}
          className={cn(
            "sp-child flex select-none items-center gap-1.5 rounded-md pr-2 text-sidebar-foreground no-underline outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            active ? "bg-sidebar-accent text-foreground" : "group-hover/row:bg-sidebar-accent/60",
          )}
        >
          <ChildStatus node={node} followUp={followUp} />
          {provider !== undefined && (
            <span className="sp-provider" title={provider?.displayName ?? thread.providerId}>
              <ProviderIcon providerKind="agent" provider={provider ?? { id: thread.providerId }} className="size-3" />
              <span className="sr-only">{t("main.provider", { provider: provider?.displayName ?? thread.providerId })}</span>
            </span>
          )}
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              thread.isUnread || attention ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            <ThreadTitle threadId={thread.id} />
          </span>
          {earlier(thread) && <span className="sp-earlier" title={provider?.displayName ?? thread.providerId}>Earlier</span>}
          {main && <span className="sp-main-label">{t("main.label")}</span>}
          {thread.isUnread ? <span className="chat-unread size-1.5 shrink-0 rounded-full" aria-hidden="true" /> : null}
          {!earlier(thread) && <span className="sp-child-time shrink-0 tabular-nums text-muted-foreground">
            {elapsed || formatChatTime(Math.max(thread.updatedAt, thread.latestAttentionAt), now, i18n)}
          </span>}
        </a>
      </ThreadActionsContextMenu>
      {disclosure && <SubThreadToggle mixed={!!sessionOf(thread)} name={thread.displayTitle} {...disclosure} />}
      {onArchive && <button type="button" className="sp-archive-one" title="Review for archive"
        aria-label={"Archive child · " + thread.displayTitle} aria-haspopup="dialog"
        onClick={event => onArchive(event.currentTarget)}>
        <Icon name="Archive" className="size-3.5" />
      </button>}
      {swipe.open && <SwipeActions thread={thread} close={swipe.close} childReview={onArchive}/>}
      {drag.overlay}
      <RowQuickActions thread={thread} onRename={() => setRenaming(true)} />
    </div>
  );
}

/** The opened children, under their chat: a guide line on the left, one small row each. */
export function SubThreadRows({
  desktop = false,
  followUps,
  row,
  nested = false,
  protection,
  folded,
  toggleBranch,
  onArchive,
  providers,
  activeThreadId,
  now,
  compact,
  onOpen,
}: {
  row: Chat;
  desktop?: boolean;
  nested?: boolean;
  followUps?: ReadonlyMap<string, FollowUp>;
  folded: ReadonlySet<string>;
  toggleBranch: (id: string) => void;
  protection?: { picks: ReadonlyMap<string, string>; protectedIds: ReadonlySet<string> } | null;
  onArchive?: (parent: Parent, childId: string, button: HTMLButtonElement) => void;
  providers?: ReadonlyMap<string, ProviderSummary>;
  activeThreadId: string | null;
  now: number;
  compact: boolean;
  onOpen: (threadId: string, split: boolean) => void;
}) {
  const family = new Map([row.thread, ...row.children].map(t => [t.id, t]));
  const nodes = childTree(row);
  const counts = new Map<string, number>();
  const parents = new Map<string, string>();
  let highlighted = activeThreadId;
  // A closed branch still represents the active thread underneath it.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const { thread } = nodes[i]!;
    const owner = thread.parentThreadId ?? thread.lifecycleOwnerThreadId;
    const parent = owner && family.has(owner) ? owner : row.thread.id;
    parents.set(thread.id, parent);
    counts.set(parent, (counts.get(parent) ?? 0) + 1 + (counts.get(thread.id) ?? 0));
  }
  for (let id: string | undefined = activeThreadId ?? undefined; id && id !== row.thread.id;) {
    id = parents.get(id);
    if (id && folded.has(id)) highlighted = id;
  }
  const shown: ChildNode[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    shown.push(node);
    if (folded.has(node.thread.id)) i += counts.get(node.thread.id) ?? 0;
  }
  const archiveAction = (node: ChildNode) => {
    const child = node.thread;
    const parent = child.parentThreadId && family.get(child.parentThreadId);
    if (sessionOf(child) || !parent || !onArchive || protection === null || parent.isArchived || parent.isHidden ||
        child.id === row.mainChat?.id || protection?.picks.get(parent.id) === child.id ||
        protection?.protectedIds.has(child.id) || counts.has(child.id) || sidebarReason(parent, child)) return;
    return (button: HTMLButtonElement) => onArchive(parent, child.id, button);
  };
  return (
    <li className="list-none">
      <div
        // The guide line starts under the chat's avatar.
        className={cn("mb-1 border-l border-sidebar-border", compact ? "ml-[18px]" : "ml-[26px]")}
      >
        {shown.map((node) => (
          <ChildRow
            desktop={desktop}
            followUp={followUps?.get(node.thread.id)}
            key={node.thread.id}
            node={nested ? { ...node, depth: node.depth + 1 } : node}
            onArchive={archiveAction(node)}
            main={node.thread.id === row.mainChat?.id}
            provider={providers || sessionOf(node.thread) ? providers?.get(node.thread.providerId) ?? null : undefined}
            parentId={parents.get(node.thread.id)!}
            disclosure={counts.has(node.thread.id) ? {
              count: counts.get(node.thread.id)!,
              expanded: !folded.has(node.thread.id),
              onToggle: () => toggleBranch(node.thread.id),
            } : null}
            active={node.thread.id === highlighted}
            now={now}
            onOpen={onOpen}
          />
        ))}
      </div>
    </li>
  );
}
