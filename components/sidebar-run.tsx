import { useEffect, useSyncExternalStore } from "react";
import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { activityDuration, activityKind, liveStatus } from "@/lib/thread-activity";
import { providerLabel } from "@/lib/provider-sessions";
import { useT } from "./chat-context";

type Step = { text:string; blocked:boolean };
type Preview = Step & { threadId:string; projectId:string; started:number };

// Only mirror a step while it is displayed in a composer in this window.
// Split panes can briefly own two previews for the same thread.
const displayed = new Set<Preview>();
const listeners = new Set<()=>void>();
function subscribe(listener:()=>void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDisplayedStep(thread:Thread, text:string | null | undefined, blocked:boolean) {
  const {id,projectId,experimental_statusChangedAt:started} = thread;
  useEffect(()=>{
    if (!text) return;
    const preview = {threadId:id,projectId,started,text,blocked};
    displayed.add(preview);
    listeners.forEach(notify=>notify());
    return ()=>{
      displayed.delete(preview);
      listeners.forEach(notify=>notify());
    };
  },[id,projectId,started,text,blocked]);
}

function displayedStep(thread:Thread) {
  let match: Preview | undefined;
  for (const item of displayed) {
    if (item.threadId===thread.id && item.projectId===thread.projectId &&
        item.started===thread.experimental_statusChangedAt) match = item;
  }
  return match;
}

// Prefer actual work to a queued message. A project may include the same
// thread through a shortcut, so make the choice independent of list order.
export function sidebarWorker(threads: readonly Thread[], activeId: string | null) {
  let best: Thread | undefined;
  let rank = 0;
  for (const thread of threads) {
    if (thread.isHidden || thread.isArchived || thread.archivedAt != null) continue;
    const kind = activityKind(liveStatus(thread));
    if (kind !== "running" && kind !== "waiting") continue;
    const score = (kind === "running" ? 3 : 1) + Number(thread.id === activeId);
    if (!best || score > rank || (score === rank &&
        thread.experimental_statusChangedAt > best.experimental_statusChangedAt)) {
      best = thread;
      rank = score;
    }
  }
  return best;
}

export type Run = { thread:Thread; selected:boolean; now:number; named:boolean };

export function SidebarRun({thread,selected,now,named}:Run) {
  const t = useT();
  const status = liveStatus(thread);
  const step = useSyncExternalStore(subscribe, () =>
    selected && status === "Working" && thread.status === "active" ? displayedStep(thread) : undefined);
  const waiting = activityKind(status) === "waiting" || step?.blocked;
  const {backgroundCommands,backgroundAgents,workflows,planMode} = thread.activity;
  const elapsed = activityDuration({thread,status},now);
  const label = () => {
    if (step?.blocked) return t("status.blocked");
    if (step) return step.text;
    switch (status) {
      case "Waiting for host": return t("status.waitingForHost");
      case "Provisioning": return t("status.provisioning");
      case "Queued": return t("focus.queued");
      case "Starting": return t("status.starting");
      case "Stopping": return t("status.stopping");
    }
    if (backgroundAgents) return t("status.backgroundAgents",{count:backgroundAgents});
    if (backgroundCommands) return t("status.commands",{count:backgroundCommands});
    if (workflows || status === "Workflow running") return t("status.workflow");
    if (planMode || status === "Planning") return t("status.planning");
    if (status === "Background command") return t("status.backgroundCommand");
    if (status === "Background agent") return t("status.backgroundAgents",{count:1});
    return t("status.working");
  };
  const detail = label();
  const name = named ? thread.displayTitle : providerLabel(thread.providerId);
  const summary = step ? (named ? name+" · " : "")+(step.blocked ? detail+" · "+step.text : detail)
    : named && detail === t("status.working") ? name : detail+" · "+name;
  const full = [...new Set([thread.displayTitle,detail,step?.text,providerLabel(thread.providerId),elapsed])]
    .filter(Boolean).join(" · ");
  return <span className="sp-desktop-run" title={full} data-lane={waiting?"attention":"working"}>
    <span className={waiting ? "chat-lane-dot" : "chat-spinner"} aria-hidden="true"/>
    <span className="truncate" dir="auto">{summary}</span>
    {elapsed && <span className="sp-elapsed">{elapsed}</span>}
  </span>;
}
