import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useComposer, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { invalidLesson } from "@/lib/thread-context";
import { appendToDraft } from "@/lib/composer-action";
import { MAX_CONTEXTS, MAX_NOTE, MAX_PURPOSE, type Details, type Notebook } from "@/lib/project-info";
import { infoFetch } from "./project-info-request";
import { Input } from "./ui/input";
import { ProjectChatOptions } from "./project-chat-options";
import { Icon } from "./ui/icon";

type Note = Notebook["notes"][number];
type Edit =
  | { kind: "purpose"; value: string }
  | { kind: "note"; id: string | null; title: string; body: string }
  | { kind: "remove"; id: string };
type Props = {
  projectId: string; threads: Thread[]; current?: Thread; inChat: boolean; onWriting: (writing: boolean) => void;
};

// Keep this subscription out of full project pages and collapsed notes.
function InsertContext({ current, note }: { current: Thread; note: Note }) {
  const composer = useComposer();
  const initial = useRef(composer.scope.kind === "thread" ? { ...composer.scope, key: composer.key } : null).current;
  if (!initial || initial.threadId !== current.id || initial.projectId !== current.projectId) return null;
  function insert() {
    try {
      if (initial && appendToDraft(composer, initial, note.title + "\n" + note.body)) {
        toast.success("Added to the draft in " + current.displayTitle);
        return;
      }
    } catch { /* The original editor may have closed. */ }
    toast.error("Reopen the original chat to add this context.");
  }
  return <button type="button" className="sp-pr-link" onClick={insert} disabled={composer.isSubmitting}>Add to draft</button>;
}

export function ProjectNotes({ projectId, threads, current, inChat, onWriting }: Props) {
  const [target, choose] = useState<string | null>(null);
  const [load, reload] = useState(0);
  const [result, set] = useState<Details | null>();
  const [edit, change] = useState<Edit>();
  const [selected, select] = useState<string>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const visible = !target || threads.some(t => t.id === target && t.projectId === projectId);
  const data = result?.projectId === projectId && result.threadId === target ? result : undefined;

  useLayoutEffect(() => { onWriting(!!edit); }, [edit, onWriting]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    set(undefined);
    void infoFetch({ action: "read", projectId, threadId: target }, signal)
      .then(value => { if (!signal.aborted) set(value); })
      .catch(() => { if (!signal.aborted) set(null); });
    return () => controller.abort();
  }, [projectId, target, load]);
  function begin(button: HTMLButtonElement, next: Edit) {
    opener.current = button;
    warn("");
    change(next);
  }
  function end() {
    change(undefined);
    warn("");
    requestAnimationFrame(() => {
      const button = opener.current;
      if (button?.isConnected && !button.disabled) button.focus({ preventScroll: true });
      else title.current?.focus({ preventScroll: true });
    });
  }
  async function save() {
    if (!edit || !data || !visible || lock.current) return;
    lock.current = true;
    wait(true);
    warn("");
    try {
      const { book, project, chat } = data;
      if (edit.kind === "purpose") {
        const previous = target ? chat : project;
        if (!previous) throw Error();
        const next = await infoFetch({ action: "purpose", projectId, threadId: target,
          purpose: edit.value, revision: previous.revision });
        set({ ...data, [target ? "chat" : "project"]: next });
      } else {
        const revision = book.revision;
        const next = edit.kind === "remove"
          ? await infoFetch({ action: "delete", id: edit.id, projectId, revision })
          : await infoFetch({ action: "save", id: edit.id, projectId, revision, title: edit.title, body: edit.body });
        set({ ...data, book: next });
        select(edit.kind === "note" ? next.notes[0]?.id : undefined);
      }
      end();
      toast.success(edit.kind === "remove" ? "Context deleted" : edit.kind === "purpose"
        ? (target ? "Chat purpose saved" : "Project description saved") : "Context saved");
    } catch (reason) {
      warn(reason instanceof Error && reason.message === "409"
        ? "Another edit was saved. Copy your changes, cancel and refresh to review the latest version."
        : "Couldn’t confirm this change. Keep a copy of your edits and refresh before trying again.");
    } finally { lock.current = false; wait(false); }
  }

  function refresh() {
    if (!visible) choose(null);
    reload(n => n + 1);
  }
  if (!visible || result === null) return <p role="alert">
    {visible ? "Project context is unavailable." : "The selected chat is no longer available."}{" "}
    <button className="sp-pr-link" type="button" onClick={() => { end(); refresh(); }}>
      {visible ? "Try again" : "Return to project"}
    </button>
  </p>;
  if (!data) return <p role="status">Opening project context…</p>;
  const purpose = (target ? data.chat : data.project)?.purpose ?? "";
  const notes = data.book.notes;
  const unsafe = edit?.kind === "purpose" && invalidLesson({ doing:edit.value, avoid:"" });
  const duplicate = edit?.kind === "note" && notes.some(n => n.id !== edit.id && n.title.toLowerCase() === edit.title.trim().toLowerCase());
  const actions = (label: string, disabled = false) => <>
    {error && <p role="alert">{error}</p>}
    <div className="sp-pr-actions">
      <button type="button" disabled={busy} onClick={end}>Cancel</button>
      <button type="button" className="sp-pr-primary" disabled={busy || disabled || !!error} onClick={() => void save()}>
        {busy ? "Saving…" : label}
      </button>
    </div>
  </>;
  return <div className="sp-pr-panels sp-pr-notes">
    <section className="sp-pr-block">
      <div className="sp-pr-title">
        <h3 ref={title} tabIndex={-1}>Saved context</h3>
        <div className="sp-pr-actions">
          <button type="button" aria-label="Refresh saved context" disabled={!!edit} onClick={refresh}><Icon name="ArrowReloadHorizontal"/></button>
          <button type="button" className="sp-pr-primary" disabled={!!edit || notes.length >= MAX_CONTEXTS}
            onClick={e => begin(e.currentTarget, { kind: "note", id: null, title: "", body: "" })}>
            <Icon name="Plus"/>New context
          </button>
        </div>
      </div>
      {edit?.kind === "note" ? <div className="sp-note-editor">
        <label>Title<Input autoFocus value={edit.title} maxLength={80} placeholder="Release checklist" disabled={busy}
          onChange={e => change({ ...edit, title: e.target.value })}/></label>
        {duplicate && <p role="alert">Choose a different title for this context.</p>}
        <label>Context<textarea value={edit.body} disabled={busy} maxLength={MAX_NOTE}
          placeholder="Details to reuse in project chats" onChange={e => change({ ...edit, body: e.target.value })}/></label>
        <small>{edit.body.length} / {MAX_NOTE} · Stored in Superpowers for this project</small>
        {actions("Save context", duplicate || !edit.title.trim() || !edit.body.trim())}
      </div> : <>
        <p>Keep notes for this project. Choose which ones to add to a chat.</p>
        {notes.length >= MAX_CONTEXTS && <small>All {MAX_CONTEXTS} notes are in use. Edit or delete one to make room.</small>}
        <ul>{notes.map(note => <li key={note.id}>
          <button className="sp-note-open" type="button" disabled={edit?.kind === "remove"}
            aria-expanded={selected === note.id} onClick={() => select(selected === note.id ? undefined : note.id)}>
            <Icon name="FileText"/><strong>{note.title}</strong><Icon name={selected === note.id ? "ChevronDown" : "ChevronRight"}/>
          </button>
          {selected === note.id && <div className="sp-note-content">
            <p>{note.body}</p>
            {edit?.kind === "remove" && edit.id === note.id ? <>
              <p>Delete this saved context from the project? Copies in chats will remain.</p>
              {actions("Delete context")}
            </> : <div className="sp-note-tools">
              {inChat && current && <InsertContext key={current.id} current={current} note={note}/>}
              <button className="sp-pr-link" type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(note.title + "\n" + note.body); toast.success("Context copied"); }
                catch { toast.error("Select the text to copy it."); }
              }}>Copy</button>
              <button className="sp-pr-link" type="button" disabled={!!edit}
                onClick={e => begin(e.currentTarget, { ...note, kind: "note" })}>Edit</button>
              <button className="sp-pr-link" type="button" disabled={!!edit}
                onClick={e => begin(e.currentTarget, { kind: "remove", id: note.id })}>Delete</button>
            </div>}
          </div>}
        </li>)}</ul>
      </>}
    </section>
    <section className="sp-pr-block">
      <div className="sp-pr-title">
        <h3>{target ? "Chat purpose" : "Project description"}</h3>
        <button className="sp-pr-link" type="button" disabled={!!edit}
          onClick={e => begin(e.currentTarget, { kind: "purpose", value: purpose })}>
          {purpose ? "Edit" : "Add"} {target ? "purpose" : "description"}
        </button>
      </div>
      {!!threads.length && <select value={target ?? ""} disabled={!!edit} aria-label="Describe project or chat"
        onChange={e => choose(e.target.value || null)}>
        <ProjectChatOptions threads={threads} empty="This project" current={current?.id}/>
      </select>}
      {edit?.kind === "purpose" ? <div className="sp-note-editor">
        <label>{target ? "Purpose" : "Description"}<textarea autoFocus rows={3} maxLength={MAX_PURPOSE} placeholder="What work belongs here?"
          disabled={busy} value={edit.value} onChange={e => change({ ...edit, value: e.target.value.replace(/[\r\n]+/g, " ") })}/></label>
        <small>Bots with directory access can read this label. Keep private details in saved context.</small>
        {unsafe && <p role="alert">{unsafe}</p>}
        {actions((edit.value.trim() ? "Save " : "Clear ")+(target ? "purpose" : "description"), !!unsafe || edit.value.trim() === purpose)}
      </div> : <>
        {purpose && <p className="sp-note-purpose">{purpose}</p>}
        <small>Helps pinned bots with directory access find the right {target ? "chat" : "project"}.</small>
      </>}
    </section>
  </div>;
}
