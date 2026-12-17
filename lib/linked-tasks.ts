import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { LINK_PAGE, taskStatus, type LinkedQuery, type TaskPage } from "./task-contract";

const projects = z.object({ projects: z.array(z.object({
  id: z.string(), linkedBbProjectId: z.string().nullable(),
})) });
const list = z.object({
  tasks: z.array(z.object({
    id: z.string(), projectId: z.string(), key: z.string(), title: z.string(), status: taskStatus,
  })).max(LINK_PAGE),
  nextCursor: z.string().nullable(),
});
const bindings = z.object({ taskThreads: z.array(z.object({ taskId: z.string(), threadId: z.string() })) });

export function shortLabel(value: string) {
  return value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\s]+/g, " ").trim().slice(0, 240);
}

// Tasks 0.1 exposes attachments by task only. Keep this join on the server,
// page even when none match, and never send descriptions or other chats to a pane.
export async function linkedTasks(sdk: BbPluginApi["sdk"], input: LinkedQuery): Promise<TaskPage> {
  const { threadId, projectId, page } = input;
  const call = <T>(method: string, input: Record<string, string | number>, outputSchema: z.ZodType<T>) =>
    sdk.plugins.callRpc({ pluginId: "tasks", method, input, outputSchema });
  const { projects: all } = await call("listProjects", {}, projects);
  const boards = all.filter(p => p.linkedBbProjectId === projectId).map(p => p.id).sort();
  const index = page ? boards.indexOf(page.board) : 0;
  if (index < 0) throw Error("Project link changed");
  const board = boards[index];
  const result: TaskPage = { threadId, projectId, rows: [], next: null };
  if (!board) return result;
  const { tasks, nextCursor } = await call("listTasks", {
    projectId: board, limit: LINK_PAGE, ...(page?.cursor ? { cursor: page.cursor } : {}),
  }, list);
  if (nextCursor && nextCursor === page?.cursor) throw Error("Invalid cursor");
  const nextBoard = boards[index + 1];
  result.next = nextCursor ? { board, cursor: nextCursor } : nextBoard ? { board: nextBoard } : null;
  const candidates = tasks.filter(t => t.projectId === board);
  for (let i = 0; i < candidates.length; i += 2) {
    const linked = await Promise.all(candidates.slice(i, i + 2).map(async task => {
      const { taskThreads } = await call("listTaskThreads", { taskId: task.id }, bindings);
      if (!taskThreads.some(b => b.threadId === threadId && b.taskId === task.id)) return null;
      return { id: task.id, key: task.key, title: shortLabel(task.title), status: task.status };
    }));
    for (const row of linked) if (row) result.rows.push(row);
  }
  return result;
}
