import { z } from "zod";
import { MAX_SHORTCUTS } from "./assistant";
import {
  APP_MODES, DIRECTORY_SCOPES, EXTRA_LIMIT, MAX_APPS, MAX_LINKS, NOTES_LIMIT, PURPOSE_LIMIT,
  ROLES, SOURCES, routeKey,
} from "./assistant-rules";

const id = z.string().regex(/^[\w-]{1,160}$/);
const field = (max: number) => z.string().max(max).regex(/^[^\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]*$/u);
// Only a short route label may cross to the app or be saved as a preference.
// Never copy URLs, arguments, tokens, headers or filesystem locations.
export const routeName = z.string().trim().min(1).max(64)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}_. -]*$/u)
  .refine(s => !/^(?:sk[-_]|ck_|gh[pousr]_|github_pat_|xox[baprs]-|eyJ[A-Za-z0-9_-]{5})/i.test(s));
const route = z.object({ source: z.enum(SOURCES), name: routeName }).strict();
const target = z.object({ threadId: id }).strict();

export const TEAM_LINKS = "/bot-team-links";
export const teamLinks = z.array(target.extend({links:z.array(id).max(MAX_LINKS)}).strict()).max(MAX_SHORTCUTS);

export const savedRules = target.extend({
  revision: z.number().int().nonnegative(),
  rules: z.object({
    enabled: z.boolean(), role: z.enum(ROLES),
    purpose: field(PURPOSE_LIMIT), extra: field(EXTRA_LIMIT), notes: field(NOTES_LIMIT),
    directory: z.enum(DIRECTORY_SCOPES).default("selected"),
    checkThreads: z.boolean(), selfRecap: z.boolean(), conserveSpace: z.boolean(), handoff: z.boolean(),
    focusReplies: z.boolean().default(false), visualReplies: z.boolean().default(false),
    links: z.array(id).max(MAX_LINKS).refine(ids => new Set(ids).size === ids.length),
    apps: z.array(route.extend({ mode: z.enum(APP_MODES) })).max(MAX_APPS)
      .refine(rows => new Set(rows.map(routeKey)).size === rows.length),
  }).strict(),
}).refine(v => !v.rules.links.includes(v.threadId));

export const appList = z.object({
  threadId: id,
  gateway: z.boolean(),
  provider: z.enum(["ok", "unavailable", "unsupported", "partial"]),
  truncated: z.boolean(),
  apps: z.array(route.extend({ on: z.boolean().nullable() })).max(80),
}).strict();
const snippet = z.object({
  id, title: z.string().max(90), provider: id, status: z.string().max(40),
  summary: z.string().max(NOTES_LIMIT).nullable(), generatedAt: z.number().nullable(),
}).strict();

export const assistantRpc = {
  assistant_rules_get: { input: target, output: savedRules },
  assistant_rules_set: { input: savedRules, output: savedRules },
  assistant_roster: { input: z.null(), output: z.array(target.extend({ role: z.enum(ROLES) })) },
  assistant_apps: { input: target, output: appList },
  assistant_recap: { input: target.extend({ sourceId: id }), output: snippet },
};
export type AppList = z.infer<typeof appList>;
export type Snapshot = z.infer<typeof snippet>;
