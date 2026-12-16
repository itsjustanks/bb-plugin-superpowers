import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  experimental_useSidebarThreads,
  useComposer,
  useRpc,
  useSettings,
  type PluginComposerApi,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { providerLabel } from "@/lib/provider-sessions";
import type { rpcContract } from "@/lib/rpc";
import { useProviderSessions } from "@/hooks/use-provider-sessions";

const active = { experimental_lifecycles: ["active"] } as const;
type Intent = { providerId: string; until: number };

// These permissions never leave this BB window or survive a reload. Only a
// visible composer for the newly linked destination can redeem one.
const pending = new Map<string, Intent>();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function forget(from: string, intent: Intent) {
  if (pending.get(from) !== intent) return;
  pending.delete(from);
  listeners.forEach((fn) => fn());
}
function remember(from: string, providerId: string) {
  const intent = { providerId, until: Date.now() + 60_000 };
  pending.set(from, intent);
  setTimeout(() => forget(from, intent), 60_000);
  listeners.forEach((fn) => fn());
}

export function ProviderHandoff() {
  const composer = useComposer();
  const { values } = useSettings();
  const scope = composer.scope;
  if (
    scope.kind !== "thread" ||
    values?.replaceProviderSwitches !== true ||
    values.groupProviderSwitches === false ||
    values.foldChildren === false
  )
    return null;
  return <Handoff key={composer.key} composer={composer} from={scope.threadId} />;
}

function Handoff({ composer, from }: { composer: PluginComposerApi; from: string }) {
  // An existing tab or another open pane must not redeem a later submission.
  const [onEntry] = useState(() => new Map(pending));
  const arrival = useSyncExternalStore(subscribe, () => {
    for (const [id, intent] of onEntry) {
      if (id !== from && pending.get(id) === intent) return true;
    }
    return false;
  });
  const provider = composer.selection?.providerId;
  const { text, mentions } = composer.draft;
  const first = mentions[0];
  const header = "Continue from @thread:" + from;
  const handoff =
    provider &&
    first?.kind === "thread" &&
    first.threadId === from &&
    first.from === "Continue from ".length &&
    first.to === header.length &&
    (text === header || text.startsWith(header + "\n"));
  const choice = useRef<string | null>(null);
  const [replace, setReplace] = useState(true);
  const submitting = composer.isSubmitting;
  const hasText = !!text;

  // BB 0.52 sends handoff success to the *new-thread* scope. The source's
  // onSubmitted cannot tell us it succeeded. Observe submission here, then
  // require the new thread's verified server edge before doing any work.
  useLayoutEffect(() => {
    if (submitting) {
      if (choice.current && (handoff || !hasText)) remember(from, choice.current);
      choice.current = null;
      return;
    }
    if (hasText) {
      // An unsuccessful send restores the draft (and the opt-out).
      const intent = pending.get(from);
      if (intent) forget(from, intent);
      if (!handoff) choice.current = null;
    } else if (choice.current) {
      // BB can clear the draft one render before marking the mutation busy.
      const timer = setTimeout(() => {
        choice.current = null;
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [from, handoff, submitting, hasText]);

  return (
    <>
      {handoff && (
        <Picker
          from={from}
          provider={provider}
          replace={replace}
          setReplace={setReplace}
          choice={choice}
          submitting={submitting}
        />
      )}
      {arrival && <Arrival to={from} onEntry={onEntry} />}
    </>
  );
}

function Picker({
  from,
  provider,
  replace,
  setReplace,
  choice,
  submitting,
}: {
  from: string;
  provider: string;
  replace: boolean;
  setReplace: (value: boolean) => void;
  choice: { current: string | null };
  submitting: boolean;
}) {
  const { threads } = experimental_useSidebarThreads(active);
  const old = threads.find((row) => row.id === from && !row.isArchived && !row.isHidden);
  const valid = old && old.providerId !== provider && !!old.title?.trim();
  useLayoutEffect(() => {
    if (!submitting) choice.current = valid && replace ? provider : null;
  }, [valid, provider, replace, choice, submitting]);
  if (!valid) return null;

  return (
    <label className="sp-handoff">
      <input
        type="checkbox"
        checked={replace}
        disabled={submitting}
        onChange={(e) => setReplace(e.currentTarget.checked)}
      />
      <span>
        <strong>
          Replace {providerLabel(old.providerId)} with {providerLabel(provider)}
        </strong>
        <span>
          {replace
            ? "The new chat keeps the name and pin. Both histories stay available."
            : "Group only. Keep both names and pins."}
        </span>
      </span>
    </label>
  );
}

function Arrival({ to, onEntry }: { to: string; onEntry: ReadonlyMap<string, Intent> }) {
  const { links } = useProviderSessions([], true);
  const { threads } = experimental_useSidebarThreads(active);
  const row = threads.find((t) => t.id === to && !t.isArchived && !t.isHidden);
  const arrivalTitle = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (row && arrivalTitle.current === undefined) arrivalTitle.current = row.title;
  }, [row]);
  const api = useRpc<typeof rpcContract>();
  useEffect(() => {
    if (!row || arrivalTitle.current === undefined) return;
    const edge = links.find((l) => l.to === to && !l.separate && !l.replaced);
    if (!edge) return;
    const intent = onEntry.get(edge.from);
    if (!intent || pending.get(edge.from) !== intent) return;
    forget(edge.from, intent);
    if (intent.until <= Date.now() || row.providerId !== intent.providerId) return;
    void api
      .call("switch_replace", {
        mode: "automatic",
        from: edge.from,
        to,
        providerId: intent.providerId,
        arrivalTitle: arrivalTitle.current,
      })
      .then(() => toast.success("Replaced the previous session. Both histories are in Sessions."))
      .catch(() => toast.error("Couldn’t replace this chat automatically. Review it in Sessions."));
  }, [api, links, to, onEntry, row]);
  return null;
}
