import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  experimental_InfoSection as InfoSection, experimental_useThread as useThread,
  useRealtime, useRpc,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "@/lib/rpc";
import { LINKS_CHANNEL, PLAN_CHANNEL, type ChatPlan, type TaskPage, type TaskTarget } from "@/lib/task-contract";
import { Icon } from "./ui/icon";
import { StepTitle, TaskLink } from "./task-link";

// This is a native section of the same floating card as Child threads. BB
// unmounts the children when folded, so all reads belong inside the section.
export function ChatTasksSection({ threadId, projectId }: TaskTarget) {
  return <InfoSection label="Tasks">
    <div className="sp-task-card"><ChatTasks threadId={threadId} projectId={projectId} /></div>
  </InfoSection>;
}

export function ChatTasks({ threadId, projectId }: TaskTarget) {
  const current = useThread(threadId);
  const thread = current.thread;
  const parentId = thread?.parentThreadId;
  const parent = useThread(parentId ?? "");
  const owner = parentId ? parent.thread : thread;
  const visible = (row: typeof thread) => row && row.projectId === projectId &&
    row.visibility === "visible" && row.archivedAt === null && row.deletedAt === null;
  if (current.status === "loading" || (parentId && parent.status === "loading")) return null;
  if (!visible(thread) || thread?.id !== threadId || !visible(owner) || !owner ||
      owner.id !== (parentId ?? threadId)) {
    return <div className="sp-tasks sp-tasks-note">Tasks unavailable for this chat.</div>;
  }
  if (!parentId) return <TaskBody key={projectId + "/" + threadId} threadId={threadId}
    projectId={projectId} active={owner.status === "active"} chatLabel="this chat" />;
  return <ChildScope key={[projectId, parentId, threadId].join("/")} projectId={projectId}
    threadId={threadId} active={thread.status === "active"} parentId={parentId}
    parentName={owner.title || owner.titleFallback || "Parent chat"} parentActive={owner.status === "active"} />;
}

function ChildScope({ threadId, projectId, active, parentId, parentName, parentActive }: TaskTarget & {
  active: boolean; parentId: string; parentName: string; parentActive: boolean;
}) {
  const [own, setOwn] = useState(false);
  const id = own ? threadId : parentId;
  return <>
    <div className="sp-task-scope" role="group" aria-label="Show tasks for">
      <button type="button" aria-pressed={!own} title={parentName} aria-label={"Parent · " + parentName}
        onClick={() => setOwn(false)}>
        Parent<span> · {parentName}</span>
      </button>
      <button type="button" aria-pressed={own} onClick={() => setOwn(true)}>This chat</button>
    </div>
    <TaskBody key={id} threadId={id} projectId={projectId} active={own ? active : parentActive}
      chatLabel={own ? "this chat" : "the parent chat “" + parentName + "”"} />
  </>;
}

type Load<T> = T | "loading" | "error";

// Callers key this component by chat ID. Activity previews read only a plan,
// never the more expensive BB Tasks board or the chat's message history.
export function useTaskPlan<T extends HTMLElement>({ threadId, projectId }: TaskTarget, active: boolean,
  generation = 0, interval = 5_000) {
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const root = useRef<T>(null);
  const [visible, show] = useState(false);
  const [opened, open] = useState(false);
  const [plan, setPlan] = useState<Load<ChatPlan>>("loading");
  const [report, notify] = useState(0);
  useEffect(() => {
    // BB can keep a card mounted but hidden behind the pane.
    let onscreen = typeof IntersectionObserver === "undefined";
    const update = () => {
      const inView = onscreen && document.visibilityState !== "hidden";
      show(inView);
      if (inView) open(true);
    };
    const observer = onscreen ? null : new IntersectionObserver(([entry]) => {
      onscreen = !!entry?.isIntersecting;
      update();
    });
    if (root.current) observer?.observe(root.current);
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useRealtime(PLAN_CHANNEL, useCallback((event: unknown) => {
    if (event && typeof event === "object" && "threadId" in event && event.threadId === threadId)
      notify(n => n + 1);
  }, [threadId]));
  // Only a visible, running chat needs repeated head reads. Never poll the
  // task tracker along with the plan. Keep the current rows while refreshing.
  useEffect(() => {
    if (!visible) return;
    let disposed = false, timer: ReturnType<typeof setTimeout> | undefined;
    async function read() {
      try {
        const data = await rpc.current.call("chat_plan", { threadId, projectId });
        if (data?.threadId !== threadId || data.projectId !== projectId) throw Error();
        if (!disposed) setPlan(data);
      } catch {
        if (!disposed) setPlan("error");
      }
      if (active && !disposed) timer = setTimeout(read, interval);
    }
    void read();
    return () => { disposed = true; clearTimeout(timer); };
  }, [active, visible, threadId, projectId, generation, report, interval]);

  return { rpc, root, visible, opened, plan, notify };
}

// The bot overview already has an explicit, current selection. It must not
// follow the regular child card's default of showing its parent's checklist.
export function TaskBody({ threadId, projectId, active, chatLabel }: TaskTarget & { active: boolean; chatLabel: string }) {
  const [saved, setSaved] = useState<Load<TaskPage>>("loading");
  const [generation, refresh] = useState(0);
  const [next, advance] = useState<TaskPage["next"]>(null);
  const [more, loadingMore] = useState(false);
  const [retry, setRetry] = useState(false);
  const { rpc, root, visible, opened, plan, notify } = useTaskPlan<HTMLDivElement>({ threadId, projectId }, active, generation);
  const [linksChanged, changeLinks] = useState(0);
  useRealtime(LINKS_CHANNEL, useCallback((event: unknown) => {
    if (event && typeof event === "object" && "threadId" in event && event.threadId === threadId &&
        "projectId" in event && event.projectId === projectId) {
      notify(n => n + 1);
      advance(null);
      changeLinks(n => n + 1);
    }
  }, [threadId, projectId]));

  // Keep all inspected pages together. Scrolling the card away and back
  // doesn't repeat the board join. An explicit refresh starts at page one.
  useEffect(() => {
    if (!opened) return;
    let disposed = false;
    loadingMore(true);
    setRetry(false);
    void (async () => {
      try {
        const result = await rpc.current.call("linked_tasks", { threadId, projectId, ...(next ? { page: next } : {}) });
        if (result?.threadId !== threadId || result.projectId !== projectId) throw Error();
        if (!disposed) setSaved(previous => {
          if (!next || result.unavailable || typeof previous === "string") return result;
          const rows = new Map([...previous.rows, ...result.rows].map(row => [row.id, row]));
          return { ...result, rows: [...rows.values()] };
        });
      } catch {
        if (!disposed) {
          if (next) setRetry(true);
          else setSaved("error");
        }
      } finally {
        if (!disposed) loadingMore(false);
      }
    })();
    return () => { disposed = true; };
  }, [opened, threadId, projectId, generation, next, linksChanged]);

  const hasPlan = typeof plan !== "string" && plan.steps.length > 0;
  const hasTasks = typeof saved !== "string" && saved.rows.length > 0;
  const pending = plan === "loading" || saved === "loading";
  const nextPage = typeof saved === "object" ? saved.next : null;
  const refreshButton = <button type="button" aria-label="Refresh tasks" title="Refresh tasks" disabled={pending || more}
    onClick={() => { advance(null); refresh(n => n + 1); }}>
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 5v5h-5M20 10a8 8 0 1 0-.8 6" />
    </svg>
  </button>;
  const empty = pending ? "Checking tasks…" : typeof saved === "object" && saved.unavailable ? "BB Tasks is off" : nextPage ? "No matches on this page" :
    active ? "No plan shared yet" : "No tasks linked";
  return <div className="sp-tasks" ref={root} onFocusCapture={event => {
    // A short drawer can leave a keyboard target partly under its bottom edge.
    if (event.target.matches(":focus-visible")) event.target.scrollIntoView?.({ block: "nearest" });
  }}>
    {hasPlan && <Steps plan={plan} active={active && visible} visible={visible} generation={generation} chatLabel={chatLabel}
      page={typeof saved === "object" ? saved : null} refresh={refreshButton} />}
    {hasTasks && <Linked page={saved} active={active && visible} refresh={hasPlan ? null : refreshButton} />}
    {!hasPlan && !hasTasks && <div className="sp-tasks-heading">
      <span role="status">{plan === "error" || saved === "error" ? "Couldn’t check all tasks" : empty}</span>
      {refreshButton}
    </div>}
    {!hasTasks && typeof saved === "object" && <div className="sp-tasks-note">
      <TaskLink>Open BB Tasks ↗</TaskLink>
    </div>}
    {plan === "error" && <div className="sp-tasks-note">Plan unavailable</div>}
    {saved === "error" && <div className="sp-tasks-note">BB Tasks unavailable</div>}
    {retry && <div className="sp-tasks-note">Couldn’t load more tasks.</div>}
    {nextPage && <button type="button" className="sp-tasks-more"
      disabled={more} onClick={() => advance({ ...nextPage })}>
      {more ? "Checking…" : retry ? "Try again" : "Check more linked tasks"}
    </button>}
  </div>;
}

const stepStates = {
  active: "In progress", pending: "To do", failed: "Failed", blocked: "Blocked", completed: "Done",
};
const boardStates = {
  backlog: "Backlog", todo: "To do", in_progress: "In progress", in_review: "In review",
  done: "Done", canceled: "Canceled",
};
type State = keyof typeof stepStates;
function Mark({ state, pulse }: { state: State; pulse?: boolean }) {
  return <span className="sp-task-mark" aria-hidden="true" data-state={state} data-pulse={pulse || undefined}>
    {state === "completed" ? <Icon name="Check" className="size-3" /> : state === "failed" || state === "blocked" ? "!" : null}
  </span>;
}

function Steps({ plan, page, refresh, active, generation, chatLabel, visible }: {
  plan: ChatPlan; page: TaskPage | null; refresh: React.ReactNode; active: boolean; generation: number;
  chatLabel: string; visible: boolean;
}) {
  const { completed: done, total } = plan;
  return <div>
    <div className="sp-tasks-heading">
      <strong>{!plan.live ? "Last plan" : plan.source === "reported" ? "Checklist" : "Current plan"}</strong>
      <span>{done} of {total} done</span>
      {refresh}
    </div>
    <div className="sp-task-meter" role="progressbar" aria-label="Completed steps"
      aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}>
      <i style={{ width: (100 * done / total) + "%" }} />
    </div>
    <Rows items={plan.steps} label="Plan steps" render={(s, index) =>
      <li key={s.ref || index} data-state={s.status}>
        <Mark state={s.status} pulse={active && plan.live && s.status === "active"} />
        <StepTitle key={[s.status, plan.live, generation].join("/")} step={s} plan={plan} page={page}
          chatLabel={chatLabel} visible={visible}>
          <span className={s.status === "completed" || s.status === "pending" ? "sr-only" : "sp-task-state"}>
            {!plan.live && s.status === "active" ? "Unfinished" : stepStates[s.status]}
          </span>
          {s.text}
        </StepTitle>
      </li>} />
    {plan.total > plan.steps.length && <div className="sp-tasks-note">Showing {plan.steps.length} of {plan.total} steps</div>}
  </div>;
}

function Linked({ page, refresh, active }: { page: TaskPage; refresh: React.ReactNode; active: boolean }) {
  const order = { in_progress:0, in_review:1, todo:2, backlog:3, done:4, canceled:5 };
  const rows = [...page.rows].sort((a,b) => order[a.status] - order[b.status]);
  return <div className="sp-tasks-linked">
    <div className="sp-tasks-heading"><strong><TaskLink>Linked tasks ↗</TaskLink></strong>{refresh}</div>
    <Rows items={rows} label="Linked tasks" render={row =>
      <li key={row.id} data-state={row.status}>
        {active && row.working && row.status !== "done" && row.status !== "canceled" &&
          <Mark state="active" pulse />}
        <TaskLink task={row}><span className="sp-task-meta">{row.key} · {boardStates[row.status]}</span>{row.title}</TaskLink>
      </li>} />
  </div>;
}

const collapsedRows = 5;
function Rows<T>({ items, label, render }: { items: T[]; label: string; render: (item: T, index: number) => React.ReactNode }) {
  const [all, expand] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const activation = useRef<"keyboard" | "pointer" | null>(null);
  useLayoutEffect(() => {
    const source = activation.current;
    activation.current = null;
    if (!source || !toggle.current) return;
    // The new rows precede the button. Tab would otherwise skip all of them.
    const first = all ? list.current?.children.item(collapsedRows) : null;
    const action = first?.querySelector<HTMLElement>("a[href],button:enabled");
    if (source === "keyboard" && action && document.activeElement === toggle.current) {
      action.focus({ preventScroll: true });
    }
    (first ?? toggle.current).scrollIntoView?.({ block: "nearest" });
  }, [all]);
  return <>
    <ul ref={list} aria-label={label}>{(all ? items : items.slice(0,collapsedRows)).map(render)}</ul>
    {items.length > collapsedRows && <button ref={toggle} type="button" className="sp-tasks-more" aria-expanded={all}
      onClick={event => {
        activation.current = event.detail === 0 ? "keyboard" : "pointer";
        expand(v => !v);
      }}>{all ? "Show less" : "Show " + (items.length-collapsedRows) + " more"}</button>}
  </>;
}
