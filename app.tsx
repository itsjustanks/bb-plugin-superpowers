// Superpowers owns a selectable chat list and an optional navigation slot.
// BB retains ownership of the drawer, destinations, pane layout and composer.
import "./app.css";
import { GatewayUserServers, UserServers } from "./components/user-mcp";
import { SidebarSetup } from "./components/sidebar-setup";
import { briefCommand, briefMenu, briefPopup } from "./components/inline-brief";
import { Sparkles, sparkleIcon } from "./components/ui/icon";
import { DuoTools } from "./components/duo-tools";
import { ProviderHandoff } from "./components/provider-handoff";
import { MentionBadges } from "./components/mention-badges";
import { ChildArchiveBar } from "./components/child-archive";
import { AdaptiveNavigation } from "./components/phone-navigation";
import { DeviceSettings } from "./components/device-settings";
import { mountHistoryLoading } from "./components/history-loading";
import { mountPhoneSpacing } from "./components/phone-spacing";
import { definePluginApp } from "@get-bb/plugin-sdk/app";

import { ChatList } from "./components/chat-list";
import { addToFolderAction, moveToSectionAction, registerMenuIcons } from "./components/thread-actions";

export default definePluginApp((app) => {
  registerMenuIcons(app);
  app.experimental_icons.register({ name: sparkleIcon, component: Sparkles });
  app.contentScripts.register({ id: "phone-composer", mount: mountPhoneSpacing });
  app.contentScripts.register({ id: "history-loading", mount: mountHistoryLoading });
  app.slots.experimental_appOverlay({ id: "thread-mentions", component: MentionBadges });
  app.slots.experimental_appOverlay({ id: "gateway-user-servers", component: GatewayUserServers });
  app.slots.settingsSection({
    id: "user-servers", title: "MCP connections",
    description: "Check provider settings on a machine and manage BB connections.",
    component: UserServers,
  });
  // Bare banners take no space while the device shortcut is off.
  app.composer.customize({
    id: "duo-tools",
    scopes: ["thread"],
    plusMenu: [briefMenu],
    experimental_popups: [briefPopup],
    banners: [
      { id: "quick-access", chrome: "bare", component: DuoTools },
      { id: "provider-handoff", chrome: "bare", component: ProviderHandoff },
    ],
  });
  app.composer.experimental_registerCommand(briefCommand);
  app.slots.settingsSection({
    id: "sidebar-setup", title: "Sidebar setup",
    description: "BB saves the thread list and navigation separately.",
    component: SidebarSetup,
  });
  app.slots.settingsSection({
    id: "phone-spacing", title: "This device",
    description: "Compact navigation needs Superpowers selected in Appearance. Chat tools opens message search and panel tabs. Phone spacing also enlarges touch targets.",
    component: DeviceSettings,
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
  // Folder actions only operate when this list has mounted its bridge.
  app.slots.experimental_threadAction(addToFolderAction);
  app.slots.experimental_threadAction(moveToSectionAction);
  app.slots.experimental_threadList({
    id: "chats",
    title: "Superpowers",
    description: "Chats with quick search, alphabetical pins and shortcuts to recent conversations.",
    component: ChatList,
  });
});
