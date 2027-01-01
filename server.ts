// bb-plugin-superpowers — backend. The list lives in the frontend; the
// backend declares the settings bb shows on the plugin's page and keeps what
// syncs across devices: the colour picked for each project, the folders, the
// icons picked for chats, and the quick buttons on a row.
import { ASSISTANT_CHANNEL, changeShortcut, defaultProfile, reorderShortcuts, shortcutIds, type AssistantState, type ShortcutChange, type ShortcutOrder } from "./lib/assistant";
import { companionReads } from "./lib/companion-data";
import { registerChatTasks } from "./lib/chat-tasks";
import { registerThreadContext } from "./lib/thread-context-store";
import { registerBrowserDesk } from "./lib/browser-desk";
import { registerCallbacks } from "./lib/bot-callbacks";
import { assistantTarget } from "./lib/assistant-context";
import { threadIdPattern as validPin } from "./lib/provider-sessions";
import { createSwitchStore } from "./lib/provider-store";
import { replyStatus } from "./lib/reply-status";
import { projectFilingStore } from "./lib/project-filing";
import { projectOrchestrators } from "./lib/project-orchestrators";
import { createProjectLeadStore } from "./lib/project-lead-store";
import { createPinPlaceStore } from "./lib/pin-place-store";
import { registerProjectSources } from "./lib/project-sources-server";
import { registerProjectGuides } from "./lib/project-guide-store";
import { registerProjectHome } from "./lib/project-access";
import { registerProjectInfo } from "./lib/project-info-store";
import { registerProjectRename } from "./lib/project-rename";
import { registerProjectKnowledge } from "./lib/project-knowledge-store";
import { registerProjectProgress } from "./lib/project-progress-store";
import { registerProjectMemory } from "./lib/project-memory-store";
import { registerProjectWork } from "./lib/project-dispatch";
import { registerArtifactStorage } from "./lib/artifact-storage";
import { registerHistoryUsage } from "./lib/history-usage-server";
import { createAssistantStore } from "./lib/assistant-store";
import { userMcpServers } from "./lib/user-mcp";
import type { BbPluginApi } from "@get-bb/plugin-sdk";

import { MAX_CHAT_ICONS, sanitizeChatIconState, type ChatIconState } from "./lib/chat-icons";
import { isColorId } from "./lib/colors";
import { MAX_FOLDER_IMAGES, isFolderImage, type FolderImageMap } from "./lib/folder-images";
import { layoutWithSettings, settingsPatchFor, type LegacyFolderSettings } from "./lib/folder-settings";
import { createFolderStore } from "./lib/folder-store";
import { registerFolderBriefs } from "./lib/folder-brief-store";
import {
  CHAT_ICONS_CHANNEL,
  COLORS_CHANNEL,
  FOLDER_IMAGES_CHANNEL,
  FOLDERS_CHANNEL,
  MAX_PROJECT_COLORS,
  MAX_THREAD_COLORS,
  ROW_ACTIONS_CHANNEL,
  THREAD_COLORS_CHANNEL,
  assistantState,
  rpcContract,
  type ProjectColorMap,
} from "./lib/rpc";
import { sanitizeRowActions } from "./lib/row-actions";
import { registerApps } from "./lib/mcp-apps/server";
import { FOLDER_LAYOUT_LABELS, PHONE_LAYOUT_LABELS, SETTINGS } from "./lib/settings";

const COLORS_KEY = "project-colors";
const THREAD_COLORS_KEY = "thread-colors";
const ROW_ACTIONS_KEY = "row-actions";
const CHAT_ICONS_KEY = "chat-icons";
/** One key per folder: a picture is up to 200KB and a value at most 256KB. */
const IMAGE_PREFIX = "folder-image:";

export default function plugin(bb: BbPluginApi) {
  registerApps(bb);
  registerArtifactStorage(bb);
  registerHistoryUsage(bb);
  registerProjectHome(bb);
  registerProjectInfo(bb);
  registerProjectGuides(bb);
  registerProjectKnowledge(bb);
  registerProjectProgress(bb);
  const memory = registerProjectMemory(bb);
  registerProjectWork(bb);
  const settings = bb.settings.define(SETTINGS);

  const readColors = async (key: string): Promise<ProjectColorMap> => {
    const stored = await bb.storage.kv.get<Record<string, unknown>>(key);
    const colors: ProjectColorMap = {};
    for (const [id, color] of Object.entries(stored ?? {})) {
      if (isColorId(color)) colors[id] = color;
    }
    return colors;
  };

  // Colour writes run one after another, so two quick picks never lose each other.
  let queue: Promise<unknown> = Promise.resolve();
  const pickColor = (
    store: { key: string; channel: string; max: number },
    id: string,
    color: ProjectColorMap[string] | null,
  ): Promise<ProjectColorMap> => {
    const write = queue.then(async () => {
      const colors = await readColors(store.key);
      // A new pick goes last, so the cap drops the oldest ones.
      delete colors[id];
      if (color !== null) colors[id] = color;
      const ids = Object.keys(colors);
      if (ids.length > store.max) {
        for (const old of ids.slice(0, ids.length - store.max)) delete colors[old];
      }
      await bb.storage.kv.set(store.key, colors);
      bb.realtime.publish(store.channel, colors);
      return colors;
    });
    queue = write.catch(() => undefined);
    return write;
  };

  // --- chat icons picked by hand

  const readIcons = async (): Promise<ChatIconState> => sanitizeChatIconState(await bb.storage.kv.get<unknown>(CHAT_ICONS_KEY));

  let iconQueue: Promise<unknown> = Promise.resolve();
  const setIcon = (threadId: string, icon: string | null): Promise<ChatIconState> => {
    const write = iconQueue.then(async () => {
      const { revision, icons } = await readIcons();
      // Re-set picks move to the end, so the oldest are the first to go past the cap.
      delete icons[threadId];
      if (icon !== null) icons[threadId] = icon;
      const ids = Object.keys(icons);
      for (const id of ids.slice(0, Math.max(0, ids.length - MAX_CHAT_ICONS))) delete icons[id];
      const next = { revision: revision + 1, icons };
      await bb.storage.kv.set(CHAT_ICONS_KEY, next);
      bb.realtime.publish(CHAT_ICONS_CHANNEL, next);
      return next;
    });
    iconQueue = write.catch(() => undefined);
    return write;
  };

  // --- folder pictures (experimental)

  const imageKeys = async () => (await bb.storage.kv.list(IMAGE_PREFIX)).filter((key) => key.startsWith(IMAGE_PREFIX));

  const readImages = async (): Promise<FolderImageMap> => {
    const images: FolderImageMap = {};
    for (const key of await imageKeys()) {
      const image = await bb.storage.kv.get<unknown>(key);
      if (isFolderImage(image)) images[key.slice(IMAGE_PREFIX.length)] = image;
    }
    return images;
  };

  let imageQueue: Promise<unknown> = Promise.resolve();
  const setImage = (folderId: string, image: string | null): Promise<FolderImageMap> => {
    const write = imageQueue.then(async () => {
      if (image === null) {
        await bb.storage.kv.delete(IMAGE_PREFIX + folderId);
      } else {
        const keys = await imageKeys();
        if (!keys.includes(IMAGE_PREFIX + folderId) && keys.length >= MAX_FOLDER_IMAGES) throw new Error(`Up to ${MAX_FOLDER_IMAGES} folder pictures`);
        await bb.storage.kv.set(IMAGE_PREFIX + folderId, image);
      }
      const images = await readImages();
      bb.realtime.publish(FOLDER_IMAGES_CHANNEL, images);
      return images;
    });
    imageQueue = write.catch(() => undefined);
    return write;
  };

  // --- folders, and the settings that predate the folder editor

  const legacy = (values: Awaited<ReturnType<typeof settings.get>>): LegacyFolderSettings => ({
    projects: values.projects,
    sectionFolders: values.sectionFolders,
    archiveFolder: values.archiveFolder,
  });

  // The layout and the settings change each other, so both directions run one
  // at a time and read what is current when they run, not what set them off.
  let syncQueue: Promise<unknown> = Promise.resolve();
  const inStep = (task: () => Promise<void>, failure: string) => {
    syncQueue = syncQueue.then(task).catch((cause: unknown) => bb.log.warn(`${failure}: ${String(cause)}`));
  };
  // Settings written here to follow the layout, until their change comes back:
  // that change is not the user's and must not move the layout again.
  const ownWrites: string[] = [];
  const keyOf = (values: LegacyFolderSettings) =>
    JSON.stringify([values.projects, values.sectionFolders, values.archiveFolder]);

  /** A saved layout puts "Projects", "Section folders" and "Archive folder" in step with it. */
  const syncSettings = () =>
    inStep(async () => {
      const { layout } = await folders.get();
      // Without a saved layout the folders are derived from the settings: nothing to sync.
      if (layout === null) return;
      const current = legacy(await settings.get());
      const patch = settingsPatchFor(layout, current);
      if (patch === null) return;
      const expected = keyOf({ ...current, ...patch });
      ownWrites.push(expected);
      try {
        await settings.experimental_set(patch);
      } catch (cause) {
        ownWrites.splice(ownWrites.indexOf(expected), 1);
        throw cause;
      }
    }, "folder settings not synced");

  const folders = createFolderStore(bb.storage.kv, (state) => {
    briefs.changed(state);
    bb.realtime.publish(FOLDERS_CHANNEL, state);
    syncSettings();
  });
  const briefs = registerFolderBriefs(bb, folders.get);

  function inboxIds(value: string) {
    const ids = shortcutIds(value);
    if (value.trim() && (!ids.length || ids.some(id => !validPin.test(id)))) return null;
    return ids;
  }
  let suggestViews: boolean | undefined;
  let suggestPlans: boolean | undefined;
  let claudeProjectGuide: boolean | undefined;
  let offerMediaStudio: boolean | undefined;
  const currentPins = async () => inboxIds((await settings.get()).assistantThreadId);
  const roles = projectOrchestrators(bb, async () => {
    const config = await settings.get();
    return {enabled:config.projectOrchestrators===true,bots:inboxIds(config.assistantThreadId)};
  });
  registerProjectRename(bb, id=>void roles.refresh(id));
  registerProjectSources(bb, id => !!memory.instructions(id), (id, threadId)=>!!roles.guidance(id,threadId), () => claudeProjectGuide === true);
  const assistants = createAssistantStore(
    bb, currentPins, () => suggestViews === true,
    () => suggestPlans === true,
    () => offerMediaStudio === true,
    async () => (await settings.get()).agentMailApiKey ?? "",
    () => claudeProjectGuide === true,
  );
  const loadProfile = async (threadId: string): Promise<AssistantState> => {
    const saved = await bb.storage.kv.get<unknown>(profileKey(threadId));
    if (saved == null) return { threadId, revision: 0, profile: defaultProfile };
    const value = assistantState.parse(saved);
    if (value.threadId !== threadId) throw new Error("Bot changed");
    return value;
  };
  registerBrowserDesk(bb);
  const callbacks = registerCallbacks(bb, currentPins, async id => (await loadProfile(id)).profile.name);
  // Also cover edits made directly in the host's settings UI.
  settings.onChange((next, prev) => {
    claudeProjectGuide = next.claudeProjectGuide !== false;
    suggestViews = next.preferMcpViews === true;
    suggestPlans = next.suggestTaskPlans === true;
    offerMediaStudio = next.mediaStudioSkill === true;
    if (next.projectOrchestrators !== prev.projectOrchestrators || next.assistantThreadId !== prev.assistantThreadId)
      void roles.reset();
    if (next.assistantThreadId !== prev.assistantThreadId) {
      const ids = inboxIds(next.assistantThreadId);
      assistants.syncInboxPins(ids);
      void callbacks.syncPins(ids);
    }
    if (keyOf(legacy(next)) === keyOf(legacy(prev))) return;
    const own = ownWrites.indexOf(keyOf(legacy(next)));
    if (own !== -1) {
      ownWrites.splice(0, own + 1);
      return;
    }
    inStep(async () => {
      // A save from the editor can land between reading and writing: try again on it.
      for (let attempt = 0; attempt < 3; attempt++) {
        const state = await folders.get();
        if (state.layout === null) return;
        const layout = layoutWithSettings(state.layout, legacy(await settings.get()));
        if (layout === null || (await folders.save(layout, state.revision)).ok) return;
      }
    }, "folders not updated from settings");
  });

  const profileKey = (id: string) => "assistant:" + id;
  const readAssistant = async ({ threadId }: { threadId: string }): Promise<AssistantState> => {
    if (!shortcutIds((await settings.get()).assistantThreadId).includes(threadId)) throw new Error("Bot changed");
    return loadProfile(threadId);
  };
  async function readProfiles() {
    const ids = shortcutIds((await settings.get()).assistantThreadId);
    // A corrupt or unavailable profile must not blank the other shortcuts.
    const values = await Promise.allSettled(ids.map(loadProfile));
    return values.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
  }
  let profileQueue = Promise.resolve();
  const updateShortcut = (input: ShortcutChange | ShortcutOrder) => {
    const task = profileQueue.then(async () => {
      if ("order" in input) {
        const ids = reorderShortcuts((await settings.get()).assistantThreadId, input);
        await settings.experimental_set({ assistantThreadId: ids.join(",") });
        return ids;
      }
      if (input.add) await assistantTarget(bb.sdk, input.threadId);
      const ids = changeShortcut((await settings.get()).assistantThreadId, input);
      if (input.add) await assistants.revokeInbox(input.threadId);
      await settings.experimental_set({ assistantThreadId: ids.join(",") });
      if (!input.add) await assistants.revokeInbox(input.threadId);
      return ids;
    });
    profileQueue = task.then(() => {}, () => {});
    return task;
  };
  const writeAssistant = (input: AssistantState) => {
    const task = profileQueue.then(async () => {
      const { threadId, revision, profile } = assistantState.parse(input);
      const current = await readAssistant({ threadId });
      if (current.revision !== revision) throw new Error("Bot settings changed");
      const next = { threadId, revision: revision + 1, profile };
      await bb.storage.kv.set(profileKey(threadId), next);
      bb.realtime.publish(ASSISTANT_CHANNEL, next);
      return next;
    });
    profileQueue = task.then(() => {}, () => {});
    return task;
  };

  const leads = createProjectLeadStore(bb);
  const switches = createSwitchStore(bb, async () => (await settings.get()).groupProviderSwitches !== false, async () => {
    const values = await settings.get();
    return values.replaceProviderSwitches === true && values.foldChildren !== false;
  }, async (...args) => {
    try { await leads.inherit(...args); }
    finally { void roles.refresh(); }
  });
  const filing = projectFilingStore(bb, async () => (await switches.get()).links);
  const pinPlaces = createPinPlaceStore(bb);
  bb.rpc.register(rpcContract, {
    project_leads_get: async (_, ctx) => {
      const user = ctx.experimental_user.id;
      const [state,replacements,filings]=await Promise.all([
        leads.get(user), switches.get().then(leads.replacements), filing.get(user).catch(()=>undefined),
      ]);
      return {...state,replacements,...(filings && {filings})};
    },
    project_place_set: (input, ctx) => filing.set(ctx.experimental_user.id, input),
    project_lead_set: async (input, ctx) => {
      const result=await leads.set(ctx.experimental_user.id,input);
      if(result.ok)void roles.refresh(input.projectId);
      return result;
    },
    pin_places_get: (_, ctx) => pinPlaces.get(ctx.experimental_user.id),
    pin_places_set: (input, ctx) => pinPlaces.set(ctx.experimental_user.id, input),
    ...assistants.handlers,
    ...registerChatTasks(bb),
    ...companionReads(bb.sdk),
    reply_status: input => replyStatus(bb.sdk, input),
    user_mcp_servers: ({ hostId }) => userMcpServers(bb.sdk, hostId),
    assistant_get: readAssistant,
    assistant_profiles: readProfiles,
    assistant_shortcut: updateShortcut,
    assistant_order: updateShortcut,
    assistant_set: writeAssistant,
    switch_protected: switches.protected,
    switches_get: switches.get,
    switch_check: switches.check,
    switch_set: switches.set,
    switch_preview: switches.preview,
    switch_replace: switches.replace,
    folders_get: () => folders.get(),
    folders_set: async ({ layout, baseRevision }) => {
      const result = await folders.save(layout, baseRevision);
      const sharing = briefs.sharing();
      return result.ok && Object.keys(sharing).length ? {...result,sharing} : result;
    },
    folders_history: () => folders.history(),
    folders_restore: ({ revision }) => folders.restore(revision),
    rowactions_get: async () => {
      return sanitizeRowActions(await bb.storage.kv.get<unknown>(ROW_ACTIONS_KEY));
    },
    rowactions_set: async ({ keys }) => {
      await bb.storage.kv.set(ROW_ACTIONS_KEY, keys);
      bb.realtime.publish(ROW_ACTIONS_CHANNEL, keys);
      return keys;
    },
    settings_set: async ({ folderLayout, phoneFolderLayout, folderNames, alphabeticalPins }) => {
      await settings.experimental_set({
        ...(folderLayout !== undefined ? { folderLayout: FOLDER_LAYOUT_LABELS[folderLayout] } : {}),
        ...(phoneFolderLayout !== undefined ? { phoneFolderLayout: PHONE_LAYOUT_LABELS[phoneFolderLayout] } : {}),
        ...(folderNames !== undefined ? { folderNames } : {}),
        ...(alphabeticalPins !== undefined ? { alphabeticalPins } : {}),
      });
      return null;
    },
    chaticons_get: () => readIcons(),
    chaticons_set: ({ threadId, icon }) => setIcon(threadId, icon),
    images_get: () => readImages(),
    images_set: ({ folderId, image }) => setImage(folderId, image),
    colors_get: () => readColors(COLORS_KEY),
    colors_set: ({ projectId, color }) =>
      pickColor({ key: COLORS_KEY, channel: COLORS_CHANNEL, max: MAX_PROJECT_COLORS }, projectId, color),
    thread_colors_get: () => readColors(THREAD_COLORS_KEY),
    thread_colors_set: ({ threadId, color }) =>
      pickColor({ key: THREAD_COLORS_KEY, channel: THREAD_COLORS_CHANNEL, max: MAX_THREAD_COLORS }, threadId, color),
  });
  // A settings event received during activation wins over the initial read.
  const preferences = bb.agents && settings.get().then(values => {
    claudeProjectGuide ??= values.claudeProjectGuide !== false;
    suggestViews ??= values.preferMcpViews === true;
    suggestPlans ??= values.suggestTaskPlans === true;
    offerMediaStudio ??= values.mediaStudioSkill === true;
  }).catch(() => { suggestViews ??= false; suggestPlans ??= false; offerMediaStudio ??= false; });
  return Promise.all([assistants.ready, callbacks.ready, preferences, briefs.ready, memory.ready,
    registerThreadContext(bb, chat => [roles.guidance(chat.projectId,chat.threadId), memory.instructions(chat.projectId), briefs.instructions(chat)].filter(Boolean).join("\n") || null)]).then(() => undefined);
}
