import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  experimental_useThread, useComposer, type ComposerPlusMenuItem, type ExperimentalComposerCommandRegistration,
  type ExperimentalComposerPopupRegistration, type PluginComposerApi,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { appendToDraft, ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { hasSwarmBrief, swarmRequest, type SwarmLimit } from "@/lib/agent-swarm";
import { Icon } from "./ui/icon";
import "./agent-swarm.css";

const id = "agent-swarm";
const supported = (c: PluginComposerApi) => c.scope.kind === "thread" && !!c.scope.threadId && !c.isSubmitting;
const openings = new Set<(key: string) => void>();

function open({ composer }: { composer: PluginComposerApi }) {
  if (!supported(composer)) return;
  if (!composer.experimental_openPopup(id)) {
    toast.error("Couldn’t open Agent swarm. Reopen the composer and try again.");
    return;
  }
  // A compact drawer can remain mounted while closed.
  openings.forEach(notify => notify(composer.key));
}
export const swarmMenu: ComposerPlusMenuItem = {
  id, label: "Agent swarm", icon: "GitBranch", description: "Plan work across BB subthreads",
  disabled: c => !supported(c), run: open,
};
export const swarmCommand: ExperimentalComposerCommandRegistration = {
  id, title: "Agent swarm", scopes: ["thread"], isAvailable: ({composer}) => supported(composer), run: open,
};
export const swarmPopup: ExperimentalComposerPopupRegistration = { id, label: "Agent swarm", component: SwarmPopup };

function SwarmPopup() {
  const composer = useComposer();
  const [visit, reopen] = useState(0);
  const { key } = composer;
  useLayoutEffect(() => {
    const notify = (opened: string) => { if (opened === key) reopen(n => n + 1); };
    openings.add(notify);
    return () => { openings.delete(notify); };
  }, [key]);
  return <div className="sp-swarm-popup"><BoundSwarm key={visit} composer={composer}/></div>;
}

function BoundSwarm({ composer }: { composer: PluginComposerApi }) {
  const [owner] = useState(() => composer.scope.kind === "thread" ? { ...composer.scope, key: composer.key } : null);
  if (!owner) return null;
  return <SwarmForm owner={owner} done={() => {
    if (!composer.experimental_closePopup() && ownsDraft(composer,owner)) composer.focus();
  }}/>;
}

export function SwarmForm({ owner, done }: { owner: DraftOwner; done: () => void }) {
  const c = useComposer();
  const { thread, status } = experimental_useThread(owner.threadId);
  const [draft, review] = useState(() => c.draft);
  const [goal, setGoal] = useState("");
  const [limit, setLimit] = useState<SwarmLimit>(3);
  const [delegate, setDelegate] = useState(false);
  const [error, fail] = useState(false);
  const used = useRef(false);
  const group = useId();
  const hasGoal = !!draft.text.trim();
  const wrongChat = () => !ownsDraft(c, owner) ||
    (!!c.selection?.providerId && c.selection.providerId !== thread?.providerId);
  const reason = status === "loading" ? "Checking the parent chat…" :
    !thread || thread.id !== owner.threadId || thread.projectId !== owner.projectId ||
    thread.environmentId !== owner.environmentId || thread.parentThreadId || thread.lifecycleOwnerThreadId ||
    thread.visibility !== "visible" || thread.archivedAt !== null || thread.deletedAt !== null ||
    thread.sourceThreadId || thread.originKind === "fork" ? "Open an active parent chat to plan a swarm." :
    wrongChat() ? "The chat or provider changed. Reopen Agent swarm in the original chat." :
    hasSwarmBrief(draft.text) ? "There’s already a swarm request in this draft. Review it in the composer." : "";
  const changed = draft !== c.draft;
  const blocked = !!reason || c.isSubmitting || changed || (!hasGoal && !goal.trim());
  function add() {
    if (used.current || blocked || wrongChat() || draft !== c.draft) return;
    used.current = true;
    try {
      if (!appendToDraft(c, owner, swarmRequest(goal, delegate ? limit : null))) throw Error();
    } catch {
      fail(true);
      return;
    }
    done();
  }
  if (reason) return <div className="sp-swarm-note">
    <p role="status">{reason}</p>
    {goal && <label>Unsent goal<textarea value={goal} readOnly/></label>}
  </div>;
  return <section className="sp-swarm" aria-label="Plan an agent swarm" onKeyDown={event => {
    if (event.key !== "Escape") event.stopPropagation();
  }}>
    <div className="sp-swarm-title"><Icon name="GitBranch"/><strong>Agent swarm</strong></div>
    {changed && <div role="status" className="sp-swarm-changed">
      The draft changed. Your goal is still here.
      <button type="button" onClick={() => { if (!wrongChat()) review(c.draft); }}>Use updated draft</button>
    </div>}
    {hasGoal && !goal ? <p>Your draft is the goal. This chat coordinates the work.</p> :
      <label>Goal<textarea rows={2} maxLength={1200} value={goal} onChange={e => setGoal(e.target.value)}
        placeholder="What should the team deliver?"/></label>}
    <fieldset>
      <legend className="sr-only">After you send</legend>
      <label><input name={group} type="radio" checked={!delegate} onChange={() => setDelegate(false)}/>
        <span>Plan only<small>Propose the split and wait for you.</small></span></label>
      <label><input name={group} type="radio" checked={delegate} onChange={() => setDelegate(true)}/>
        <span>Plan and delegate<small>Split the work and verify it independently.</small></span></label>
    </fieldset>
    {delegate && <div className="sp-swarm-limit" role="group" aria-label="Requested subthread limit">
      <span>Up to</span>
      {([2,3,4] as const).map(n => <button key={n} type="button" aria-pressed={limit === n}
        onClick={() => setLimit(n)}>{n}</button>)}
      <span>total</span>
    </div>}
    <p role="status">{delegate
      ? "Includes a reviewer. Sending may use provider credits. The limit guides the agent."
      : "You’ll review the draft before sending. No workers start."}</p>
    {error && <p role="alert">Couldn’t confirm the change. Check your draft before trying again.</p>}
    <button type="button" className="sp-swarm-add" disabled={blocked || error} onClick={add}>
      {delegate ? "Add delegation to draft" : "Add plan to draft"}
    </button>
  </section>;
}

export function ProjectSwarm({ projectId, threadId, close }: {
  projectId: string; threadId: string; close: () => void;
}) {
  const composer = useComposer();
  const [owner, pick] = useState<DraftOwner>();
  const scope = composer.scope;
  if (scope.kind !== "thread" || scope.threadId !== threadId || scope.projectId !== projectId) return null;
  return <div className="sp-swarm-project">
    <button type="button" aria-expanded={!!owner} onClick={() => pick(owner ? undefined : {...scope,key:composer.key})}>
      <Icon name="GitBranch"/>Plan with agents<Icon name={owner ? "ChevronUp" : "ChevronDown"}/>
    </button>
    {owner && <SwarmForm owner={owner} done={() => {
      close();
      requestAnimationFrame(() => {
        if (ownsDraft(composer,owner)) {
          try {composer.focus();} catch { /* The draft remains available in its own chat. */ }
        }
      });
    }}/>}
  </div>;
}
