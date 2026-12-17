import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  useComposer, type ComposerPlusMenuItem, type ExperimentalComposerActionContext,
  type ExperimentalComposerCommandRegistration, type ExperimentalComposerPopupRegistration,
  type PluginComposerApi,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Icon } from "./ui/icon";

// Requests stay ordinary, editable text. No standing instructions, second agent,
// page creation or background processing in threads that don't use the picker.
const briefs = [
  {
    name: "Catch me up", icon: "ListTodo",
    detail: "Progress, blockers and what needs you",
    prompt: "Catch me up on this chat. Lead with what needs me, then show what’s done, what’s blocked and the next step. Link the strongest evidence.",
  },
  {
    name: "Help me decide", icon: "GitBranch",
    detail: "Trade-offs and a choice you can answer here",
    prompt: "Show the main open decision in this chat. Compare the trade-offs, recommend one option and let me pick with buttons or a short form. If nothing is pending, say so.",
  },
  {
    name: "Review the work", icon: "Check",
    detail: "Verified results, gaps and available screenshots",
    prompt: "Review this chat’s results against my request. Separate verified, failed and untested items. Link evidence and use Compare for real before and after images if available.",
  },
  {
    name: "Refresh the brief", icon: "RotateCcw",
    detail: "What changed since the last brief",
    prompt: "Update the last brief in this chat using subsequent work. Lead with what changed, close resolved items and carry forward open decisions. If there’s no earlier brief, summarize the current state.",
  },
] as const;
const format = " Use one inline BB Gen UI card if available, otherwise concise text. Reply here without creating a page or taking action.";
const requests = briefs.map(b => b.prompt + format);
export const briefChoices = briefs.map(({ name, detail, icon }, i) => ({ name, detail, icon, text: requests[i]! }));
const id = "inline-brief";
const supported = (c: PluginComposerApi) => c.scope.kind === "thread" && !!c.scope.threadId && !c.isSubmitting;
function open({ composer }: ExperimentalComposerActionContext) {
  openBrief(composer);
}

export function openBrief(composer: PluginComposerApi) {
  if (supported(composer) && !composer.experimental_openPopup(id)) {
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

function InlineBrief() {
  const composer = useComposer();
  const [owner] = useState(() => ({
    key: composer.key, thread: composer.scope.kind === "thread" ? composer.scope.threadId : null,
  }));
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const same = () => composer.key === owner.key && composer.scope.kind === "thread" &&
    composer.scope.threadId === owner.thread;
  useLayoutEffect(() => {
    list.current?.querySelector("button")?.focus({ preventScroll: true });
  }, []);
  function choose(index: number) {
    if (done.current || !same() || !supported(composer)) return;
    done.current = true;
    try {
      const text = requests[index]!;
      // Append outside the selection. BB keeps its mentions, attachments and
      // model selection, including when this pane was remounted with a draft.
      // BB's block mode trims trailing draft whitespace, including Markdown
      // line breaks. Add the separator ourselves and keep the original exact.
      const draft = composer.text;
      const gap = !draft || draft.endsWith("\n\n") ? "" : draft.endsWith("\n") ? "\n" : "\n\n";
      if (!draft.trimEnd().endsWith(text)) composer.insert(gap + text, { at:"end" });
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
  if (!same()) return <p role="status" className="sp-brief-menu">Chat changed. Reopen Inline brief here.</p>;
  return <div className="sp-brief-menu" ref={list} onKeyDown={navigate} role="group" aria-label="Add to draft">
    <p>Add a request to your draft. You choose when to send.</p>
    {briefs.map((entry,index) =>
      <button key={entry.name} type="button" disabled={!supported(composer)} onClick={() => choose(index)}>
        <Icon name={entry.icon} className="size-4 shrink-0" />
        <span>{entry.name}<small>{entry.detail}</small></span>
      </button>)}
    {failed && <p role="alert">Couldn’t add the request. Check your draft and try again.</p>}
  </div>;
}
