import { useEffect, useRef, useState } from "react";
import {
  askForLessons, cleanGuidance, emptyGuidance, guidanceText, hasOverlap, invalidLesson, LESSON_LIMIT,
  type ChatKey, type ContextBook, type Guidance, type Lessons,
} from "@/lib/thread-context";
import { contextRequest, ContextUsage, MemoryNotes, when } from "./context-readings";
import { Icon } from "./ui/icon";

export type Suggestion = { selected: string; fromMessage:number } | Lessons;
type Props = ChatKey & { add?: (text:string) => void; jump?: (seq:number) => void; suggestion?: Suggestion };
type Tab = "Preferences" | "Memory" | "Usage";

function LessonSuggestion({ suggestion, append }: {
  suggestion: Suggestion; append: (value: Lessons) => void;
}) {
  if ("selected" in suggestion) return <div className="sp-notes-proposal">
    <small>Selected text · Not saved</small>
    <blockquote>{suggestion.selected}</blockquote>
    <div className="sp-notes-actions">
      <button type="button" onClick={() => append({doing:suggestion.selected,avoid:""})}>Add to Do</button>
      <button type="button" onClick={() => append({doing:"",avoid:suggestion.selected})}>Add to Avoid</button>
    </div>
  </div>;
  return <div className="sp-notes-proposal">
    <small>Suggested changes · Not saved</small>
    {suggestion.doing && <span><strong>Do</strong> {suggestion.doing}</span>}
    {suggestion.avoid && <span><strong>Avoid</strong> {suggestion.avoid}</span>}
    <button type="button" onClick={() => append(suggestion)}>Add to notes for review</button>
  </div>;
}

export function ThreadContext({threadId,projectId,add,jump,suggestion}:Props) {
  return <ContextPanel key={JSON.stringify([threadId,projectId])} {...{threadId,projectId,add,jump,suggestion}} />;
}

function ContextPanel({threadId,projectId,add,jump,suggestion}:Props) {
  const chat = {threadId,projectId};
  const [tab, select] = useState<Tab>("Preferences");
  const [version, reload] = useState(0);
  const [book, loaded] = useState<ContextBook>();
  const [form, edit] = useState<Guidance>(emptyGuidance);
  const [proposal, suggest] = useState(suggestion);
  const [origin, setOrigin] = useState<number>();
  const [busy, saving] = useState(false);
  const [notice, say] = useState("");
  const [error, warn] = useState("");
  const [confirm, clearing] = useState(false);
  const doingRef = useRef<HTMLTextAreaElement>(null);
  const avoidRef = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);

  function apply(next: ContextBook) {
    loaded(next);
    setOrigin(undefined);
    edit(cleanGuidance(next.revisions[0] ?? emptyGuidance));
    clearing(false);
  }
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    warn(""); say(""); loaded(undefined);
    void contextRequest<ContextBook>({threadId,projectId},{action:"read"},signal)
      .then(data => { if (!signal.aborted) apply(data); })
      .catch(e => {
        if (!signal.aborted) warn(e.message === "403" ? "Only the BB owner can open these notes." : "Couldn’t open preferences for this chat.");
      });
    return () => { controller.abort(); request.current?.abort(); };
  }, [threadId,projectId,version]);

  const current = book?.revisions[0];
  const prior = cleanGuidance(current ?? emptyGuidance);
  const cleaned = cleanGuidance(form);
  const text = guidanceText(cleaned);
  const problem = invalidLesson(form);
  const dirty = prior.avoid !== cleaned.avoid || prior.doing !== cleaned.doing || prior.enabled !== cleaned.enabled;

  async function write(action:"save" | "clear") {
    if (!book || busy || (action === "save" && (problem || !dirty || !text))) return;
    const controller = new AbortController();
    request.current = controller;
    const {signal} = controller;
    saving(true); warn(""); say("");
    try {
      const next = await contextRequest<ContextBook>(chat,{
        action,expected:current?.revision ?? null,...(action === "save" ? {
          ...cleaned, fromMessage:origin ?? (prior.doing === cleaned.doing && prior.avoid === cleaned.avoid ? current?.fromMessage : undefined),
        } : {}),
      },signal);
      if (signal.aborted) return;
      apply(next);
      suggest(undefined);
      say(action === "clear" ? "Notes and history cleared." : cleaned.enabled
        ? "Saved for the next session." : "Saved only in this chat’s notes.");
    } catch(e) {
      if (signal.aborted) return;
      warn(e instanceof Error && e.message === "409"
        ? "Preferences changed elsewhere. Copy your edits before reloading."
        : "Couldn’t confirm this change. Reload to check the saved notes.");
    } finally { if (!signal.aborted) saving(false); }
  }

  function update(patch: Partial<Guidance>) {
    edit({...form,...patch}); say(""); clearing(false);
  }
  function append(lesson: Lessons) {
    const join = (old:string,next:string) => [old.trim(),next.trim()].filter(Boolean).join("\n");
    update({doing:join(form.doing,lesson.doing),avoid:join(form.avoid,lesson.avoid)});
    setOrigin(proposal && "selected" in proposal ? proposal.fromMessage : undefined);
    suggest(undefined);
    (lesson.doing ? doingRef : avoidRef).current?.focus();
  }

  function source(seq?:number) {
    return seq && jump ? <button type="button" disabled={busy || dirty}
      onClick={() => jump(seq)}>Open source message</button> : null;
  }

  return <div className="sp-notes">
    <div className="sp-notes-tabs" role="group" aria-label="Chat context">
      {(["Preferences","Memory","Usage"] as const).map(label =>
        <button type="button" key={label} aria-pressed={label===tab} onClick={() => select(label)}>
          {label === "Preferences" ? <><span>Preferences</span><span>Notes</span></> : label}
        </button>)}
    </div>
    <div key={tab} className="sp-notes-body">
      {tab === "Memory" ? <MemoryNotes chat={chat} /> : tab === "Usage" ? <ContextUsage chat={chat} /> : <>
        {!book && !error && <p role="status">Opening chat preferences…</p>}
        {book && <>
          <div className="sp-notes-head sp-notes-stamp">
            <strong>{current ? "Saved " + when(current.changedAt) : "Only this chat"}</strong>
            {add && <button type="button" disabled={busy || dirty} onClick={() => add(askForLessons)}
              title="Add an editable request to your draft"><Icon name="Sparkles" className="size-4" />Ask what changed</button>}
          </div>
          {proposal && !busy && <LessonSuggestion suggestion={proposal} append={append} />}
          {!current && !proposal && <p>Keep the choices worth repeating. Ask for a review in your draft, or highlight a reply to save a preference.</p>}
          <div className="sp-notes-fields">
            {(["doing","avoid"] as const).map(key =>
              <label key={key}>
                <span>{key === "doing" ? "Do" : "Avoid"}
                  <small>{form[key].length} / {LESSON_LIMIT}</small></span>
                <textarea rows={3} ref={key === "doing" ? doingRef : avoidRef} value={form[key]} disabled={busy}
                  aria-label={key === "doing" ? "Do" : "Avoid"}
                  placeholder={key === "doing" ? "Keep the original crop and natural light" : "Heavy smoothing or extra props"}
                  onChange={e => update({[key]:e.target.value})} />
              </label>)}
          </div>
          {hasOverlap(form) && <p className="sp-notes-overlap" role="status">The same line appears under Do and Avoid. Check which one still applies.</p>}
          <label className="sp-notes-enable">
            <input type="checkbox" checked={form.enabled} disabled={busy || !book.canContribute}
              onChange={e => update({enabled:e.target.checked})} />
            <span>Include in new sessions of this chat</span>
          </label>
          <p>{book.canContribute ? "An open session can keep earlier instructions. Use the draft for changes you need now."
            : "This BB version supports manual drafts only."} Leave out secrets.</p>
          {problem && <p role="alert">{problem}</p>}
          <div className="sp-notes-actions">
            <button type="button" data-primary disabled={!!problem || !dirty || !text || busy || !!error}
              onClick={() => void write("save")}>{busy ? "Saving…" : form.enabled ? "Save & include" : "Save notes"}</button>
            {add && <button type="button" disabled={busy || !text || !!problem || dirty} title={dirty ? "Save your edits first" : undefined}
              onClick={() => add(text)}>Use in draft</button>}
            {dirty && <button type="button" disabled={busy} onClick={() => {
              update(prior); setOrigin(undefined); suggest(suggestion);
            }}>Reset edits</button>}
          </div>
          {!dirty && source(current?.fromMessage)}
          {notice && <p role="status">{notice}</p>}
        </>}
        {error && <div role="alert"><p>{error}</p>
          <button type="button" disabled={busy} onClick={() => reload(v => v+1)}>
            {book ? "Discard edits and reload" : "Try again"}</button></div>}
        {book && current && <>
          <details>
            <summary>Session guidance · {current.enabled ? "On" : "Off"}</summary>
            {current.enabled && <div className="sp-notes-preview">{guidanceText(current)}</div>}
            <p>{book.offered ? (book.offered.revision === current.revision ? "This version" : "An earlier version") +
              " was offered to BB " + when(book.offered.at) + ". Delivery to the model isn’t confirmed."
              : "No handoff recorded since the plugin started."}</p>
          </details>
          {book.revisions.length > 1 && <details>
            <summary>Earlier versions · {book.revisions.length-1}</summary>
            <ul className="sp-notes-list">
              {book.revisions.slice(1).map(r => <li key={r.revision}>
                <small>{when(r.changedAt)} · {r.enabled ? "Guidance on" : "Notes only"}</small>
                {r.doing && <span><strong>Do</strong> {r.doing}</span>}
                {r.avoid && <span><strong>Avoid</strong> {r.avoid}</span>}
                <button type="button" disabled={dirty || busy} onClick={() => {
                  update({doing:r.doing,avoid:r.avoid});
                  setOrigin(r.fromMessage);
                  doingRef.current?.focus();
                }}>Review this version</button>
                {source(r.fromMessage)}
              </li>)}
            </ul>
          </details>}
          {confirm ? <div className="sp-notes-proposal">
            <p>Clear this chat’s saved preferences and all versions? Shared BB memories stay as they are.</p>
            <div className="sp-notes-actions">
              <button type="button" disabled={busy} onClick={() => clearing(false)}>Cancel</button>
              <button type="button" disabled={busy} data-delete onClick={() => void write("clear")}>Clear permanently</button>
            </div>
          </div> : <button type="button" disabled={busy} data-clear onClick={() => clearing(true)}>Clear notes and history</button>}
        </>}
      </>}
    </div>
  </div>;
}
