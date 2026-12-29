import { z } from "zod";
import { routeName } from "./assistant-contract";

export const PROJECT_SOURCES = "/project-sources";
export const MCP_GATEWAY = "bb--mcp-gateway";

const id = z.string().regex(/^[\w-]{1,160}$/);
const scope = z.strictObject({ projectId: id, threadId: id.nullable() });
const override = z.enum(["off", "on"]).nullable();
export const sourceRequest = z.discriminatedUnion("action", [
  scope.extend({ action: z.literal("context") }),
  scope.extend({ action: z.literal("chat-mcp"), threadId: id }),
]);
export type SourceRequest = z.infer<typeof sourceRequest>;

const pluginStatus = z.enum(["active", "off", "unavailable", "unknown"]);
export const sourceSummary = scope.extend({
  chat: z.enum(["top-level", "child-or-fork"]).nullable(),
  guide: pluginStatus,
  customInstructions: pluginStatus,
  memory: pluginStatus,
  // Snapshot of the active instruction cache, never a memory or prompt body.
  orchestrator: z.boolean().optional(),
  claudeGuide: z.boolean().optional(),
  offersAgreements: z.boolean().optional(),
});
export const chatMcp = scope.extend({
  threadId: id,
  available: z.boolean(),
  partial: z.boolean(),
  rows: z.array(z.strictObject({
    name: routeName,
    definition: z.enum(["user", "project"]),
    enabled: z.boolean(),
    override,
    on: z.boolean(),
  })).max(80),
});

export async function readProjectSources(input: Extract<SourceRequest, { action: "context" }>, signal: AbortSignal):
  Promise<z.infer<typeof sourceSummary>>;
export async function readProjectSources(input: Extract<SourceRequest, { action: "chat-mcp" }>, signal: AbortSignal):
  Promise<z.infer<typeof chatMcp>>;
export async function readProjectSources(input: SourceRequest, signal: AbortSignal) {
  const response = await fetch("/api/v1/plugins/superpowers/http" + PROJECT_SOURCES, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  if (!response.ok) throw new Error("Couldn’t check this scope.");
  const body = await response.json();
  const result = (input.action === "context" ? sourceSummary : chatMcp).parse(body);
  signal.throwIfAborted();
  if (result.projectId !== input.projectId || result.threadId !== input.threadId) throw new Error("Scope changed.");
  return result;
}
