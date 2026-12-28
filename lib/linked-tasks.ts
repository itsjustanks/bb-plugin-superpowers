import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { LINK_PAGE, taskStatus, type LinkedQuery, type TaskPage, type TaskRow } from "./task-contract";

type Sdk = BbPluginApi["sdk"];
const projects = z.object({ projects: z.array(z.object({
  id: z.string(), name: z.string().optional(), linkedBbProjectId: z.string().nullable(),
})) });
export const nativeTask = z.object({
  id: z.string().regex(/^[\w-]{1,160}$/), projectId: z.string(), key: z.string().max(100),
  title: z.string(), status: taskStatus,
});
const list = z.object({
  tasks: z.array(nativeTask).max(LINK_PAGE),
  nextCursor: z.string().nullable(),
});
const bindings = z.object({ taskThreads: z.array(z.object({
  taskId: z.string(), threadId: z.string(), liveStatus: z.string().optional(),
})) });

export function taskCall<T>(sdk: Sdk, method: string, input: Record<string, string | number>, outputSchema: z.ZodType<T>) {
  return sdk.plugins.callRpc({ pluginId: "tasks", method, input, outputSchema });
}

export function shortLabel(value: string) {
  return value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\s]+/g, " ").trim().slice(0, 240);
}

export async function taskBoards(sdk: Sdk, projectId: string) {
  const { projects: all } = await taskCall(sdk, "listProjects", {}, projects);
  return all.filter(p => p.linkedBbProjectId === projectId)
    .map(p => ({ id: p.id, name: shortLabel(p.name || p.id) }))
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function publicTask(task: z.infer<typeof nativeTask>): TaskRow {
  return { id: task.id, key: task.key, title: shortLabel(task.title), status: task.status };
}

export async function linkedRow(sdk: Sdk, task: z.infer<typeof nativeTask>, threadId: string) {
  const { taskThreads } = await taskCall(sdk, "listTaskThreads", { taskId: task.id }, bindings);
  const link = taskThreads.find(b => b.threadId === threadId && b.taskId === task.id);
  if (!link) return null;
  const row = publicTask(task);
  if (link.liveStatus === "starting" || link.liveStatus === "working") row.working = true;
  return row;
}

export async function listBoard(sdk: Sdk, board:string, cursor?:string) {
  const { tasks, nextCursor } = await taskCall(sdk, "listTasks", {
    projectId: board, limit: LINK_PAGE, ...(cursor ? { cursor } : {}),
  }, list);
  if (nextCursor && nextCursor === cursor) throw Error("Invalid cursor");
  return { tasks, nextCursor };
}

// Tasks 0.1 exposes attachments by task only. Keep this join on the server,
// page even when none match, and never send descriptions or other chats to a pane.
export async function linkedTasks(sdk: Sdk, input: LinkedQuery): Promise<TaskPage> {
  const { threadId, projectId, page } = input;
  const boards = await taskBoards(sdk, projectId);
  const index = page ? boards.findIndex(b => b.id === page.board) : 0;
  if (index < 0) throw Error("Project link changed");
  const board = boards[index]?.id;
  const result: TaskPage = { threadId, projectId, boards, rows: [], next: null };
  if (!board) return result;
  const { tasks, nextCursor } = await listBoard(sdk, board, page?.cursor);
  const nextBoard = boards[index + 1]?.id;
  result.next = nextCursor ? { board, cursor: nextCursor } : nextBoard ? { board: nextBoard } : null;
  const candidates = tasks.filter(t => t.projectId === board);
  for (let i = 0; i < candidates.length; i += 2) {
    const linked = await Promise.all(candidates.slice(i, i + 2).map(task => linkedRow(sdk, task, threadId)));
    for (const row of linked) if (row) result.rows.push(row);
  }
  return result;
}
