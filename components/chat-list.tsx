import { beforeOpen } from "@/lib/visits";
import { useTouchLayout } from "@/hooks/use-touch-layout";
import { useNow } from "@/hooks/use-now";
// The sidebar thread list, as a messenger: search, folders, and chats.
//
// bb keeps the New-thread button, the navigation rail, and the footer; this
// component owns the scrolling list only. Opening a chat routes through bb's
// own `toThread`, so splits, pane focus, and the mobile drawer behave as in
// bb's list.
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import {
  experimental_useProviders,
  experimental_useSidebarThreads,
  useSidebarThreadDraftIds,
  useBbNavigate,
  type PluginThreadListProps,
} from "@get-bb/plugin-sdk/app";

import { DndContext } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";

import { useSuggestedReplies } from "@/hooks/use-suggested-replies";
import { useMessageSearch } from "@/hooks/use-message-search";
import { MutedRefreshProvider, useMutedThreads } from "@/hooks/use-muted";
import { usePaging } from "@/hooks/use-paging";
import { usePinnedOrder } from "@/hooks/use-pinned-order";
import { useProjectChannels } from "@/hooks/use-project-channels";
import { useChatTree } from "@/hooks/use-chat-tree";
import { useScrollArea } from "@/hooks/use-scroll-area";
import { useThreadDrag } from "@/hooks/use-thread-drag";
import {
  buildChats,
  buildFolders,
  groupByProject,
  projectChannels,
  projectPages,
  isQuiet,
  projectsByUse,
  type Chat,
  type FolderId,
} from "@/lib/model";
import { parseStringArray, readStored, writeStored } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { searchChats } from "@/lib/search";
import { ArchivedHits } from "./archived-hits";
import { BackToTop } from "./back-to-top";
import { ChatProvider, useChat } from "./chat-context";
import { AssistantSettings, useAssistants } from "./assistant-settings";
import { useInboxCounts } from "./assistant-inbox";
import { useAssistantRoster } from "@/hooks/use-assistant-rules";
import { defaultProfile } from "@/lib/assistant";
import { laneOf } from "@/lib/status";
import { providerLabel, sessionIds } from "@/lib/provider-sessions";
import { useProviderSessions } from "@/hooks/use-provider-sessions";
import { useDeviceToggle } from "./device-settings";
import { SidebarViewPicker } from "./sidebar-view";
import { requestProjectOpen, cancelProjectOpen } from "@/hooks/use-project-open";
import { useSidebarView } from "@/hooks/use-sidebar-view";
import { focusTabs } from "@/lib/device-toggle";
import { chatActivity, type FocusView } from "@/lib/chat-activity";
import { FocusList, FocusTabs, WaitingChild } from "./focus-views";
import { BotHome } from "./bot-home";
import { BotWorkDialog, BotWorkStrip, type WorkSection } from "./bot-work";
import { indexBotWork } from "@/lib/bot-work";
import { PinOrder } from "./sidebar-order";
import { ChatIconsProvider } from "./chat-icons";
import { ChatRow, SortableChatRow, type ProviderSummary } from "./chat-row";
import { FolderEditor } from "./folder-editor";
import { FolderRail } from "./folder-rail";
import { FolderTabs } from "./folder-tabs";
import { useFolderLabel } from "./folder-menu";
import { FoldersProvider, useFolders } from "./folders-context";
import { useProjectLeads, ProjectLeadsProvider } from "@/hooks/use-project-leads";
import { ProjectChannel, UnstartedProjects } from "./project-channel";
import { GroupHeader } from "./group-header";
import { NewChatButton } from "./new-chat-button";
import { FolderImagesProvider } from "./folder-images";
import { ProjectColorsProvider } from "./project-colors";
import { RowActionsProvider } from "./row-actions";
import { SearchBar } from "./search-bar";
import { MainChatProvider, useMainChats } from "./main-chats";
import { Icon } from "./ui/icon";
import { SubThreadRows } from "./sub-threads";
import { SidebarArchiveReview } from "./child-archive";
import type { Parent } from "@/lib/child-archive";
import { toast } from "sonner";
import { MAX_RULE_ITEMS } from "@/lib/folders";
import { FolderDropTarget } from "./folder-drop";
import { FolderHome, FolderShelf } from "./folder-home";
import { publishFolderBridge, withChat } from "./thread-actions";

const PAGE_SIZE = 60;

function focusAfterReview({ button, fallback }: { button: HTMLElement; fallback: HTMLElement | null }) {
  const node = button.isConnected ? button : fallback;
  if (node?.isConnected && !node.closest('[aria-hidden="true"], [inert]')) node.focus({ preventScroll: true });
}
const DAY = 86_400_000;
const FOLDER_KEY = "superpowers/folder";
const COLLAPSED_KEY = "superpowers/collapsed-groups";
const ACTIVE_ONLY = { experimental_lifecycles: ["active"] } as const;
const WITH_ARCHIVE = {
  experimental_lifecycles: ["active", "archived"],
} as const;

/** The height of an element, kept current. */
function useHeight(ref: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = () => setHeight(element.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return height;
}

export function ChatList(props: PluginThreadListProps) {
  return (
    <ChatProvider>
      <FoldersProvider>
        <RowActionsProvider>
          <ChatIconsProvider>
            <ChatListView {...props} />
          </ChatIconsProvider>
        </RowActionsProvider>
      </FoldersProvider>
    </ChatProvider>
  );
}

function ChatListView({ activeThreadId, activeProjectId, isCompactViewport, onNavigate, experimental_scrollElement: scroller }: PluginThreadListProps) {
  const touch = useTouchLayout() || isCompactViewport;
  const { settings, i18n } = useChat();
  const { t } = i18n;
  const { layout, setLayout, updateEntry, openEditor } = useFolders();
  const folderLabel = useFolderLabel();
  const [folder, setFolderState] = useState<FolderId>(() =>
    readStored<FolderId>(FOLDER_KEY, (raw) => raw as FolderId, "all"),
  );
  // bb sends the archive in pages and only on request: load it while open.
  const archiveMode = folder === "archive" && layout.entries.some((entry) => entry.kind === "archive" && !entry.hidden);
  const {
    status,
    threads,
    projects,
    sections,
    experimental_hosts: hosts,
    experimental_archived: archivePages,
  } = experimental_useSidebarThreads(archiveMode ? WITH_ARCHIVE : ACTIVE_ONLY);
  const navigate = useBbNavigate();
  const { providers } = experimental_useProviders();
  const now = useNow(30_000);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [archive, setArchive] = useState<{ parent: Parent; childId: string; button: HTMLButtonElement; fallback: HTMLElement | null } | null>(null);
  const searchToggle = useRef<HTMLButtonElement>(null);
  const [showQuiet, setShowQuiet] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(readStored(COLLAPSED_KEY, parseStringArray, [])),
  );
  // On phones bb's rail already takes the left edge; tabs unless told otherwise.
  const rail = settings.folderLayout === "rail" && !(touch && settings.phoneFolderLayout === "tabs");
  const focused = useDeviceToggle(focusTabs) && !rail;
  const [view, setView] = useState<FocusView>("all");
  const [followUpsOpen, setFollowUpsOpen] = useState(false);
  const [options, setOptions] = useState(false);
  const compactSearch = (settings.compactSearch || focused) && !rail;
  const showSearch = !compactSearch || searchOpen || query !== "";
  const closeSearch = () => {
    setQuery("");
    setSearchOpen(false);
    searchToggle.current?.focus({ preventScroll: true });
  };
  const listRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  // Keyboard reveal and sticky group headings must clear the same rows as
  // the host scroller. On phones only the tabs stay in view.
  const topHeight = useHeight(touch ? topRef : dockRef);
  const { treeRef, expanded, folded, toggleChat, toggleBranch, onTreeKeyDown } = useChatTree(scroller, topHeight);
  const scrollArea = useScrollArea(scroller, rail || !touch, touch, topHeight);
  const focusTop = () => {
    // Do not open the software keyboard or shift the host drawer.
    const target = searchToggle.current ??
      topRef.current?.querySelector<HTMLElement>('button[aria-pressed="true"]') ??
      listRef.current?.querySelector<HTMLElement>("[data-chat-anchor]") ?? listRef.current;
    target?.focus({ preventScroll: true });
  };

  const setFolder = (next: FolderId) => {
    setView("all");
    setFolderState(next);
    writeStored(FOLDER_KEY, next);
  };
  const toggleGroup = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeStored(COLLAPSED_KEY, JSON.stringify([...next]));
      return next;
    });
  const open = (threadId: string, split: boolean, projectId?: string) => {
    if (projectId) requestProjectOpen(threadId, projectId);
    else cancelProjectOpen();
    beforeOpen(threads.find(t => t.id === threadId));
    navigate.toThread(threadId, { split });
    onNavigate();
  };

  const sessionGrouping = settings.groupProviderSwitches && settings.foldChildren;
  const { projected } = useProviderSessions(threads, sessionGrouping);
  const { ids: shortcuts, profiles, controller } = useAssistants(settings.assistantThreadId);
  const inboxCounts = useInboxCounts(shortcuts);
  const roster = useAssistantRoster();
  const [editor, setEditor] = useState<{ id: string; shortcut: string; trigger: HTMLElement; inbox?: boolean } | null>(null);
  const [tray, setTray] = useState<HTMLButtonElement | null>(null);
  const [workView, setWorkView] = useState<{
    id: string; shortcut: string; trigger: HTMLButtonElement; section: WorkSection;
  } | null>(null);
  const [showOtherBots, setShowOtherBots] = useState(false);
  const restoreAssistantFocus = () => {
    if (editor?.trigger.isConnected) editor.trigger.focus({ preventScroll: true });
  };
  const closeAssistant = () => {
    setEditor(null);
    window.requestAnimationFrame?.(() => {
      if (document.activeElement === document.body) restoreAssistantFocus();
    });
  };
  const baseChats = useMemo(
    () => buildChats(projected, projects, { foldChildren: settings.foldChildren }),
    [projected, projects, settings.foldChildren],
  );
  const { rows: chats, change, protection } = useMainChats(baseChats, settings.foldChildren && settings.mainChats);
  const archivedChats = useMemo(
    () =>
      archiveMode
        ? buildChats(threads, projects, {
            lifecycle: "archived",
            foldChildren: settings.foldChildren,
          })
        : [],
    [archiveMode, threads, projects, settings.foldChildren],
  );
  // "Add to folder" in bb's thread menus reads the folders through this
  // bridge, so it works in the thread header's menu too while the list is up.
  useEffect(() => {
    const rows = new Map<string, Chat>();
    for (const chat of chats) {
      rows.set(chat.thread.id, chat);
      for (const child of chat.children) rows.set(child.id, chat);
    }
    publishFolderBridge({
      t,
      layout,
      rowOf: (threadId) => rows.get(threadId),
      label: folderLabel,
      updateEntry,
      setLayout,
      openEditor,
    });
  }, [chats, layout, t, folderLabel, updateEntry, setLayout, openEditor]);
  useEffect(() => () => publishFolderBridge(null), []);

  // Automatic colours go to projects that have chats, so a few busy projects
  // are not pushed into the in-between hues by empty ones.
  const projectsInUse = useMemo(() => projectsByUse(chats, projects), [chats, projects]);
  const { muted, refresh: refreshMuted } = useMutedThreads(threads);
  const drafts = useSidebarThreadDraftIds(threads);
  const suggestions = useSuggestedReplies(chats, activeThreadId, muted, drafts,
    focused && (!archiveMode || view === "needs") && status === "ready", view === "needs" && !showSearch);
  const activity = useMemo(() => chatActivity(chats, muted, drafts, suggestions), [chats, muted, drafts, suggestions]);
  const folders = useMemo(
    () => buildFolders(chats, projects, sections, layout, now, (row) => muted.has(row.thread.id)),
    [chats, projects, sections, layout, now, muted],
  );
  // A remembered folder that no longer exists falls back to All.
  const currentFolder = folders.find((item) => item.id === folder) ?? folders[0] ?? null;
  const activeFolder: FolderId = currentFolder?.id ?? "all";

  const subView = focused && !showSearch && view !== "all" ? view : null;
  const custom = useMemo(() => folders.filter(item => item.kind === "custom"), [folders]);
  const optionsVisible = options || (view === "all" && activeFolder !== "all" && currentFolder?.kind !== "custom");
  const showShelf = focused && !optionsVisible && !showSearch && custom.length > 0;
  const showHome = currentFolder?.kind === "custom" && !subView && query.trim() === "" && !searchOpen;
  const selectView = (next: FocusView) => {
    setOptions(false);
    setSearchOpen(false);
    setQuery("");
    setView(next);
    if (next === "all") setFolder("all");
  };

  const needle = query.trim().toLocaleLowerCase();
  const messageSearch = useMessageSearch(query);
  // Match the saved session first. A provider continuation shares one shortcut
  // with its earlier sessions, but each chat keeps its own settings.
  const assistants = useMemo(() => {
    const eligible = new Map<string, Chat>();
    if (status === "ready" && shortcuts.length) for (const chat of chats) {
      const t = chat.thread;
      if (!t.isHidden && !t.isArchived && !t.parentThreadId && !t.lifecycleOwnerThreadId)
        for (const id of sessionIds(t)) eligible.set(id, chat);
    }
    const rows = new Map<string, { chat: Chat; shortcut: string; profile: typeof defaultProfile }>();
    for (const shortcut of shortcuts) {
      const chat = eligible.get(shortcut);
      if (chat && !rows.has(chat.thread.id)) rows.set(chat.thread.id,
        { chat, shortcut, profile: profiles.get(shortcut)?.profile ?? defaultProfile });
    }
    return rows;
  }, [chats, shortcuts, profiles, status]);
  const visibleAssistants = useMemo(() => new Map([...assistants].filter(([, a]) =>
    (a.profile.everywhere || currentFolder?.kind === "all") && !archiveMode && needle === "" && !searchOpen)),
    [assistants, currentFolder?.kind, archiveMode, needle, searchOpen]);
  // A bot already in the shortcut strip must not consume an A–Z slot.
  const pinRows = useMemo(() => settings.alphabeticalPins && visibleAssistants.size
    ? chats.filter(chat => !visibleAssistants.has(chat.thread.id)) : chats,
    [settings.alphabeticalPins, chats, visibleAssistants]);
  const { ordered, movePin, resetFor } = usePinnedOrder(pinRows, settings.alphabeticalPins, i18n.locale, t("toast.reorderFailed"));
  const search = useMemo(() => needle
    ? searchChats(ordered, projects, needle, messageSearch.matches, currentFolder,
        new Map([...assistants].map(([id, a]) => [id, a.profile.name])))
    : null, [ordered, projects, needle, messageSearch.matches, currentFolder, assistants]);
  // Extra shortcuts are visual siblings of the main bot's subthreads. Never
  // reparent them in BB or let one bot inherit another's settings or inbox.
  const [leadBot, ...otherBots] = visibleAssistants.values();
  const workFor = useMemo(() => shortcuts.length ? indexBotWork(threads) : null, [threads, shortcuts.length]);
  const workBot = workView && visibleAssistants.get(workView.id);
  const work = workView && workBot?.shortcut === workView.shortcut && workFor?.(workView.id);
  useEffect(() => { if (workView && !work) setWorkView(null); }, [workView, work]);
  const leadId = leadBot?.chat.thread.id;
  const pending = [...visibleAssistants.values()].reduce((n, bot) =>
    n + (bot.shortcut === bot.chat.thread.id ? inboxCounts.get(bot.shortcut) ?? 0 : 0), 0);
  useEffect(() => { if (!leadBot || !focused) setTray(null); }, [leadId, focused]);
  const activeBot = otherBots.some(({ chat }) => chat.thread.id === activeThreadId ||
    chat.children.some(child => child.id === activeThreadId));
  const [botFoldedHere, setBotFoldedHere] = useState(false);
  useLayoutEffect(() => setBotFoldedHere(false), [activeThreadId, leadId]);
  const revealBots = activeBot && !botFoldedHere;
  const botActivity = otherBots.some(({ chat }) => chat.unread || chat.lane === "attention" ||
    chat.lane === "working" || inboxCounts.get(chat.thread.id));
  const editing = editor && (editor.shortcut
    ? assistants.get(editor.id)?.shortcut === editor.shortcut ? assistants.get(editor.id)?.chat : null
    : chats.find(row => row.thread.id === editor.id && !row.thread.isHidden && !row.thread.isArchived && !row.thread.parentThreadId));
  useEffect(() => {
    if (editor && !editing) setEditor(null);
  }, [editor, editing]);
  const editorId = editor?.id;
  const choices = useMemo(() => {
    if (!editorId) return [];
    const names = new Map(projects.map(p => [p.id, p.name]));
    return threads.filter(t => t.id !== editorId && !t.isHidden && !t.isArchived && !t.lifecycleOwnerThreadId)
      .map(t => ({ id:t.id, title:t.displayTitle, project:names.get(t.projectId) ?? "", pinned:t.isPinned, role:roster.get(t.id),
        provider:providerLabel(t.providerId), lane:laneOf(t) }))
      .sort((a,b) => Number(!!b.role) - Number(!!a.role) || Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title));
  }, [editorId, threads, projects, roster]);
  const matched = search?.rows ?? (archiveMode ? archivedChats : ordered).filter(chat =>
    !visibleAssistants.has(chat.thread.id) && (archiveMode || !currentFolder || currentFolder.matches(chat)),
  );
  // Quiet old chats hide behind one button; search and Attention see all.
  const cutoff = settings.hideQuietAfterDays > 0 ? now - settings.hideQuietAfterDays * DAY : null;
  const hidesQuiet =
    cutoff !== null && !showQuiet && needle === "" && !archiveMode && currentFolder?.kind !== "attention";
  const shown = hidesQuiet ? matched.filter((chat) => !isQuiet(chat, cutoff)) : matched;
  const hiddenQuiet = matched.length - shown.length;

  // Archive hits go under the results; in the archive folder, only those its loaded pages do not show.
  const shownIds = new Set(shown.map((chat) => chat.thread.id));
  const archivedHits = needle === "" ? [] : messageSearch.archived.filter((hit) => !shownIds.has(hit.id));

  const { grouping } = useSidebarView(settings.projects);
  const channels = grouping === "channels";
  const grouped = (channels || grouping === "headers") && !subView && !archiveMode && needle === "";
  const projectDirectory=useProjectLeads(threads,settings.assistantThreadId,channels);
  const groups = !grouped ? [] : channels
    ? projectChannels(shown, projects, settings.pinsOutsideProjects, i18n.locale,
        [...visibleAssistants.values()].map(item => item.chat).filter(chat => !currentFolder || currentFolder.matches(chat)),
        projectDirectory.error ? undefined : projectDirectory.leads ?? undefined)
    : groupByProject(shown, projects);
  const startLead=(projectId:string)=>{
    navigate.toCompose({projectId,focusPrompt:true});
    onNavigate();
  };
  const overview=(projectId:string)=>{
    navigate.toPluginPanel("project",{subPath:projectId});
    onNavigate();
  };
  const unused=useMemo(()=>{
    const used=new Set(threads.filter(t=>!t.isHidden && !t.isArchived && t.archivedAt==null).map(t=>t.projectId));
    return projects.filter(p=>!used.has(p.id)).sort((a,b)=>a.name.localeCompare(b.name,i18n.locale,{numeric:true}));
  },[threads,projects,i18n.locale]);
  const channel = useProjectChannels(groups, activeThreadId, activeProjectId);
  const pages = grouped ? projectPages(groups, channels ? channel.closed : collapsed) : null;
  const pageKey = subView ? "focus/" + subView : (grouped ? grouping + "/" : "") + activeFolder;
  const listSize = subView === "needs" && !followUpsOpen ? activity.required
    : subView ? activity[subView].length : pages?.size ?? shown.length;
  const paging = usePaging(listSize,
    PAGE_SIZE, `${pageKey}\n${needle}`, scroller,
    touch && !needle && !archiveMode ? pageKey : null, status === "ready");
  const page = pages?.page(paging.limit);
  const visible = subView ? [] : page?.rows ?? shown.slice(0, paging.limit);

  const providerById = useMemo(
    () => new Map<string, ProviderSummary>(providers.map((provider) => [provider.id, provider])),
    [providers],
  );
  const showProject = needle !== "" || !activeFolder.startsWith("project:") && !grouped;
  const showHost = (hosts?.length ?? 0) > 1;
  // Nesting changes the native tree. A presentation preference only changes
  // the way it is drawn. Reveal the destination after an explicit move even
  // when the user normally keeps child disclosures out of the list.
  const [recentParent, setRecentParent] = useState<string>();
  const drag = useThreadDrag({
    rows:visible, bots:assistants, list:listRef, order:movePin,
    localPins: grouped && channels && !settings.pinsOutsideProjects,
    enabled:status === "ready" && !archiveMode && !subView && !needle,
    tree:!search,
    folders:custom.map(item => item.id),
    file: (row, id) => {
      const target = custom.find(f => f.id === id);
      const entry = target && layout.entries.find(e => e.id === target.entryId);
      if (!target || !entry?.rule || entry.hidden) return;
      const rule = withChat(entry.rule, row, true);
      const name = folderLabel(target);
      if (rule.chats.length > MAX_RULE_ITEMS) return void toast.error(t("home.full"));
      if (entry.rule.chats.includes(row.thread.id) && target.matches(row)) return void toast(t("home.already", {name}));
      updateEntry(entry.id, {rule}, () => toast.success(t("home.added", {name})));
    },
    reveal:(id)=>{
      if (!settings.foldChildren) return;
      setRecentParent(id);
      if (!expanded.has(id)) toggleChat(id);
    },
  });
  const renderBranch = (chat: Chat, nested = false) => (
    <SubThreadRows
      followUps={focused ? activity.followUps : undefined}
      nested={nested}
      row={chat}
      protection={protection}
      folded={folded}
      toggleBranch={toggleBranch}
      onArchive={(parent, childId, button) => {
        const fallback = button.closest("li")?.previousElementSibling?.querySelector<HTMLElement>("[data-chat-anchor]")
          ?? button.closest("[data-sp-channel]")?.querySelector<HTMLElement>("[data-channel-name]") ?? null;
        setArchive({ parent, childId, button, fallback });
      }}
      providers={settings.childProviders ? providerById : undefined}
      activeThreadId={activeThreadId}
      now={now}
      compact={settings.density === "compact"}
      onOpen={open}
    />
  );
  const renderRow = (chat: Chat) => {
    const { id } = chat.thread;
    const shortcut = assistants.get(id);
    const isAssistant = visibleAssistants.has(id);
    const isLead = !focused && isAssistant && id === leadId && otherBots.length > 0;
    const nested = isAssistant && id !== leadId;
    const profile = shortcut?.profile ?? defaultProfile;
    const role = roster.get(id);
    const edit = (trigger: HTMLElement) => setEditor({ id, trigger,
      shortcut: shortcut?.shortcut ?? "" });
    const hasChildren = !search && settings.foldChildren &&
      (settings.expandChildren || id === recentParent) && chat.children.length > 0;
    const childActive = !search && activeThreadId !== null && chat.children.some((child) => child.id === activeThreadId);
    // An open chat shows where you are among its children, so it lets go of the highlight.
    const isOpen = (hasChildren || isLead) && (expanded.has(id) || (isLead && revealBots));
    const toggle = () => {
      // An automatic reveal lasts only while that chat is selected. An
      // explicit collapse must still work without flipping the saved state.
      if (isLead && activeBot) setBotFoldedHere(isOpen);
      if (expanded.has(id) === isOpen) toggleChat(id);
    };
    const waiting = focused && !archiveMode && !search && !isOpen && !subView
      ? activity.previews.get(id) : undefined;
    const preview = isAssistant && !nested && !subView && profile.detail !== "minimal" &&
      workFor?.(id, muted);
    const props = {
      row: chat,
      focused,
      waiting: !!waiting?.length,
      followUp: focused ? activity.followUps.get(id) : undefined,
      active: activeThreadId !== null && (id === activeThreadId || (childActive && !isOpen)),
      subThreads: hasChildren || isLead ? {
        expanded: isOpen, onToggle: toggle, count: hasChildren ? chat.children.length : 0,
        bots: isLead ? otherBots.length : 0, activity: isLead && botActivity && !isOpen,
      } : null,
      now,
      provider: providerById.get(chat.thread.providerId) ?? null,
      showProject: showProject || (grouped && chat.thread.isPinned && (!channels || settings.pinsOutsideProjects)),
      showHost,
      snippet: search?.byId.get(id)?.showMessage ? messageSearch.matches.get(id) : undefined,
      parentTitle: search?.byId.get(id)?.parent,
      aliasMatch: search?.byId.get(id)?.assistantMatch ? profile : undefined,
      assistant: isAssistant ? { profile, edit, touch: touch || focused, route: activeThreadId,
        parent: nested ? leadId : undefined, count: inboxCounts.get(id),
        tray: focused && !nested ? { count: pending, open: setTray } : undefined } : undefined,
      role,
      onRules: !chat.thread.sourceThreadId && !chat.thread.originKind &&
        (chat.thread.isPinned || role || shortcut) ? edit : undefined,
      onOpen: shortcut && profile.split && !isCompactViewport
        ? (target: string, split: boolean) => open(target, target === id || split) : open,
    };
    const chatRow =
      drag.choices.has(id) ? (
        <SortableChatRow {...props} nestTarget={drag.target === id ? drag.source?.displayTitle : undefined}
          nestSource={drag.source?.id === id} onResetPin={chat.thread.isPinned ? resetFor(chat) : undefined} />
      ) : (
        <ChatRow {...props} sortable={null} />
      );
    return (
      <Fragment key={id}>
        {chatRow}
        {preview && shortcut ?
          <BotWorkStrip work={preview} name={profile.name || chat.thread.displayTitle} open={open}
            show={(trigger, section) => setWorkView({ id, shortcut: shortcut.shortcut, trigger, section })} /> :
          waiting && <WaitingChild items={waiting} active={activeThreadId} open={open} more={() => selectView("needs")} />}
        {isOpen && hasChildren ? (
          renderBranch(chat, nested)
        ) : null}
      </Fragment>
    );
  };


  const emptyText =
    needle !== ""
      ? messageSearch.loading
        ? t("search.searching")
        : archivedHits.length > 0
          ? t("search.onlyArchived")
          : messageSearch.error ? t("search.error") : t("search.nothing", { query: query.trim() })
      : archiveMode
        ? archivePages?.status === "loading"
          ? t("list.archiveLoading")
          : t("list.archiveEmpty")
        : currentFolder?.kind === "attention"
          ? t("list.emptyAttention")
          : t("list.empty");
  const note = (text: string) => <p className="px-3 py-6 text-center text-xs text-muted-foreground">{text}</p>;
  const newChat = (
    <NewChatButton
      folder={currentFolder}
      projects={projectsInUse}
      onNavigate={onNavigate}
      // On the icons-only rail it matches the folders' squares.
      className={rail && !settings.folderNames ? "size-10 rounded-[13px] bg-sidebar-accent text-foreground [&_svg]:size-5" : undefined}
    />
  );

  const toTop = <BackToTop visible={scrollArea.farFromTop && !drag.dragging}
    onClick={scrollArea.scrollToTop} focusTop={focusTop} />;
  const searchTools = showSearch ? (
    <div className={cn("flex items-center gap-1.5 px-2", (rail || compactSearch) && "pb-2")}>
      <SearchBar
        query={query}
        onChange={setQuery}
        onClose={compactSearch ? closeSearch : undefined}
        onSubmit={() => {
          const first = shown[0];
          if (first !== undefined) open(first.thread.id, false);
          else if (archivedHits[0] !== undefined) open(archivedHits[0].id, false);
        }}
        onArrowDown={() => listRef.current?.querySelector<HTMLElement>("[data-chat-anchor]")?.focus()}
      />
      {!compactSearch && toTop}
      {rail ? null : newChat}
    </div>
  ) : null;
  const searchButton = compactSearch ? (
    <button
      type="button"
      ref={searchToggle}
      title={t(showSearch ? "search.close" : "search.label")}
      aria-label={t(showSearch ? "search.close" : "search.label")}
      aria-expanded={showSearch}
      onClick={() => showSearch ? closeSearch() : setSearchOpen(true)}
      className="sp-strip-button"
    >
      <Icon name={showSearch ? "X" : "Search"} className="size-4" />
    </button>
  ) : null;

  return (
    <ProjectLeadsProvider value={channels ? projectDirectory : null}>
    <MainChatProvider value={change}>
    <MutedRefreshProvider value={refreshMuted}>
      <ProjectColorsProvider projects={projectsInUse} threads={threads}>
        <FolderImagesProvider>
        <div className="flex min-h-full shrink-0 flex-col">
        <div
          className={cn(
            // bb's scroll area is a flex column: without shrink-0 the list is
            // squeezed to one screen and the sticky search scrolls away with it.
            "superpowers flex flex-1 shrink-0",
            drag.dragging && "select-none",
          )}
          style={{ "--chat-top": `${topHeight}px` } as CSSProperties}
          data-phone={touch || undefined}
          data-focus={focused || undefined}
          data-filing={drag.folder ? "" : undefined}
        >
          {rail ? (
            <FolderRail
              folders={folders}
              rows={chats}
              active={activeFolder}
              height={scrollArea.viewportHeight}
              onSelect={setFolder}
              top={newChat}
            />
          ) : null}
          <div ref={treeRef} onKeyDown={drag.dragging ? undefined : onTreeKeyDown} className="flex min-w-0 flex-1 flex-col">
            <div ref={paging.topRef} className="-mb-px h-px" aria-hidden="true" />
            <div ref={dockRef} className="sp-list-dock"
              style={!touch && scrollArea.viewportHeight ? {
                "--sp-shelf-room": Math.floor(scrollArea.viewportHeight * 0.36) + "px",
              } as CSSProperties : undefined}>
              {leadBot && <ul className="sp-assistant" aria-label={otherBots.length ? "Bot shortcuts" : "Bot shortcut"}>
                {renderRow(leadBot.chat)}
                {otherBots.length > 0 && ((focused ? showOtherBots : expanded.has(leadBot.chat.thread.id)) || revealBots) &&
                  <li className="sp-other-bots">
                    <ul aria-label="Other bots">
                      {otherBots.map(({ chat }) => renderRow(chat))}
                    </ul>
                  </li>}
              </ul>}
              <div ref={topRef} className="sp-list-head bg-sidebar pt-1.5">
                {focused && <FocusTabs view={showSearch ? "all" : view} count={activity.required} optional={activity.followUps.size} choose={selectView}
                  search={searchButton} create={!showSearch && newChat} top={toTop}
                  options={optionsVisible} folder={!subView && activeFolder !== "all"}
                  toggleOptions={() => {
                    if (optionsVisible && activeFolder !== "all" && view === "all") setFolder("all");
                    if (optionsVisible && showSearch) closeSearch();
                    setOptions(!optionsVisible);
                  }} />}
                {focused && options && <>
                  <SidebarViewPicker shared={settings.projects} compact t={t}/>
                  <button type="button" className="sp-view-projects" onClick={()=>{
                    cancelProjectOpen();
                    navigate.toPluginPanel("project");
                    onNavigate();
                  }}><Icon name="Folder"/>{t("view.directory")}<Icon name="ArrowUpRight"/></button>
                </>}
                {compactSearch ? null : searchTools}
                {rail || (focused && !optionsVisible) ? null : (
                  <FolderTabs
                    leading={searchButton}
                    trailing={compactSearch ? toTop : undefined}
                    compact={touch}
                    folders={folders}
                    rows={chats}
                    active={activeFolder}
                    onSelect={setFolder}
                  />
                )}
                {showShelf && <FolderShelf folders={custom} rows={chats} active={subView ? "" : activeFolder} select={setFolder} />}
                {compactSearch && searchTools}
                {focused && options && !subView && !archiveMode && !showSearch && <PinOrder />}
              </div>
            </div>

            <div
              ref={listRef}
              tabIndex={-1}
              role="region"
              aria-label={t("list.label")}
              className="px-1.5 pb-2"
            >
              {showHome && status === "ready" && <FolderHome key={currentFolder.id} folder={currentFolder}
                rows={chats} projects={projects} activity={activity} />}
              <DndContext {...drag.dnd}>
                {custom.map(item => <FolderDropTarget key={item.id} id={item.id} list={listRef} />)}
                <SortableContext items={drag.ids} strategy={drag.strategy}>
                  {status === "loading" ? (
                    note(t("list.loading"))
                  ) : status === "error" && chats.length === 0 ? (
                    note(t("list.error"))
                  ) : subView ? (
                    <FocusList snapshot={activity} view={subView} active={activeThreadId} open={open}
                      projects={projects} followUpsOpen={followUpsOpen} toggleFollowUps={() => setFollowUpsOpen(v => !v)}
                      more={() => selectView("activity")} now={now} limit={paging.limit} />
                  ) : shown.length === 0 && !page?.groups.length ? (
                    note(emptyText)
                  ) : page ? (
                    page.groups.map((group, index) => channels ? (
                      <ProjectChannel key={group.key} group={groups[index]!} collapsed={channel.closed.has(group.key)}
                        sticky={settings.stickyHeadings} activeThreadId={activeThreadId} onOpen={open}
                        toggle={() => channel.change(group.key, channel.closed.has(group.key))}
                        overview={()=>group.project && overview(group.project.id)}
                        open={() => {
                          if (!group.project) return;
                          channel.change(group.key, true);
                          const lead=projectDirectory.leads?.get(group.project.id);
                          if (projectDirectory.error || !projectDirectory.leads) overview(group.project.id);
                          else if (lead) open(lead.thread.id,false,group.project.id);
                          // An active child can outlive its archived parent. Keep
                          // the child intact and offer a fresh project draft.
                          else startLead(group.project.id);
                        }}>
                        {!channel.closed.has(group.key) && <>
                          {group.main && group.main.children.length > 0 && renderBranch(group.main)}
                          {group.chats.map(renderRow)}
                        </>}
                      </ProjectChannel>
                    ) : (
                      <section key={group.key} className="mb-1">
                        <GroupHeader
                          group={group}
                          collapsed={collapsed.has(group.key)}
                          sticky={settings.stickyHeadings}
                          onToggle={() => toggleGroup(group.key)}
                        />
                        {collapsed.has(group.key) ? null : <ul className="space-y-px">{group.chats.map(renderRow)}</ul>}
                      </section>
                    ))
                  ) : (
                    <ul className="space-y-px">{visible.map(renderRow)}</ul>
                  )}
                </SortableContext>
              </DndContext>
              {drag.dialog}
              {paging.hasMore ? <div ref={paging.endRef} className="h-8" aria-hidden="true" /> : null}
              {!subView && hiddenQuiet > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowQuiet(true)}
                  className="mx-auto mt-1 block cursor-pointer rounded-md px-2 py-1 sp-meta-text text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
                >
                  {t("list.hiddenQuiet", { count: hiddenQuiet })}
                </button>
              ) : null}
              {channels && grouped && activeFolder==="all" && status==="ready" && !paging.hasMore &&
                <UnstartedProjects projects={unused} overview={overview} start={startLead}/>}
              <ArchivedHits hits={archivedHits} projects={projects} now={now} onOpen={open} />
              {needle !== "" && (shown.length > 0 || archivedHits.length > 0) && messageSearch.error ? note(t("search.error")) : null}
              {needle !== "" && messageSearch.truncated ? note(t("search.truncated")) : null}
            {!subView && needle === "" && archiveMode && archivePages?.hasNextPage ? (
                <button
                  type="button"
                  disabled={archivePages.isFetchingNextPage}
                  onClick={() => void archivePages.fetchNextPage()}
                  className="mx-auto mt-1 block cursor-pointer rounded-md px-2 py-1 sp-meta-text text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground disabled:opacity-50"
                >
                  {archivePages.isFetchingNextPage ? t("list.loadingMore") : t("list.loadMore")}
                </button>
              ) : null}
            </div>

          </div>
        </div>
        <div aria-hidden="true" className="pointer-events-none sticky bottom-0 z-10 h-0 shrink-0">
          <div className="absolute inset-x-0 bottom-0 h-px bg-sidebar-border" />
        </div>
        </div>
        <FolderEditor rows={chats} projects={projectsInUse} sections={sections} now={now} />
        {workView && work && workBot && <BotWorkDialog key={workView.id} work={work} profile={workBot.profile}
          initial={workView.section} connected={workView.shortcut === work.bot.id} close={() => setWorkView(null)}
          open={open} onNavigate={onNavigate} restore={() => {
            if (workView.trigger.isConnected && !workView.trigger.closest('[inert],[aria-hidden="true"]'))
              workView.trigger.focus({ preventScroll: true });
          }} />}
        {tray && leadBot && focused && <BotHome bots={[leadBot, ...otherBots]} shortcuts={shortcuts} active={activeThreadId} counts={inboxCounts}
          tasks={({ chat, shortcut }) => {
            setTray(null);
            setWorkView({ id: chat.thread.id, shortcut, trigger: tray, section: "Tasks" });
          }}
          expanded={showOtherBots || revealBots}
          toggle={otherBots.length ? () => {
            setShowOtherBots(!(showOtherBots || revealBots));
            setBotFoldedHere(showOtherBots || revealBots);
            setTray(null);
          } : undefined}
          restore={() => {
            const trigger = tray.isConnected ? tray : treeRef.current?.querySelector<HTMLButtonElement>(".sp-bot-tray");
            if (trigger && !trigger.closest('[inert],[aria-hidden="true"]')) trigger.focus({ preventScroll: true });
          }} close={() => setTray(null)} select={({ chat, profile }) => {
            setTray(null);
            open(chat.thread.id, profile.split && !isCompactViewport);
          }}
          edit={({ chat, shortcut }, inbox) => {
            setEditor({ id: chat.thread.id, shortcut, trigger: tray, inbox });
            setTray(null);
          }} />}
        {editor && editing &&
          <AssistantSettings key={editor.id} inbox={editor.inbox} assistant={editor.shortcut ? controller(editor.shortcut) : undefined} row={editing} choices={choices}
            provider={providerById.get(editing.thread.providerId)?.displayName ?? editing.thread.providerId}
            project={editing.project?.name || editing.thread.environment?.name || "Personal"}
            close={closeAssistant} restoreFocus={restoreAssistantFocus} />}
        {archive && <SidebarArchiveReview threadId={archive.parent.id} projectId={archive.parent.projectId}
          childId={archive.childId}
          restoreFocus={() => focusAfterReview(archive)}
          close={() => {
            setArchive(null);
            window.requestAnimationFrame?.(() => {
              if (document.activeElement === document.body) focusAfterReview(archive);
            });
          }} />}
        </FolderImagesProvider>
      </ProjectColorsProvider>
    </MutedRefreshProvider>
    </MainChatProvider>
    </ProjectLeadsProvider>
  );
}
