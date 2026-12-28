import { latestStart } from "./turn-events";
import { requestBrowserReview } from "./browser-approval";
import { browserStatus } from "./browser-desk";
import { reviewUsage } from "./browser-review";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { visibleThreads } from "./assistant-context";
import { linkedTasks, shortLabel } from "./linked-tasks";
import { identifySteps, taskTracking } from "./task-tracking";
import {
  PLAN_CHANNEL, PLAN_LIMIT, taskTarget, type ChatPlan, type LinkedQuery, type TaskTarget,
} from "./task-contract";

type Sdk = BbPluginApi["sdk"];
type Step = ChatPlan["steps"][number];
type Marker = { turn: string; project: string } & (
  | { source: "provider"; seq: number }
  | { source: "reported"; steps: Step[] }
);

async function chat(sdk: Sdk, target: TaskTarget) {
  const row = (await visibleThreads(sdk, [target.threadId], "chat")).get(target.threadId);
  if (!row || row.projectId !== target.projectId) throw Error("Chat unavailable.");
  return row;
}

async function latestTurn(sdk: Sdk, threadId: string) {
  return (await latestStart(sdk, threadId))?.turnId;
}

// Head state is indexed and cheap, but BB maps failed steps to completed.
// Resolve only the exact plan event and check its owner and turn. No transcript
// scans, message bodies, or inference from commands and assistant prose.
async function providerSteps(sdk: Sdk, threadId: string, turn: string, seq: number) {
  const [event] = await sdk.threads.events.list({
    threadId, afterSeq: seq - 1, beforeSeq: seq + 1,
    types: ["item/completed", "turn/plan/updated"], limit: 1,
  });
  if (event?.threadId !== threadId || event.seq !== seq || event.scope.kind !== "turn" ||
      event.scope.turnId !== turn) return null;
  const steps = event.type === "turn/plan/updated" ? event.data.plan :
    event.type === "item/completed" && event.data.item.type === "planSteps" &&
    !event.data.item.parentToolCallId ? event.data.item.steps : null;
  return steps?.map(({ step, status }) => ({ text: shortLabel(step), status: status ?? "pending" }))
    .filter(s => s.text) ?? null;
}

const states = { todo: "pending", doing: "active", done: "completed", blocked: "blocked" } as const;
const order = { active: 0, failed: 1, blocked: 1, pending: 2, completed: 3 };
function present(base: ChatPlan, source: "provider" | "reported", steps: Step[]): ChatPlan {
  // A long list should never push the step in progress beyond the cutoff.
  return { ...base, source, total: steps.length,
    completed: steps.filter(step => step.status === "completed").length,
    steps: [...steps].sort((a, b) => order[a.status] - order[b.status]).slice(0, PLAN_LIMIT) };
}
function parseSteps(args: readonly string[]): Step[] | null {
  if (!args.length || args.length > PLAN_LIMIT) return null;
  const steps: Step[] = [];
  for (const arg of args) {
    const match = /^(todo|doing|done|blocked) (.+)$/.exec(arg);
    if (!match || match[2]!.length > 240) return null;
    const text = shortLabel(match[2]!);
    if (!text) return null;
    steps.push({ status: states[match[1] as keyof typeof states], text });
  }
  return steps;
}

export function registerChatTasks(bb: BbPluginApi) {
  const sdk = bb.sdk;
  // Native cursors and reported plans stay in memory. Only an explicit
  // save copies a single step's title to a board.
  const recent = new Map<string, Marker>();
  function remember(id: string, marker: Marker) {
    recent.delete(id);
    recent.set(id, marker);
    if (recent.size > 128) recent.delete(recent.keys().next().value!);
  }
  const tracking = taskTracking(bb, chat_plan, target => chat(sdk, target));
  bb.events?.on("thread.deleted", async ({ thread }) => {
    recent.delete(thread.id);
    await tracking.forget(thread.id);
  });

  const usage = 'bb superpowers plan "done Inspect" "doing Implement" "todo Verify"';
  bb.cli?.register({
    name: "superpowers", summary: "Share task progress, check browsers and review a browser step",
    commands: [{ name: "plan", usage,
      summary: 'Replace the current turn’s checklist. Prefix steps with todo, doing, blocked or done.' },
      {name:"browser-status", usage:"bb superpowers browser-status",
        summary:"Check browser options for this chat without opening a page."},
      {name:"review-browser", usage:reviewUsage,
        summary:"Show one proposed click or public text entry. Never pass credentials or personal text."}],
    async run(argv, ctx) {
      if (argv[0] === "review-browser") return requestBrowserReview(bb,argv.slice(1),ctx);
      const { threadId, projectId, signal } = ctx;
      const target = taskTarget.safeParse({ threadId, projectId });
      if (argv[0] === "browser-status") {
        if (argv.length !== 1 || !target.success || !threadId || !projectId)
          return {exitCode:1,stderr:"Run bb superpowers browser-status inside a BB chat."};
        return browserStatus(sdk,threadId,projectId,signal);
      }
      const steps = parseSteps(argv.slice(1));
      if (argv[0] !== "plan" || !steps) return { exitCode: 1, stderr: "Usage: " + usage };
      const unavailable = { exitCode: 1, stderr: "Run inside an active BB chat." };
      if (!target.success || !threadId || !projectId || signal?.aborted) return unavailable;
      try {
        const row = await chat(sdk, target.data);
        if (row.status !== "active") return unavailable;
        const turn = await latestTurn(sdk, threadId);
        if (!turn || signal?.aborted) return unavailable;
        const head = await sdk.threads.experimental_headState({ threadId });
        const seq = head.pendingTodos?.sourceSeq;
        if (seq !== undefined && (await providerSteps(sdk, threadId, turn, seq))?.length)
          return { exitCode: 1, stderr: "This turn already has a provider plan. Update that plan instead." };
        if ((await chat(sdk, target.data)).status !== "active" ||
            await latestTurn(sdk, threadId) !== turn || signal?.aborted) return unavailable;
        remember(threadId, { project: projectId, turn, source: "reported", steps });
        bb.realtime.publish(PLAN_CHANNEL, { threadId });
        const hint = row.parentThreadId ? " See Tasks → This chat." : "";
        return { exitCode: 0, stdout: "Updated " + steps.length + (steps.length === 1 ? " step." : " steps.") + hint };
      } catch { return unavailable; }
    },
  });

  async function chat_plan(input: TaskTarget): Promise<ChatPlan> {
    const { threadId, projectId } = input;
    const row = await chat(sdk, input);
    const live = row.status === "active";
    const empty: ChatPlan = { ...input, live, total: 0, completed: 0, steps: [], source: null };
    const last = recent.get(threadId);
    if (!live && !last) return empty;
    const head = live ? (await sdk.threads.experimental_headState({ threadId })).pendingTodos : null;
    if (!head && (!last || (live && last.source === "provider"))) return empty;
    const turn = await latestTurn(sdk, threadId);
    if (!turn) return empty;
    const saved = last?.turn === turn && last.project === projectId ? last : undefined;
    const seq = head?.sourceSeq ?? (saved?.source === "provider" ? saved.seq : undefined);
    const native = seq === undefined ? null : await providerSteps(sdk, threadId, turn, seq);
    const current = await chat(sdk, input);
    if (current.status !== row.status || (await latestTurn(sdk, threadId)) !== turn) return empty;
    if (native?.length && seq !== undefined) {
      remember(threadId, { project: projectId, turn, source: "provider", seq });
      return tracking.annotate(present(empty, "provider", identifySteps(input, turn, native)));
    }
    return saved?.source === "reported"
      ? tracking.annotate(present(empty, saved.source, identifySteps(input, turn, saved.steps))) : empty;
  }

  async function linked_tasks(input: LinkedQuery) {
    await chat(sdk, input);
    const result = await linkedTasks(sdk, input).catch(async () => {
      // Optional BB Tasks may not be installed. Never report an empty
      // project on an unknown failure or a running plugin's bad response.
      const inventory = await sdk.plugins.list().catch(() => null);
      if (inventory && !inventory.plugins.some(p => p.id === "tasks" && p.enabled))
        return {threadId: input.threadId, projectId: input.projectId, unavailable:"off" as const, rows:[], next:null};
      throw Error("Linked tasks unavailable.");
    });
    await chat(sdk, input);
    return result;
  }
  return { chat_plan, linked_tasks, tracked_task: tracking.tracked_task, save_plan_step: tracking.save_plan_step };
}
