import { SettingsIndex, settingsPanel } from "./components/settings-index";
import "./components/view-settings.css";
import { ProjectRibbon, projectTab } from "./components/project-thread";
import { ProjectHome } from "./components/project-home";
import { AllArtefacts, artefactsMenu, artefactsTab } from "./components/artefacts";
// Superpowers owns a selectable chat list and an optional navigation slot.
// BB retains ownership of the drawer, destinations, pane layout and composer.
import "./app.css";
import "./bot-callbacks.css";
import "./experience.css";
import "./components/project-home.css";
import "./components/project-work.css";
import "./components/project-space.css";
import "./components/project-duo.css";
import "./chat-tasks.css";
import "./thread-context.css";
import "./child-work.css";
import "./mcp-apps.css";
import "./review.css";
import "./browser.css";
import { threadActivity } from "./components/thread-activity";
import { WorkSoFar } from "./components/work-so-far";
import { BotPreferences } from "./components/bot-preferences";
import { preferencesRenderer } from "./lib/bot-preferences";
import { BrowserApproval } from "./components/browser-approval";
import { reviewId } from "./lib/browser-review";
import "./components/review-studio.css";
import { BrowserTools } from "./components/browser-tools";
import { MediaInPanel, MediaOpener } from "./components/media-opener";
import { HtmlOpener } from "./components/html-preview";
import { htmlOpener } from "./lib/html-preview";
import { imageReview } from "./components/message-images";
import { ContextSection, LessonDirective, rememberSelection, ReviewSelection } from "./components/context-entry";
import { OutputSection, pinOutput } from "./components/pinned-outputs";
import { reviewExtensions } from "./lib/media-review";
import { interactiveReply } from "./lib/interactive-reply";
import { ResultFence } from "./components/mcp-results";
import { AppDirective, AppFence } from "./components/mcp-apps";
import { GatewayUserServers, UserServers } from "./components/user-mcp";
import { SidebarSetup } from "./components/sidebar-setup";
import { briefCommand, briefMenu, briefPopup, visualCommands } from "./components/inline-brief";
import { swarmCommand, swarmMenu, swarmPopup } from "./components/agent-swarm";
import { Sparkles, sparkleIcon } from "./components/ui/icon";
import { DuoTools } from "./components/duo-tools";
import { subthreadMenu } from "./lib/subthread-send";
import { ProviderHandoff } from "./components/provider-handoff";
import { MentionBadges } from "./components/mention-badges";
import { BotCallbacks } from "./components/bot-callbacks";
import { MobileCallbacks } from "./components/phone-alerts";
import { ProjectActionOverlay, organizeAction, childAction } from "./components/project-actions";
import { HandoffOverlay, continueAction } from "./components/project-handoff";
import { ProjectDraftFocus } from "./components/project-check-in";
import { TopicGuide } from "./components/topic-guide";
import { BotComposer } from "./components/bot-composer";
import { mountComposerGlow } from "./components/composer-glow";
import { ChildArchiveBar } from "./components/child-archive";
import { ChildContextSection } from "./components/child-context";
import { ChatTasksSection } from "./components/chat-tasks";
import { AdaptiveNavigation } from "./components/phone-navigation";
import { DeviceSettings } from "./components/device-settings";
import { mountHistoryLoading } from "./components/history-loading";
import { mountPhoneSpacing } from "./components/phone-spacing";
import { definePluginApp, experimental_THREAD_INFO_SECTION_GROUPS as sectionGroups } from "@get-bb/plugin-sdk/app";

import { ChatList } from "./components/chat-list";
import { addToFolderAction, moveToSectionAction, registerMenuIcons } from "./components/thread-actions";

export default definePluginApp((app) => {
  registerMenuIcons(app);
  app.slots.navPanel({id:"artefacts",path:"artefacts",title:"Artifacts",icon:"Layers",component:AllArtefacts});
  app.slots.navPanel({id:"project",path:"project",title:"Projects",icon:"Folder",component:ProjectHome});
  app.slots.experimental_tab(artefactsTab);
  app.slots.experimental_tab(projectTab);
  app.slots.pendingInteraction?.({id:preferencesRenderer, component:BotPreferences});
  app.slots.pendingInteraction?.({id:reviewId, component:BrowserApproval});
  app.slots.experimental_browserToolbarAction?.({
    id: "browser-tools", title: "Browser and chat", component: BrowserTools,
  });
  app.slots.fileOpener?.({
    id: "media-review", title: "Media review", extensions: reviewExtensions, component: MediaOpener,
  });
  app.slots.fileOpener?.({
    id: htmlOpener, title: "HTML preview", extensions: ["html", "htm"], component: HtmlOpener,
  });
  app.slots.messageAction?.(interactiveReply);
  app.slots.messageAction?.(imageReview);
  app.slots.messageAction?.(pinOutput);
  app.slots.messageAction?.(rememberSelection);
  app.slots.messageDirective?.({ id:"chat-lesson", component:LessonDirective });
  app.slots.messageDirective?.({ id:"mcp-app", component:AppDirective });
  app.slots.experimental_codeFenceRenderer?.({
    id:"mcp-apps", languages:["mcp-app","mcp-ui"], component:AppFence,
  });
  app.slots.experimental_codeFenceRenderer?.({
    id: "mcp-result", languages: ["mcp-result"], component: ResultFence,
  });
  app.experimental_icons.register({ name: sparkleIcon, component: Sparkles });
  app.contentScripts.register({ id: "phone-composer", mount: mountPhoneSpacing });
  app.contentScripts.register({ id: "composer-glow", mount: mountComposerGlow });
  app.contentScripts.register({ id: "history-loading", mount: mountHistoryLoading });
  app.slots.experimental_appOverlay({ id: "thread-mentions", component: MentionBadges });
  app.slots.experimental_appOverlay({ id: "gateway-user-servers", component: GatewayUserServers });
  app.slots.experimental_appOverlay({ id: "bot-callbacks", component: BotCallbacks });
  app.slots.experimental_appOverlay({ id: "project-actions", component: ProjectActionOverlay });
  app.slots.experimental_appOverlay({ id: "project-handoff", component: HandoffOverlay });
  app.slots.settingsSection({ id:"preferences", component:SettingsIndex });
  app.slots.settingsSection({
    id: "user-servers", title: "MCP connections",
    description: "Check provider settings on a machine and manage BB connections.",
    component: settingsPanel("tools", UserServers),
  });
  // Bare banners take no space while the device shortcut is off.
  app.composer.customize({
    id: "duo-tools",
    scopes: ["thread"],
    plusMenu: [briefMenu, artefactsMenu, swarmMenu],
    sendMenu: [subthreadMenu],
    experimental_popups: [briefPopup, swarmPopup],
    banners: [
      { id: "quick-access", chrome: "bare", component: DuoTools },
      { id: "provider-handoff", chrome: "bare", component: ProviderHandoff },
      { id: "pinned-bot", chrome: "bare", component: BotComposer },
      { id: "topic-guide", chrome: "bare", component: TopicGuide },
      { id: "project-draft", chrome: "bare", component: ProjectDraftFocus },
      // Keep the recap adjacent to BB's context, Queue or editor.
      { id: "work-so-far", chrome: "bare", component: WorkSoFar },
    ],
  });
  app.composer.experimental_registerCommand(briefCommand);
  app.composer.experimental_registerCommand(swarmCommand);
  for (const command of visualCommands) app.composer.experimental_registerCommand(command);
  app.slots.settingsSection({
    id: "sidebar-setup", title: "Sidebar setup",
    description: "Choose your sidebar, check child chats and connect optional plugins.",
    component: settingsPanel("setup", SidebarSetup),
  });
  app.slots.settingsSection({
    id: "phone-spacing", title: "Layout and controls",
    description: "Changes here apply only to this device.",
    component: settingsPanel("device", DeviceSettings),
  });
  // BB's Mobile page mounts sections belonging to machine route providers.
  // This check belongs to Superpowers, with native pairing one click away.
  app.slots.settingsSection({
    id: "bot-alerts", title: "Bot callbacks",
    description: "Check phones registered on this server and try a Lock Screen alert.",
    component: settingsPanel("bots", MobileCallbacks),
  });
  app.slots.experimental_sidebarNavigation({
    id: "adaptive",
    title: "Superpowers",
    description: "One row of shortcuts on touch screens. On desktop, choose BB’s Top list or compact shortcuts in Superpowers settings.",
    placement: "list",
    component: AdaptiveNavigation,
  });
  app.slots.experimental_threadHeaderRow({
    id: "child-archive",
    order: 40,
    component: ChildArchiveBar,
  });
  app.slots.experimental_threadHeaderRow({
    id: "project-context", order: 35, component: ProjectRibbon,
  });
  // Stay above the composer even when the wide pane shows the context card.
  app.slots.experimental_threadContextSegment?.(threadActivity);
  app.slots.experimental_threadContextItem?.({
    id: "child-work", title: "Child threads",
    group: sectionGroups.related, order: 11,
    card: { section: ChildContextSection },
  });
  app.slots.experimental_threadContextItem?.({
    id: "tasks", title: "Tasks",
    group: sectionGroups.related, order: 20,
    card: { section: ChatTasksSection },
  });
  app.slots.experimental_threadContextItem?.({
    id: "pinned-outputs", title: "Pinned outputs",
    group: sectionGroups.related, order: 30,
    card: { section: OutputSection },
  });
  app.slots.experimental_threadHeaderRow({
    id: "media-review", order: 60, component: MediaInPanel,
  });
  app.slots.experimental_threadHeaderRow({
    id: "lesson-review", order: 70, component: ReviewSelection,
  });
  app.slots.experimental_threadContextItem?.({
    id: "thread-context", title: "Chat context", group: sectionGroups.related, order: 40,
    card: { section: ContextSection },
  });
  // Folder actions only operate when this list has mounted its bridge.
  app.slots.experimental_threadAction(addToFolderAction);
  app.slots.experimental_threadAction(moveToSectionAction);
  app.slots.experimental_threadAction(continueAction);
  app.slots.experimental_threadAction(organizeAction);
  app.slots.experimental_threadAction(childAction);
  app.slots.experimental_threadList({
    id: "chats",
    title: "Superpowers",
    description: "Chats with quick search, alphabetical pins and shortcuts to recent conversations.",
    component: ChatList,
  });
});
