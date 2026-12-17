import { z } from "zod";

export const PLAN_LIMIT = 48;
export const LINK_PAGE = 16;
export const PLAN_CHANNEL = "chat-plan-changed";

const id = z.string().regex(/^[\w-]{1,160}$/);
export const taskTarget = z.object({ threadId: id, projectId: id }).strict();
export type TaskTarget = z.infer<typeof taskTarget>;
export const taskStatus = z.enum(["backlog", "todo", "in_progress", "in_review", "done", "canceled"]);
const plan = taskTarget.extend({
  source: z.enum(["provider", "reported"]).nullable(),
  live: z.boolean(),
  total: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  steps: z.array(z.object({
    status: z.enum(["pending", "active", "completed", "failed", "blocked"]),
    text: z.string().min(1).max(240),
  }).strict()).max(PLAN_LIMIT),
});
const page = z.object({
  board: id,
  cursor: z.string().min(1).max(2048).optional(),
}).strict();
const linked = taskTarget.extend({
  rows: z.array(z.object({
    id, key: z.string().max(100), title: z.string().max(240), status: taskStatus,
  }).strict()).max(LINK_PAGE),
  next: page.nullable(),
});
export const taskRpc = {
  chat_plan: { input: taskTarget, output: plan },
  linked_tasks: { input: taskTarget.extend({ page: page.optional() }), output: linked },
};
export type ChatPlan = z.infer<typeof plan>;
export type TaskPage = z.infer<typeof linked>;
export type LinkedQuery = z.infer<typeof taskRpc.linked_tasks.input>;
