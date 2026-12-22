import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  experimental_usePluginId, useComposer, type ComposerPlusMenuItem, type ExperimentalComposerActionContext,
  type ExperimentalComposerCommandRegistration, type ExperimentalComposerPopupRegistration,
  type PluginComposerApi,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { ownsDraft } from "@/lib/composer-action";
import { appendBrief, briefRequest, briefs, loadShortcuts, shortcutKey, visualBriefs } from "@/lib/visual-briefs";
import { Icon } from "./ui/icon";

const id = "inline-brief";
// BB may keep a phone drawer mounted between visits. Refresh its snapshot and
// one-click guard only on an explicit, successful open in the same composer.
const openings = new Set<(key: string) => void>();
const supported = (c: PluginComposerApi) => c.scope.kind === "thread" && !!c.scope.threadId && !c.isSubmitting;
function open({ composer }: ExperimentalComposerActionContext) {
  openBrief(composer);
}

export function openBrief(composer: PluginComposerApi) {
  if (!supported(composer)) return;
  if (composer.experimental_openPopup(id)) {
    openings.forEach(notify => notify(composer.key));
  } else {
    toast.error("Couldn’t open Inline brief. Reopen the composer and try again.");
  }
}

export const briefMenu: ComposerPlusMenuItem = {
  id, label: "Inline brief", description: "Add a request for a card in this chat", icon: "ListTodo",
  disabled: composer => !supported(composer), run: open,
};
export const briefCommand: ExperimentalComposerCommandRegistration = {
  id, title: "Inline brief", scopes: ["thread"], isAvailable: ({composer}) => supported(composer), run: open,
};
export const briefPopup: ExperimentalComposerPopupRegistration = {
  id, label: "Inline brief", component: InlineBrief,
};

// BB binds these to the focused composer. Leave every key unbound by default.
export const visualCommands: ExperimentalComposerCommandRegistration[] = visualBriefs.map(b => ({
  id: "genui-" + b.id, title: "GenUI · " + b.name, scopes: ["thread"],
  isAvailable: ({ composer }) => supported(composer),
  run({ composer }) {
    if (!supported(composer) || composer.scope.kind !== "thread") return;
    try {
      const owner = { ...composer.scope, key: composer.key };
      if (!appendBrief(composer, owner, briefRequest(b.prompt))) throw new Error();
    } catch {
      toast.error("Couldn’t add the request. Check your draft and try again.");
    }
  },
}));

export function BriefChoices({ add, disabled }: { add: (text: string) => void; disabled: boolean }) {
  const pluginId = experimental_usePluginId();
  // Freeze the choices while this menu is open. A concurrent edit mustn't
  // swap a different request under the pointer.
  const [custom] = useState(() => loadShortcuts(shortcutKey(pluginId)) ?? []);
  function row(b: { name: string; prompt: string; detail: string; icon: string }) {
    return <button key={b.name} type="button" className="sp-action-row" disabled={disabled}
      onClick={() => add(briefRequest(b.prompt))}>
      <Icon name={b.icon} className="size-4 shrink-0" />
      <span>{b.name}<small>{b.detail}</small></span>
    </button>;
  }
  return <>
    {briefs.map(row)}
    <h4 className="sp-brief-label">Visual shortcuts</h4>
    {visualBriefs.map(row)}
    {custom.length > 0 && <h4 className="sp-brief-label">My shortcuts</h4>}
    {custom.map(b => row({ ...b, icon: "Sparkles", detail: b.prompt.length > 70 ? b.prompt.slice(0, 69) + "…" : b.prompt }))}
  </>;
}

function InlineBrief() {
  const composer = useComposer();
  const [visit, reopen] = useState(0);
  const key = composer.key;
  useLayoutEffect(() => {
    const notify = (opened: string) => { if (opened === key) reopen(v => v + 1); };
    openings.add(notify);
    return () => { openings.delete(notify); };
  }, [key]);
  return <BriefPicker key={visit} composer={composer} />;
}

function BriefPicker({ composer }: { composer: PluginComposerApi }) {
  const [owner] = useState(() => composer.scope.kind === "thread" ? { ...composer.scope, key: composer.key } : null);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    list.current?.querySelector("button")?.focus({ preventScroll: true });
  }, []);
  function choose(text: string) {
    if (done.current || !owner || !supported(composer)) return;
    done.current = true;
    try {
      if (!appendBrief(composer, owner, text)) throw new Error();
    } catch {
      done.current = false;
      setFailed(true);
      return;
    }
    if (!composer.experimental_closePopup()) composer.focus();
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Enter" || event.key === " ") {
      // Let the focused button handle activation without submitting the editor.
      event.stopPropagation();
      return;
    }
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const pos = rows.indexOf(event.target as HTMLButtonElement);
    if (pos < 0) return;
    const next = event.key === "ArrowDown" ? pos + 1 : event.key === "ArrowUp" ? pos - 1 :
      event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    rows[(next + rows.length) % rows.length]?.focus();
  }
  if (!owner || !ownsDraft(composer, owner)) return <p role="status" className="sp-brief-menu">Chat changed. Reopen Inline brief here.</p>;
  return <div className="sp-brief-menu" ref={list} onKeyDown={navigate} role="group" aria-label="Add to draft">
    <p>Add a request to your draft. You choose when to send.</p>
    <BriefChoices add={choose} disabled={!supported(composer)} />
    {failed && <p role="alert">Couldn’t add the request. Check your draft and try again.</p>}
  </div>;
}
