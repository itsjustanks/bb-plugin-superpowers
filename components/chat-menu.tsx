// A chat row's context menu: bb's own thread menu, so it holds what bb's row
// menu does (split, copy link, read, pin, rename, archive, delete) and what
// other plugins add (per-thread notifications, moving to a section, …), plus
// this list's items for the row: folded sub-agents, the project's colour, the
// chat's icon, a new chat in the project, and reading a whole folded row. bb confirms
// deletion, and archiving a thread that has children, itself.
import { useState, type ReactNode } from "react";
import { SidebarArchiveReview } from "./child-archive";
import { toast } from "sonner";
import { sparkleIcon } from "./ui/icon";
import {
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_THREAD_ACTION_GROUPS as GROUPS,
  useBbNavigate,
  useRpc,
  useSdk,
  type PluginThreadActionsInlineItem,
} from "@get-bb/plugin-sdk/app";

import { PALETTE, type ColorId } from "@/lib/colors";
import { MAX_SHORTCUTS, shortcutIds } from "@/lib/assistant";
import type { rpcContract } from "@/lib/rpc";
import type { MessageKey } from "@/lib/i18n";
import type { Chat } from "@/lib/model";
import { earlier, nativeThread, sessionIds } from "@/lib/provider-sessions";
import { laneOf } from "@/lib/status";
import { mainCandidates } from "@/lib/main-chat";
import { useSidebarLeads } from "@/hooks/use-project-leads";
import { useChangeMainChat } from "./main-chats";
import { useChat, useT } from "./chat-context";
import { useChatIcons } from "./chat-icons";
import { useProjectColors } from "./project-colors";
import { useRowActions } from "./row-actions";
import { laneIcon, swatchIcon, toActionTarget } from "./thread-actions";

const MAX_SUB_AGENTS = 8;
const AUTO_COLOR = "auto";

export function ChatMenu({
  row,
  children,
  disabled,
  onOpen,
  onRename,
  onRules,
  onResetPin,
  onProject,
}: {
  row: Chat;
  children: ReactNode;
  /** While the row edits its title. */
  disabled?: boolean;
  onOpen: (threadId: string, split: boolean) => void;
  onRename?: () => void;
  onProject?: () => void;
  onRules?: () => void;
  onResetPin?: () => void;
}) {
  const t = useT();
  const { settings } = useChat();
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const { colorOf, pickOf, setColor, threadColorOf, threadPickOf, setThreadColor, isRootThread } = useProjectColors();
  const { openPicker } = useRowActions();
  const chatIcons = useChatIcons();
  const { thread, project } = row;
  const changeMain = useChangeMainChat();
  const directory=useSidebarLeads();
  const lead=directory?.leads?.get(thread.projectId);
  const candidates = changeMain ? mainCandidates(row) : [];

  const inline: PluginThreadActionsInlineItem[] = [];
  if (onProject) inline.push({
    key: "project-overview", group: GROUPS.open,
    action: { label: t("project.overview"), icon: "Folder", run: onProject },
  });
  if (onResetPin) inline.push({
    key: "reset-pin", group: GROUPS.organize,
    action: { label: t("order.restore"), icon: "RotateCcw", run: onResetPin },
  });
  const [reviewing, setReviewing] = useState(false);
  if (!earlier(thread) && !thread.isArchived && !thread.isHidden && !thread.parentThreadId && !thread.lifecycleOwnerThreadId) {
    const ids = shortcutIds(settings.assistantThreadId);
    const sessions = sessionIds(thread);
    const chosen = ids.find(id => sessions.includes(id));
    if (onRules) inline.push({
      key: "assistant-rules", group: GROUPS.organize,
      action: { label: "Bot settings", icon: sparkleIcon, run: onRules },
    });
    inline.push({
      key: "assistant-shortcut",
      group: GROUPS.organize,
      action: {
        label: chosen ? "Remove bot shortcut" : ids.length ? "Add to bots" : "Pin as bot",
        icon: "Bot",
        run: async () => {
          try {
            if (!chosen && ids.length >= MAX_SHORTCUTS) return void toast.error("Remove a bot shortcut first.");
            await rpc.call("assistant_shortcut", { threadId: chosen || thread.id, add: !chosen, expected: ids });
            toast.success(chosen ? "Bot shortcut removed" : ids.length ? "Added to Bots and inbox" : "Pinned above chats");
          } catch { toast.error("Couldn’t update bot shortcuts. Reopen the menu and try again."); }
        },
      },
    });
  }
  if (row.children.some(t => nativeThread(t).parentThreadId === thread.id && !t.isHidden && !t.isArchived) && !thread.isArchived) {
    inline.push({
      key: "archive-child-threads",
      group: GROUPS.organize,
      action: { label: "Archive child threads", icon: "Archive", run: () => setReviewing(true) },
    });
  }
  if (directory && lead?.candidates.some(t=>t.id===thread.id) && !earlier(thread) &&
      (thread.id !== lead.thread.id || (lead.saved && !lead.unavailable))) {
    const reset=!!lead.saved && lead.thread.id===thread.id && !lead.unavailable;
    inline.push({
      key:"project-lead", group:GROUPS.organize,
      action:{label:t(reset?"project.resetLead":"project.makeLead"),icon:"Folder",
        run:()=>directory.choose(thread.projectId,reset?null:thread.id)},
    });
  }
  const main = row.mainChat;
  if (main) {
    inline.push({
      key: "open-main-chat",
      group: GROUPS.open,
      action: {
        label: t("main.open"),
        icon: "MessageSquare",
        run: () => onOpen(main.id, false),
      },
    });
  }
  if (changeMain && candidates.length) {
    inline.push({
      key: "choose-main-chat",
      group: GROUPS.organize,
      action: {
        label: t("main.choose"),
        icon: "Bookmark",
        choices: {
          items: [
            { id: "__none__", label: t("main.clear"), selected: !main },
            ...candidates.map(child => ({
              id: child.id, label: child.displayTitle, selected: child.id === main?.id,
            })),
          ],
        },
        run: ({ value }) => {
          if (!value || value === main?.id) return;
          if (value === "__none__") return changeMain(row, null);
          if (candidates.some(child => child.id === value)) return changeMain(row, value);
        },
      },
    });
  }
  const subAgents = row.children.slice(0, MAX_SUB_AGENTS);
  if (subAgents.length > 0) {
    inline.push({
      key: "sub-agents",
      group: GROUPS.open,
      action: {
        label: t("menu.subAgents"),
        icon: "Bot",
        choices: {
          items: subAgents.map((child) => ({ id: child.id, label: child.displayTitle, icon: laneIcon(laneOf(child)) })),
        },
        run: ({ value }) => {
          if (value !== undefined) onOpen(value, false);
        },
      },
    });
  }
  // bb's Mark read covers the row's own thread; a folded row is also unread
  // when one of its sub-agents is.
  const foldedUnread = row.unreadIds.filter((id) => id !== thread.id);
  if (foldedUnread.length > 0) {
    inline.push({
      key: "read-folded",
      group: GROUPS.organize,
      action: {
        label: t("menu.markFoldedRead"),
        icon: "Check",
        run: async () => {
          const results = await Promise.allSettled(row.unreadIds.map((threadId) => sdk.threads.markRead({ threadId })));
          if (results.some((result) => result.status === "rejected")) toast.error(t("toast.readFailed"));
        },
      },
    });
  }
  if (project !== null && !thread.isArchived) {
    inline.push({
      key: "new-chat",
      group: GROUPS.organize,
      action: {
        label: t("menu.newChat"),
        icon: "MessageSquarePlus",
        run: () => navigate.toCompose({ projectId: thread.projectId, focusPrompt: true }),
      },
    });
  }
  const colorChoices = (pick: ColorId | null, autoLabel: string) => ({
    items: [
      { id: AUTO_COLOR, label: autoLabel, icon: "Palette", selected: pick === null },
      ...PALETTE.map((color) => ({
        id: color.id,
        label: t(`color.${color.id}` as MessageKey),
        icon: swatchIcon(color.id),
        selected: pick === color.id,
      })),
    ],
  });
  if (isRootThread(thread)) {
    const pick = threadPickOf(thread.id);
    inline.push({
      key: "thread-color",
      group: GROUPS.settings,
      action: {
        label: t("color.threadMenu"),
        detail: pick === null ? t("color.threadAuto") : t(`color.${pick}` as MessageKey),
        icon: swatchIcon(threadColorOf(thread, project?.id ?? null).id),
        choices: colorChoices(pick, t("color.threadAuto")),
        run: ({ value }) => {
          if (value === undefined) return;
          const color = PALETTE.find((candidate) => candidate.id === value);
          setThreadColor(thread.id, color?.id ?? null);
        },
      },
    });
  }
  if (project !== null) {
    const pick = pickOf(project.id);
    const current = colorOf(project.id, project.id);
    inline.push({
      key: "project-color",
      group: GROUPS.settings,
      action: {
        label: t("color.menu"),
        detail: pick === null ? t("color.auto") : t(`color.${pick}` as MessageKey),
        icon: swatchIcon(current.id),
        choices: colorChoices(pick, t("color.auto")),
        run: ({ value }) => {
          if (value === undefined) return;
          const color = PALETTE.find((candidate) => candidate.id === value);
          setColor(project.id, color?.id ?? null);
        },
      },
    });
  }

  if (settings.avatar === "icon") {
    inline.push({
      key: "chat-icon",
      group: GROUPS.settings,
      action: {
        label: t("menu.chatIcon"),
        detail: chatIcons.pickOf(thread.id) === null ? t("chatIcon.autoShort") : undefined,
        icon: chatIcons.iconOf(thread.id, thread.displayTitle),
        run: () => chatIcons.openPicker({ id: thread.id, title: thread.displayTitle }),
      },
    });
  }

  inline.push({
    key: "row-actions",
    group: GROUPS.settings,
    action: { label: t("menu.rowActions"), icon: "SlidersHorizontal", run: openPicker },
  });

  return (
    <>
    <ThreadActionsContextMenu
      thread={toActionTarget(thread)}
      inline={inline}
      requestRename={onRename}
      disabled={disabled}
    >
      {children}
    </ThreadActionsContextMenu>
    {reviewing && <SidebarArchiveReview threadId={thread.id} projectId={thread.projectId} close={() => setReviewing(false)} />}
    </>
  );
}
