import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { UrlLink, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "@/lib/rpc";
import type { ChatPlan, SaveResult, TaskPage, TaskRow } from "@/lib/task-contract";

// BB's toPluginPanel and panel.openTab are scoped to the caller's own plugin.
// Use the Tasks panel's native deep link, retaining normal link gestures.
const boardPath = "/plugins/tasks/tasks";
export function TaskLink({ task, children }: { task?: TaskRow; children: ReactNode }) {
  if (task && !/^[A-Z][A-Z0-9]{0,9}-[1-9]\d*$/.test(task.key)) return <span>{children}</span>;
  return <UrlLink href={task ? boardPath + "/task/" + task.key : boardPath}
    className="sp-task-link" title={task ? "Open " + task.key + " in BB Tasks" : "Open BB Tasks"}>
    {children}
  </UrlLink>;
}

type Step = ChatPlan["steps"][number];

function match(page: TaskPage, plan: ChatPlan, step: Step) {
  if (step.tracking) return page.rows.find(row => row.id === step.tracking!.taskId);
  // Limit title matching to one exact, already attached ticket in this chat.
  if (page.next || plan.total !== plan.steps.length ||
      plan.steps.filter(s => s.text === step.text).length !== 1) return;
  const found = page.rows.filter(row => row.title === step.text);
  return found.length === 1 ? found[0] : undefined;
}

const errors = {
  changed: "The plan or board changed. Refresh tasks first.",
  detached: "This task moved or was unlinked. Check BB Tasks.",
  rejected: "BB Tasks declined the save. Check the board and try again.",
  unavailable: "Couldn’t verify the link. Refresh tasks to check.",
  unconfirmed: "Creation unconfirmed. Check BB Tasks before adding anything.",
};

export function StepTitle({ plan, step, page, children, chatLabel, visible }: {
  plan: ChatPlan; step: Step; page: TaskPage | null; children: ReactNode; chatLabel: string; visible: boolean;
}) {
  const api = useRpc<typeof rpcContract>();
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const reviewId = useId();
  const busy = useRef(false);
  const [review, open] = useState(false);
  const [saving, setSaving] = useState(false);
  const [choice, choose] = useState("");
  const [result, setResult] = useState<SaveResult | null>(null);
  const boards = page?.boards ?? [];
  const previous = step.tracking;
  const board = previous?.board || choice;
  const selected = boards.find(b => b.id === board);
  const [resolved, resolve] = useState<TaskRow | "missing" | "error" | null>(null);
  const matched = (page && match(page, plan, step)) || (result?.status === "linked" ? result.task : null);
  const recheck = previous?.state === "linked";
  const known = matched || (resolved && typeof resolved === "object" && resolved.id === previous?.taskId ? resolved : null);
  const { threadId, projectId } = plan;
  const ref = step.ref, taskId = previous?.taskId;
  const rpc = useRef(api);
  rpc.current = api;
  const lookup = visible && !!page && recheck && !matched && !resolved;
  useEffect(() => {
    if (!lookup || !ref || !taskId) return;
    let closed = false;
    void rpc.current.call("tracked_task", { threadId, projectId, ref }).then(reply => {
      if (closed) return;
      resolve(reply.threadId === threadId && reply.projectId === projectId &&
        reply.ref === ref && reply.task?.id === taskId ? reply.task : "missing");
    }).catch(() => { if (!closed) resolve("error"); });
    return () => { closed = true; };
  }, [lookup, ref, taskId, threadId, projectId]);
  const retry = previous?.state === "created" || result?.status === "unattached";
  const uncertain = previous?.state === "creating" || result?.status === "unconfirmed";
  const error = result && result.status !== "linked" && result.status !== "unattached"
    ? errors[result.status] : uncertain ? errors.unconfirmed : "";
  const status = step.status === "completed" ? "Done" : plan.live && step.status === "active" ? "In progress" : "To do";
  const restore = useRef(false);
  useEffect(() => {
    if (review) box.current?.querySelector(".sp-step-review")?.scrollIntoView?.({ block: "nearest" });
  }, [review]);
  useEffect(() => {
    if (known && restore.current && box.current?.isConnected) {
      if (document.activeElement === document.body || box.current.contains(document.activeElement))
        box.current.querySelector("a")?.focus({ preventScroll: true });
      restore.current = false;
    }
  }, [known]);
  function close() {
    if (busy.current) return;
    open(false);
    trigger.current?.focus({ preventScroll: true });
  }
  async function submit() {
    if (busy.current || !selected || !step.ref || uncertain) return;
    busy.current = true;
    restore.current = !!box.current?.contains(document.activeElement);
    setSaving(true);
    try {
      const response = await api.call("save_plan_step", {
        threadId: plan.threadId, projectId: plan.projectId, ref: step.ref, status: step.status,
        board: selected.id, live: plan.live,
      });
      setResult(response);
    } catch { setResult({ status: "unavailable" }); }
    finally { busy.current = false; setSaving(false); }
  }

  if (!known && (!page?.boards || !step.ref)) return <span>{children}</span>;
  if (recheck && !known) return <span>{children}
    <span className="sp-task-state">{!resolved ? "Checking link…" :
      resolved === "error" ? "Refresh to check this link" : "Task no longer linked"}</span>
  </span>;
  const action = retry ? "Retry link" : "Add to BB Tasks";
  return <div ref={box} className="sp-step-title" data-review={review && !known || undefined}
    onKeyDown={event => {
      if (review && !known && event.key === "Escape") {
        event.stopPropagation(); event.preventDefault(); close();
      }
    }}>
    {known ? <TaskLink task={known}>{children}<span className="sp-task-key">{known.key} ↗</span></TaskLink> : <>
      <button type="button" className="sp-track-toggle" ref={trigger} aria-expanded={review}
        aria-controls={review ? reviewId : undefined} title={action} onClick={() => {
          if (review) { close(); return; }
          choose(boards.length === 1 ? boards[0]!.id : "");
          open(true);
        }}>
        {children}<span className="sp-task-add" aria-hidden="true">{retry ? "↗" : "+"}</span>
      </button>
      {review && <div id={reviewId} className="sp-step-review" role="group" aria-label="Save checklist step">
        {!boards.length ? <span>Link a board to this project in <TaskLink>BB Tasks</TaskLink>.</span> :
          previous && !selected ? <span>Board unavailable. <TaskLink>Open BB Tasks</TaskLink></span> :
          uncertain ? <TaskLink>Open BB Tasks</TaskLink> : <>
            {retry ? <span>Saved{result?.status === "unattached" && <> as <TaskLink task={result.task}>{result.task.key}</TaskLink></>}. Link it to {chatLabel}.</span> :
                <>
                  {(boards.length > 1 || !selected) && <select aria-label="BB Tasks board" value={choice}
                    disabled={saving} onChange={e => choose(e.target.value)}>
                    <option value="">Choose a board</option>
                    {boards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>}
                  <span>{selected?.name || "New task"} · {status}</span>
                  <span>Save this title and link the task to {chatLabel}.</span>
                </>}
          </>}
        {error && <span role="status">{error}</span>}
        <div>
          <button type="button" disabled={saving} onClick={close}>Cancel</button>
          {!!boards.length && !uncertain && !(previous && !selected) &&
            <button type="button" className="sp-task-save" disabled={saving || !selected || result?.status === "detached"}
              onClick={submit}>{saving ? "Checking…" : action}</button>}
        </div>
      </div>}
    </>}
  </div>;
}
