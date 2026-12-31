// Plugin settings: one description for the backend (`bb.settings.define`)
// and the frontend (defaults while bb loads the values, plus parsing).
//
// bb renders these labels on the plugin's settings page as written, so they
// stay in English. The list itself is translated (see `lib/i18n`).
//
// Select options are stored as the visible strings, so the parsers below map
// them to stable ids and fall back to the default for anything unknown.

import { shortcutIds } from "./assistant";

export const LANGUAGE_OPTIONS = ["Auto", "English", "Русский"] as const;
export const PROJECT_OPTIONS = ["Project channels", "List headers", "Folders", "Off"] as const;
export const FOLDER_LAYOUT_OPTIONS = ["Tabs above the list", "Rail on the left"] as const;
export const PHONE_LAYOUT_OPTIONS = ["Tabs above the list", "Same as on wider screens"] as const;
export const DENSITY_OPTIONS = ["Comfortable", "Compact"] as const;
export const AVATAR_OPTIONS = ["Project letter", "Icon from the title"] as const;

export const SETTINGS = {
  assistantThreadId: {
    type: "string",
    label: "Bot shortcuts",
    description: "Pin top-level chats as bots. Reorder them in Bots and inbox and see roles in Org chart. The first visible bot is primary. Saved IDs are separated by commas.",
    default: "",
  },
  agentMailApiKey: {
    type: "string",
    secret: true,
    label: "AgentMail API key",
    description: "Optional. Use an AgentMail key with inbox_read and message_read. Only add inbox_create if you want to create new addresses from BB. Assign one inbox per pinned bot under Inbox.",
    default: "",
  },
  preferMcpViews: {
    type: "boolean",
    label: "Suggest interactive MCP results",
    description: "Offer the Inline results skill in new top-level sessions for email, decisions, tool results and verified MCP apps. Bots with rules use Visual replies. Cards need Generative UI.",
    default: false,
  },
  suggestTaskPlans: {
    type: "boolean",
    label: "Ask agents for progress",
    description: "Ask ordinary top-level chats to share a checklist for multi-step work, including when the provider has no plan tool. Takes effect on a fresh session.",
    default: false,
  },
  mediaStudioSkill: {
    type: "boolean",
    label: "Media Studio skill",
    description: "Offer editing, annotation and rendering guidance in top-level chats and bots. Agents can read it when needed. Changes apply on the next provider session.",
    default: true,
  },
  claudeProjectGuide: {
    type: "boolean",
    label: "Use AGENTS.md with Claude",
    description: "Ask Claude Code and Claude Agent ACP to follow AGENTS.md alongside CLAUDE.md in each workspace, including subthreads. Applies on session start. Claude’s own file settings still apply.",
    default: true,
  },
  projectOrchestrators: {
    type: "boolean",
    label: "Name and guide project orchestrators",
    description: "Use Project name (Orchestrator) for the owner’s lead chat in each standard project. Offer short project and delegation guidance on new sessions. Changing the lead restores its former title when safe. Personal and bots stay separate.",
    default: false,
  },
  groupProviderSwitches: {
    type: "boolean",
    label: "Keep provider switches together",
    description: "A new provider opens in the previous chat’s place. Expand it to see earlier sessions. BB retains both histories.",
    default: true,
  },
  replaceProviderSwitches: {
    type: "boolean",
    label: "Replace on provider switch",
    description: "Default to Replace when switching providers in a chat. Move the name and pin to the new thread and label the earlier one by provider. Requires grouped sessions and folded sub-agents.",
    default: true,
  },
  childArchiveBar: {
    type: "boolean",
    label: "Child thread bar",
    description: "Browse children, check Git status and review finished threads for archive in the header and floating card.",
    default: true,
  },
  mainChats: {
    type: "boolean",
    label: "Main chats",
    description: "Choose a main chat from a parent’s menu. It appears first when you expand the parent.",
    default: false,
  },
  alphabeticalPins: {
    type: "boolean",
    label: "Alphabetical pins",
    description: "Sort pins by name and keep the positions you drag into place. Turn off to use BB’s separate manual order.",
    default: false,
  },
  compactSearch: {
    type: "boolean",
    label: "Search button",
    description: "Keep search beside the folder tabs. Press Escape to close it and return to the list.",
    default: false,
  },
  childProviders: {
    type: "boolean",
    label: "Child chat providers",
    description: "Show each nested chat’s provider beside its title.",
    default: false,
  },
  language: {
    type: "select",
    label: "Language",
    description: "Auto follows the system language and falls back to English.",
    options: [...LANGUAGE_OPTIONS] as string[],
    default: "Auto",
  },
  projects: {
    type: "select",
    label: "Projects",
    experimental_optionLabels: {Off: "Threads", "Project channels": "Projects", Folders:"Project folders"},
    description:
      "Choose the shared sidebar layout. Every parent chat has project tools. View options on each device can override this layout.",
    options: [...PROJECT_OPTIONS] as string[],
    default: "Off",
  },
  pinsOutsideProjects: {
    type: "boolean",
    label: "Show pinned chats above projects",
    description: "In Project channels, keep pins in a separate Pinned group. By default each project shows its own pins first.",
    default: false,
  },
  folderLayout: {
    type: "select",
    label: "Folder layout",
    description: "Tabs sit above the list. The rail is a narrow column on the left with an icon and a name per folder.",
    options: [...FOLDER_LAYOUT_OPTIONS] as string[],
    default: "Tabs above the list",
  },
  phoneFolderLayout: {
    type: "select",
    label: "Folder layout on phones",
    description:
      "On a narrow screen bb's navigation rail already sits beside the list, so tabs leave the list more room. Pick the other option to follow Folder layout there too.",
    options: [...PHONE_LAYOUT_OPTIONS] as string[],
    default: "Tabs above the list",
  },
  folderNames: {
    type: "boolean",
    label: "Folder names on the rail",
    description: "Off: the rail shows only the icons and gets narrower. A folder's name still shows when you hover it.",
    default: true,
  },
  density: {
    type: "select",
    label: "Row size",
    description: "Comfortable shows an avatar and a second line with status and branch.",
    options: [...DENSITY_OPTIONS] as string[],
    default: "Comfortable",
  },
  avatar: {
    type: "select",
    label: "Chat avatar",
    description:
      "Project letter: the project's first letter, or the chat's in the personal project. Icon from the title: an icon picked from words in the chat's title; right-click a chat to pick another.",
    options: [...AVATAR_OPTIONS] as string[],
    default: "Project letter",
  },
  stickyHeadings: {
    type: "boolean",
    label: "Keep project headings in view",
    description: "Keep the current project row or heading under the tabs while you scroll.",
    default: true,
  },
  sectionFolders: {
    type: "boolean",
    label: "Section folders",
    description:
      "A folder for each of your bb sidebar sections. Kept in step with the Sections folder in the folder editor.",
    default: true,
  },
  archiveFolder: {
    type: "boolean",
    label: "Archive folder",
    description: "Kept in step with the Archive folder in the folder editor.",
    default: true,
  },
  foldChildren: {
    type: "boolean",
    label: "Fold sub-agents into their parent chat",
    description: "Sub-agents and forks share their parent's row and lift its status.",
    default: true,
  },
  expandChildren: {
    type: "boolean",
    label: "Expandable sub-agents",
    description:
      "Show an arrow to open children under a folded chat. Drag an avatar right over another chat to nest it, or hold the avatar first on touch screens.",
    default: true,
  },
  hideQuietAfterDays: {
    type: "number",
    label: "Hide quiet chats after, days (0 = never)",
    description:
      "Chats with no activity, nothing unread and no pin stay one click away. Search and Attention still show them.",
    default: 0,
  },
} as const;

export type Language = "auto" | "en" | "ru";
export type ProjectGrouping = "channels" | "tabs" | "headers" | "off";
export type FolderLayout = "tabs" | "rail";
export type PhoneFolderLayout = "tabs" | "same";
export type Density = "comfortable" | "compact";
export type AvatarStyle = "letter" | "icon";

/** The stored option of each layout, for writing them back from the folder editor. */
export const FOLDER_LAYOUT_LABELS: Record<FolderLayout, (typeof FOLDER_LAYOUT_OPTIONS)[number]> = {
  tabs: "Tabs above the list",
  rail: "Rail on the left",
};
export const PHONE_LAYOUT_LABELS: Record<PhoneFolderLayout, (typeof PHONE_LAYOUT_OPTIONS)[number]> = {
  tabs: "Tabs above the list",
  same: "Same as on wider screens",
};

export interface ChatSettings {
  assistantThreadId: string;
  groupProviderSwitches: boolean;
  mainChats: boolean;
  alphabeticalPins: boolean;
  compactSearch: boolean;
  childProviders: boolean;
  language: Language;
  projects: ProjectGrouping;
  pinsOutsideProjects: boolean;
  folderLayout: FolderLayout;
  phoneFolderLayout: PhoneFolderLayout;
  folderNames: boolean;
  density: Density;
  avatar: AvatarStyle;
  stickyHeadings: boolean;
  sectionFolders: boolean;
  archiveFolder: boolean;
  foldChildren: boolean;
  expandChildren: boolean;
  hideQuietAfterDays: number;
}

function pick<T>(value: unknown, options: Record<string, T>, fallback: T): T {
  return typeof value === "string" && Object.hasOwn(options, value) ? (options[value] as T) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Turns whatever bb stored into typed settings; never throws. */
export function parseSettings(values: Readonly<Record<string, unknown>> | undefined): ChatSettings {
  const source = values ?? {};
  const days = source.hideQuietAfterDays;
  return {
    assistantThreadId: shortcutIds(source.assistantThreadId).join(","),
    groupProviderSwitches: bool(source.groupProviderSwitches, SETTINGS.groupProviderSwitches.default),
    mainChats: bool(source.mainChats, SETTINGS.mainChats.default),
    alphabeticalPins: bool(source.alphabeticalPins, SETTINGS.alphabeticalPins.default),
    compactSearch: bool(source.compactSearch, SETTINGS.compactSearch.default),
    childProviders: bool(source.childProviders, SETTINGS.childProviders.default),
    language: pick<Language>(source.language, { Auto: "auto", English: "en", Русский: "ru" }, "auto"),
    projects: pick<ProjectGrouping>(
      source.projects,
      // "Folder tabs" is the 0.1 label of "Folders".
      { "Project channels": "channels", Folders: "tabs", "Folder tabs": "tabs", "List headers": "headers", Off: "off" },
      "off",
    ),
    pinsOutsideProjects: bool(source.pinsOutsideProjects, SETTINGS.pinsOutsideProjects.default),
    folderLayout: pick<FolderLayout>(
      source.folderLayout,
      { "Tabs above the list": "tabs", "Rail on the left": "rail" },
      "tabs",
    ),
    phoneFolderLayout: pick<PhoneFolderLayout>(
      source.phoneFolderLayout,
      { "Tabs above the list": "tabs", "Same as on wider screens": "same" },
      "tabs",
    ),
    folderNames: bool(source.folderNames, SETTINGS.folderNames.default),
    density: pick<Density>(source.density, { Comfortable: "comfortable", Compact: "compact" }, "comfortable"),
    avatar: pick<AvatarStyle>(source.avatar, { "Project letter": "letter", "Icon from the title": "icon" }, "letter"),
    stickyHeadings: bool(source.stickyHeadings, SETTINGS.stickyHeadings.default),
    sectionFolders: bool(source.sectionFolders, SETTINGS.sectionFolders.default),
    archiveFolder: bool(source.archiveFolder, SETTINGS.archiveFolder.default),
    foldChildren: bool(source.foldChildren, SETTINGS.foldChildren.default),
    expandChildren: bool(source.expandChildren, SETTINGS.expandChildren.default),
    hideQuietAfterDays:
      typeof days === "number" && Number.isFinite(days) ? Math.min(3650, Math.max(0, Math.round(days))) : 0,
  };
}
