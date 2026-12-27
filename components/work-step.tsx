import type { TaskTarget } from "@/lib/task-contract";
import { conciseUpdate } from "@/lib/work-so-far";
import { useTaskPlan } from "./chat-tasks";

// Mount only in an expanded summary for the current running chat.
export function WorkStep(target: TaskTarget) {
  const { root, plan } = useTaskPlan<HTMLDivElement>(target, true, 0, 15_000);
  const step = typeof plan === "object" && plan.live
    ? plan.steps.find(s => s.status === "active" || s.status === "blocked") : undefined;
  const line = step && conciseUpdate(step.text);
  return <div ref={root} className="sp-progress-step">
    {line && typeof plan === "object" && <>
      <small>{step?.status === "blocked" ? "Blocked" : "In progress"} · {plan.completed} of {plan.total} done</small>
      <span>{line}</span>
    </>}
  </div>;
}
