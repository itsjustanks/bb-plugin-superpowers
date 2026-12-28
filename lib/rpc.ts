// The backend contract: the colour picked per project, the folder layout, and
// the quick buttons on a row. All live in the plugin's key-value storage so
// every device sees them.
// Backend only: the frontend imports types from here, never values, so zod
// stays out of the app bundle.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { MAX_PLACES } from "./pin-places";
import { MAX_SWITCHES, threadIdPattern } from "./provider-sessions";

import { CHAT_ICONS_CHANNEL, MAX_CHAT_ICONS, isChatIcon } from "./chat-icons";
import { assistantDetails, assistantIcons, MAX_SHORTCUTS } from "./assistant";
import { replyRpc } from "./reply-status";
import { companionRpc } from "./companion-data";
import { leadRpc } from "./project-lead-contract";
import { taskRpc } from "./task-contract";
import { assistantRpc } from "./assistant-contract";
import { inboxRpc } from "./inbox-contract";
import { userMcpRpc } from "./user-mcp";
import { COLOR_IDS } from "./colors";
import { isFolderImage } from "./folder-images";
import { MAX_ROW_ACTIONS } from "./row-actions";
import {
  FOLDER_SINCE,
  FOLDER_STATUSES,
  MAX_ACTIVITY_HOURS,
  MAX_CUSTOM_FOLDERS,
  MAX_NAME,
  MAX_RULE_ITEMS,
  type FolderLayout,
} from "./folders";

export { CHAT_ICONS_CHANNEL, MAX_CHAT_ICONS };
export { COLORS_CHANNEL, THREAD_COLORS_CHANNEL } from "./colors";
export { FOLDERS_CHANNEL } from "./folders";
export { FOLDER_IMAGES_CHANNEL } from "./folder-images";
export const MAX_PROJECT_COLORS = 500;
export const MAX_THREAD_COLORS = 2000;
export { MAX_ROW_ACTIONS, ROW_ACTIONS_CHANNEL } from "./row-actions";

/** bb thread action keys, `<owner>/<id>`, in the order the row shows them. */
const rowActions = z.array(z.string().min(3).max(200)).max(MAX_ROW_ACTIONS);

const colorMap = z.record(z.string().min(1).max(200), z.enum(COLOR_IDS));

const chatIcon = z.string().max(60).refine(isChatIcon, "not a known icon");
const chatIconMap = z.record(z.string().min(1).max(200), chatIcon);
const chatIconState = z.object({ revision: z.number().int().min(0), icons: chatIconMap }).strict();

const folderImage = z.string().refine(isFolderImage, "not a small PNG, WebP or JPEG data URL");
const imageMap = z.record(z.string().min(1).max(250), folderImage);

const ids = z.array(z.string().min(1).max(200)).max(MAX_RULE_ITEMS);

const ruleSchema = z
  .object({
    statuses: z.array(z.enum(FOLDER_STATUSES)).max(FOLDER_STATUSES.length),
    projects: ids,
    sections: ids,
    providers: ids,
    text: z.string().max(200),
    waitingMinutes: z
      .number()
      .int()
      .min(0)
      .max(60 * 24 * 30),
    since: z.union([z.enum(FOLDER_SINCE), z.number().int().min(1).max(MAX_ACTIVITY_HOURS)]),
    chats: ids,
    excludeRead: z.boolean(),
    excludeProjects: ids,
    excludeChats: ids,
  })
  .strict();

const entrySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]{1,40}$/),
    kind: z.enum(["all", "attention", "archive", "projects", "sections", "custom"]),
    name: z.string().max(MAX_NAME).nullable(),
    icon: z.string().max(60).nullable(),
    color: z.enum(COLOR_IDS).nullable(),
    hidden: z.boolean(),
    rule: ruleSchema.nullable(),
  })
  .strict();

const layoutSchema = z
  .object({ version: z.literal(1), entries: z.array(entrySchema).max(MAX_CUSTOM_FOLDERS + 5) })
  .strict() satisfies z.ZodType<FolderLayout>;

const folderState = z.object({ layout: layoutSchema.nullable(), revision: z.number().int().min(0) }).strict();

const threadId = z.string().regex(threadIdPattern);
const pair = z.object({ from: threadId, to: threadId }).strict();
const switchSchema = pair.extend({ separate: z.boolean() });
const replacementKey = z.string().regex(/^[a-f0-9]{64}$/);
export const switchesSchema = z.object({
  revision: z.number().int().nonnegative(),
  links: z.array(switchSchema.extend({ replaced: z.literal(true).optional() })).max(MAX_SWITCHES),
}).strict();

const sidebarId = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
export const pinPlaceState = z.object({
  revision: z.number().int().nonnegative(),
  places: z.array(z.object({
    id: sidebarId, pinnedAt: z.number().int().nonnegative().nullable(), index: z.number().int().nonnegative(),
  }).strict()).max(MAX_PLACES).refine(rows => new Set(rows.map(row => row.id)).size === rows.length),
}).strict();
const assistantProfile = z.object({
  name: z.string().trim().max(64).regex(/^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]*$/),
  color: z.enum(COLOR_IDS).nullable(),
  icon: z.enum(assistantIcons),
  detail: z.enum(assistantDetails),
  everywhere: z.boolean(),
  split: z.boolean(),
}).strict();
export const assistantState = z.object({
  threadId: sidebarId, revision: z.number().int().nonnegative(), profile: assistantProfile,
}).strict();

export const rpcContract = defineRpcContract({
  pin_places_get: { input: z.null(), output: pinPlaceState },
  pin_places_set: { input: pinPlaceState, output: pinPlaceState.extend({ ok: z.boolean() }) },
  ...assistantRpc,
  ...leadRpc,
  ...taskRpc,
  ...companionRpc,
  ...replyRpc,
  ...userMcpRpc,
  ...inboxRpc,
  assistant_get: { input: z.object({ threadId: sidebarId }).strict(), output: assistantState },
  assistant_profiles: { input: z.null(), output: z.array(assistantState).max(MAX_SHORTCUTS) },
  assistant_order: {
    input: z.object({
      expected: z.array(sidebarId).min(2).max(MAX_SHORTCUTS),
      order: z.array(sidebarId).min(2).max(MAX_SHORTCUTS),
    }).strict(),
    output: z.array(sidebarId).max(MAX_SHORTCUTS),
  },
  assistant_shortcut: {
    input: z.object({ threadId: sidebarId, expected: z.array(sidebarId).max(MAX_SHORTCUTS), add: z.boolean() }).strict(),
    output: z.array(sidebarId).max(MAX_SHORTCUTS),
  },
  assistant_set: { input: assistantState, output: assistantState },
  switch_protected: { input: z.object({ threadId: sidebarId }).strict(), output: z.boolean() },
  switches_get: { input: z.null(), output: switchesSchema },
  switch_check: { input: z.object({ threadId }).strict(), output: z.object({linked: z.boolean()}).strict() },
  switch_set: { input: switchSchema, output: switchesSchema },
  switch_preview: {
    input: pair,
    output: z.object({
      key: replacementKey, title: z.string(), earlierTitle: z.string(), currentTitle: z.string().nullable(),
      pinned: z.boolean(), currentPinned: z.boolean(),
    }).strict(),
  },
  switch_replace: {
    input: z.discriminatedUnion("mode", [
      pair.extend({mode: z.literal("confirmed"), key: replacementKey}),
      pair.extend({
        mode: z.literal("automatic"), providerId: z.string().min(1).max(128),
        arrivalTitle: z.string().max(512).nullable(),
      }),
    ]),
    output: switchesSchema,
  },
  colors_get: { input: z.null(), output: colorMap },
  colors_set: {
    input: z.object({ projectId: z.string().min(1).max(200), color: z.enum(COLOR_IDS).nullable() }).strict(),
    output: colorMap,
  },
  /** The colour picked for a thread, by thread id; its sub-threads show it too. */
  thread_colors_get: { input: z.null(), output: colorMap },
  /** Null goes back to the project's colour. */
  thread_colors_set: {
    input: z.object({ threadId: z.string().min(1).max(200), color: z.enum(COLOR_IDS).nullable() }).strict(),
    output: colorMap,
  },
  /** The icon picked by hand for a chat, by thread id; chats without one get theirs from the title. */
  chaticons_get: { input: z.null(), output: chatIconState },
  /** Null goes back to the icon from the title. */
  chaticons_set: {
    input: z.object({ threadId: z.string().min(1).max(200), icon: chatIcon.nullable() }).strict(),
    output: chatIconState,
  },
  /** A null layout: not arranged yet, so the list derives the folders from the settings. */
  folders_get: { input: z.null(), output: folderState },
  /**
   * Saves a layout made on `baseRevision`; null goes back to the derived
   * folders. A save made on an older revision is refused (`ok: false`) with
   * the current layout, so a stale device cannot undo newer folders.
   */
  folders_set: {
    input: z.object({ layout: layoutSchema.nullable(), baseRevision: z.number().int().min(0) }).strict(),
    output: folderState.extend({ ok: z.boolean(), sharing: z.record(z.string(), z.string().uuid()).optional() }),
  },
  /** The layouts recent saves replaced, newest first. */
  folders_history: {
    input: z.null(),
    output: z.array(
      z.object({ revision: z.number().int(), replacedAt: z.number(), layout: layoutSchema.nullable() }).strict(),
    ),
  },
  /** Experimental: the picture shown instead of a folder's icon, by folder id. */
  images_get: { input: z.null(), output: imageMap },
  /** Null removes the folder's picture. */
  images_set: {
    input: z.object({ folderId: z.string().min(1).max(250), image: folderImage.nullable() }).strict(),
    output: imageMap,
  },
  /** Settings the folder editor changes in place, so they need no trip to bb's plugin page. */
  settings_set: {
    input: z
      .object({
        folderLayout: z.enum(["tabs", "rail"]),
        phoneFolderLayout: z.enum(["tabs", "same"]),
        folderNames: z.boolean(),
        alphabeticalPins: z.boolean(),
      })
      .partial()
      .strict(),
    output: z.null(),
  },
  rowactions_get: { input: z.null(), output: rowActions },
  rowactions_set: { input: z.object({ keys: rowActions }).strict(), output: rowActions },
  /** Makes a layout from history current again; null when it is no longer kept. */
  folders_restore: { input: z.object({ revision: z.number().int().min(0) }).strict(), output: folderState.nullable() },
});

export type ProjectColorMap = z.infer<typeof colorMap>;
