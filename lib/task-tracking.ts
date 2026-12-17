import { createHash } from "node:crypto";
import type { BbPluginApi, ExperimentalPluginRpcHandlerContext } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { linkedRow, nativeTask, publicTask, taskBoards, taskCall } from "./linked-tasks";
import {
  LINKS_CHANNEL, trackedStep, type ChatPlan, type LookupStep, type SaveResult, type SaveStep,
  type TaskTarget, type TrackedStep,
} from "./task-contract";

type Step = ChatPlan["steps"][number];
const fingerprint = (...values: unknown[]) => createHash("sha256")
  .update(JSON.stringify(values)).digest("hex").slice(0, 32);
// Only the first half changes when the same step is repeated in a later turn.
const identity = (ref: string) => ref.slice(33);

// Identify an occurrence before sorting the visible list. A status change or
// another step moving to the top must not create a second ticket.
export function identifySteps(target: TaskTarget, turn: string, steps: Step[]) {
  const plan = fingerprint(target.projectId, target.threadId, turn);
  const counts = new Map<string, number>();
  return steps.map(({ text, status }) => {
    const n = counts.get(text) ?? 0;
    counts.set(text, n + 1);
    return { text, status, ref: plan + "-" + fingerprint(target.projectId, target.threadId, text, n) };
  });
}

const limit = 128;
const receipts = z.array(trackedStep).max(limit);
const created = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), task: nativeTask }),
  z.object({ ok: z.literal(false) }),
]);
const get = z.object({ task: nativeTask.nullable() });
const attached = z.object({ threadId: z.string() });

export function taskTracking(bb: BbPluginApi, read: (target: TaskTarget) => Promise<ChatPlan>,
  verify: (target: TaskTarget) => Promise<unknown>) {
  const { sdk, storage: { kv } } = bb;
  const key = (threadId: string) => "tracked-steps:" + threadId;
  const locks = new Map<string, Promise<unknown>>();
  async function serial<T>(id: string, work: () => Promise<T>) {
    const operation = (locks.get(id) ?? Promise.resolve()).then(work, work);
    locks.set(id, operation);
    try { return await operation; }
    finally { if (locks.get(id) === operation) locks.delete(id); }
  }

  async function previous(threadId: string) {
    const saved = await kv.get(key(threadId));
    return saved === undefined ? [] : receipts.parse(saved);
  }
  async function annotate(plan: ChatPlan) {
    const saved = new Map((await previous(plan.threadId)).map(row => [identity(row.ref), row]));
    for (const step of plan.steps) {
      const row = step.ref && saved.get(identity(step.ref));
      if (row) step.tracking = row;
    }
    return plan;
  }

  // A saved task can be beyond the first page of its board. Only resolve
  // a visible step with a durable receipt. Task keys can change on a move.
  async function lookup(input: LookupStep) {
    const { threadId, projectId, ref } = input;
    const target = { threadId, projectId };
    const plan = await read(target);
    const saved = plan.steps.find(s => s.ref === ref)?.tracking;
    if (saved?.state !== "linked" || !saved.taskId ||
        !(await taskBoards(sdk, projectId)).some(b => b.id === saved.board)) return null;
    const { task } = await taskCall(sdk, "getTask", { taskId: saved.taskId }, get);
    if (!task || task.id !== saved.taskId || task.projectId !== saved.board) return null;
    const row = await linkedRow(sdk, task, threadId);
    await verify(target);
    return row;
  }

  // Keep a bounded history of receipts per chat without plan text. Never
  // evict a pending create or any receipt from the current turn.
  async function save(input: SaveStep, signal: AbortSignal): Promise<SaveResult> {
    const { threadId, projectId, ref, board } = input;
    const target = { threadId, projectId };
    const boardExists = async () => (await taskBoards(sdk, projectId)).some(b => b.id === board);
    if (!await boardExists()) return { status: "changed" };
    const plan = await read(target);
    const step = plan.steps.find(s => s.ref === ref);
    if (!step || step.status !== input.status || plan.live !== input.live) return { status: "changed" };
    const prior = step.tracking;
    if (prior && prior.board !== board) return { status: "changed" };
    if (prior?.state === "creating") return { status: "unconfirmed" };
    const others = (await previous(threadId)).filter(r => identity(r.ref) !== identity(ref));
    if (others.length >= limit) {
      const old = others.findIndex(r => r.state === "linked" && r.ref.slice(0, 32) !== ref.slice(0, 32));
      if (old < 0) return { status: "unavailable" };
      others.splice(old, 1);
    }
    const record = (entry: TrackedStep) => kv.set(key(threadId), [...others, entry]);
    let taskId = prior?.taskId;
    if (!prior) {
      if (signal.aborted) return { status: "unavailable" };
      const status = step.status === "completed" ? "done" :
        plan.live && step.status === "active" ? "in_progress" : "todo";
      await record({ ref, board, state: "creating" });
      if (signal.aborted) {
        await kv.set(key(threadId), others);
        return { status: "unavailable" };
      }
      try {
        const result = await taskCall(sdk, "createTask", { projectId: board, title: step.text, status }, created);
        if (!result.ok) {
          await kv.set(key(threadId), others);
          return { status: "rejected" };
        }
        if (result.task.projectId !== board || result.task.title !== step.text) return { status: "unconfirmed" };
        taskId = result.task.id;
        await record({ ref, board, state: "created", taskId });
      } catch { return { status: "unconfirmed" }; }
    }
    if (!taskId) return { status: "unconfirmed" };
    const { task } = await taskCall(sdk, "getTask", { taskId }, get);
    if (!task || task.id !== taskId || task.projectId !== board || !await boardExists())
      return { status: "detached" };
    await verify(target);
    let row = await linkedRow(sdk, task, threadId);
    let confirmed = prior?.state === "linked";
    async function confirmLink() {
      if (confirmed) return;
      await record({ ref, board, taskId, state: "linked" });
      confirmed = true;
      bb.realtime.publish(LINKS_CHANNEL, target);
    }
    if (!row) {
      // Never undo a deliberate detach. Retry only the missing second half.
      if (confirmed) return { status: "detached" };
      if (!signal.aborted) {
        const link = await taskCall(sdk, "taskThreadsAttach", { taskId, threadId }, attached).catch(() => null);
        // Record a positive acknowledgement before any fallible follow-up read.
        if (link?.threadId === threadId) await confirmLink();
        row = await linkedRow(sdk, task, threadId);
      }
    }
    if (row) await confirmLink();
    await verify(target);
    if (!row && confirmed) return { status: "detached" };
    if (!row) return { status: "unattached", task: publicTask(task) };
    return { status: "linked", task: row };
  }

  return {
    annotate,
    forget: (id: string) => serial(id, () => kv.delete(key(id))),
    async tracked_task(input: LookupStep) {
      try { return { ...input, task: await lookup(input) }; }
      catch { throw Error("Couldn’t check the saved task."); }
    },
    async save_plan_step(input: SaveStep, ctx: ExperimentalPluginRpcHandlerContext): Promise<SaveResult> {
      if (ctx.experimental_caller.kind !== "client") return { status: "unavailable" };
      try { return await serial(input.threadId, () => save(input, ctx.experimental_signal)); }
      catch { return { status: "unavailable" }; }
    },
  };
}
