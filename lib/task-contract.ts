import { z } from "zod";

export const PLAN_LIMIT = 48;
export const LINK_PAGE = 16;
export const PLAN_CHANNEL = "chat-plan-changed";
export const LINKS_CHANNEL = "chat-tasks-changed";

const id = z.string().regex(/^[\w-]{1,160}$/);
export const taskTarget = z.object({ threadId: id, projectId: id }).strict();
export type TaskTarget = z.infer<typeof taskTarget>;
export const taskStatus = z.enum(["backlog", "todo", "in_progress", "in_review", "done", "canceled"]);
const reference = z.string().regex(/^[a-f0-9]{32}-[a-f0-9]{32}$/);
const stepStatus = z.enum(["pending", "active", "completed", "failed", "blocked"]);
export const trackedStep = z.object({
  ref: reference, board: id, taskId: id.optional(),
  state: z.enum(["creating", "created", "linked"]),
}).strict();
export type TrackedStep = z.infer<typeof trackedStep>;
const plan = taskTarget.extend({
  source: z.enum(["provider", "reported"]).nullable(),
  live: z.boolean(),
  total: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  steps: z.array(z.object({
    status: stepStatus,
    text: z.string().min(1).max(240),
    ref: reference.optional(),
    tracking: trackedStep.optional(),
  }).strict()).max(PLAN_LIMIT),
});
const page = z.object({
  board: id,
  cursor: z.string().min(1).max(2048).optional(),
}).strict();
const taskRow = z.object({
  id, key: z.string().max(100), title: z.string().max(240), status: taskStatus,
  working: z.boolean().optional(),
}).strict();
export type TaskRow = z.infer<typeof taskRow>;
const linked = taskTarget.extend({
  unavailable: z.literal("off").optional(),
  boards: z.array(z.object({ id, name: z.string().max(240) }).strict()).optional(),
  rows: z.array(taskRow).max(LINK_PAGE),
  next: page.nullable(),
});
const save = taskTarget.extend({
  board: id, ref: reference, status: stepStatus, live: z.boolean(),
});
const lookup = taskTarget.extend({ ref: reference });
export type LookupStep = z.infer<typeof lookup>;
const result = z.discriminatedUnion("status", [
  z.object({ status: z.enum(["linked", "unattached"]), task: taskRow }),
  z.object({ status: z.enum(["unconfirmed", "unavailable", "changed", "detached", "rejected"]) }),
]);
export type SaveStep = z.infer<typeof save>;
export type SaveResult = z.infer<typeof result>;
export const taskRpc = {
  chat_plan: { input: taskTarget, output: plan },
  linked_tasks: { input: taskTarget.extend({ page: page.optional() }), output: linked },
  tracked_task: { input: lookup, output: lookup.extend({ task: taskRow.nullable() }) },
  save_plan_step: { input: save, output: result },
};
export type ChatPlan = z.infer<typeof plan>;
export type TaskPage = z.infer<typeof linked>;
export type LinkedQuery = z.infer<typeof taskRpc.linked_tasks.input>;
