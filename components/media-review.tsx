import { useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  describeMark, emptyNotes, maxNotes, plainReview, saveNote, timecode,
  type Note, type Notes, type ReviewTarget,
} from "@/lib/media-review";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { ReviewStage } from "./review-stage";
import { useDrawerKeyboardInset } from "./ui/responsive-overlay";
import { Icon } from "./ui/icon";

type Props = {
  target: Pick<ReviewTarget, "path" | "kind">;
  title?: string;
  picker?: ReactNode;
  url: string;
  start: number;
  notes: Notes;
  stale: boolean;
  onChange: (notes: Notes) => void;
  onAdd?: (at: number, notes: Notes) => void;
  onClose: (at: number) => void;
};

export function ReviewDialog({ target, title, picker, url, start, notes, stale, onChange, onClose, onAdd }: Props) {
  const scope = usePortalScopeProps();
  const { draft, saved } = notes;
  const video = target.kind === "video";
  const filename = title ?? target.path.split("/").pop() ?? target.path;
  const [at, tick] = useState(start);
  const [highlight, select] = useState(0);
  const [copyStatus, copied] = useState("");
  const player = useRef<HTMLVideoElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useDrawerKeyboardInset(dialog, true);
  const list = useRef<HTMLOListElement>(null);
  const sending = useRef(false);
  const hasText = draft.text.trim().length > 0;
  const modified = !!draft.id || hasText || !!draft.mark;
  const full = saved.length >= maxNotes && !draft.id;
  const ready = !modified || (hasText && !full);
  const currentTime = () => player.current?.readyState ? Math.round(player.current.currentTime * 1000) : at;
  const pause = () => { player.current?.pause(); return currentTime(); };
  const seek = (ms: number) => {
    const v = player.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.pause();
    v.currentTime = Math.max(0, Math.min(v.duration, ms / 1000));
    tick(Math.round(v.currentTime * 1000));
  };
  function change(next: Notes) {
    copied("");
    onChange(next);
  }
  function edit(partial: Partial<Note>) {
    const time = pause();
    const value = { ...draft, at: video ? draft.at ?? time : null, ...partial };
    if (!value.text && !value.mark && !value.id) value.at = null;
    change({ ...notes, draft: value });
  }
  function jump(note: Note) {
    select(note.id);
    if (note.at !== null) seek(note.at);
  }
  function save() {
    if (!hasText || full) return;
    const next = saveNote(notes);
    change(next);
    select(draft.id || notes.next);
    if (!draft.id) requestAnimationFrame(() => list.current?.lastElementChild?.scrollIntoView?.({ block: "nearest" }));
    editor.current?.blur();
  }
  function add() {
    if (!onAdd || !ready || sending.current) return;
    sending.current = true;
    onAdd(pause(), saveNote(notes));
    // A successful append unmounts this dialog. No automatic retry on error.
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(plainReview(target, saveNote(notes).saved));
      copied("Notes copied");
    } catch { copied("Clipboard unavailable. Select the notes to copy them."); }
  }
  const draftTime = draft.at ?? at;
  return <Dialog.Root open onOpenChange={next => { if (!next) onClose(pause()); }}>
    <Dialog.Portal>
      <Dialog.Overlay {...scope} className="sp-review-shade" />
      <Dialog.Content ref={dialog} {...scope} className="sp-review" onCloseAutoFocus={e => e.preventDefault()}
        onEscapeKeyDown={e => {
          if (e.target instanceof Element && e.target.matches(".sp-review-time input")) e.preventDefault();
        }}
        onKeyDown={e => e.stopPropagation()} onPointerDownOutside={e => e.preventDefault()}>
        <header className="sp-review-head">
          <Icon name="Edit" className="size-4" />
          <Dialog.Title title={target.path}>{filename}</Dialog.Title>
          {picker}
          <Dialog.Description>Tap to pin · Drag to mark an area</Dialog.Description>
          <Dialog.Close type="button" aria-label="Close review" title="Close review · Keep notes in this tab">
            <Icon name="X" className="size-4" />
          </Dialog.Close>
        </header>
        <div className="sp-review-body">
          <ReviewStage {...{ video, player, filename, url, start, at, draft, saved, highlight }}
            onTick={tick} onSeek={seek} onMark={mark => {
              if (full) return;
              edit({ mark, at: video ? pause() : null });
              editor.current?.focus({ preventScroll: true });
            }} />
          <div className="sp-review-rail">
            <div className="sp-review-summary">
              <h3>Comments <span>{saved.length}</span></h3>
              {!!saved.length && <button type="button" disabled={!ready} onClick={() => void copy()}>
                <Icon name="Copy" className="size-3.5" />Copy notes
              </button>}
            </div>
            {!saved.length ? <div className="sp-review-empty">
              <strong>{video ? "Pause where you want an edit" : "Point out what to change"}</strong>
              <p>{video ? "Each note keeps its timecode. " : ""}Tap a spot, drag a box or leave a comment on the whole {video ? "frame" : "image"}.</p>
            </div> :
              <ol ref={list} className="sp-review-notes" aria-label="Saved comments">
                {saved.map((note, i) => <li key={note.id} data-active={highlight === note.id || note.id === draft.id}>
                  <button type="button" className="sp-review-jump" onClick={() => jump(note)}>
                    <span className="sp-review-number">{i + 1}</span>
                    <span>
                      {note.at !== null && <span className="sp-review-stamp">{timecode(note.at)}</span>}
                      {note.mark && <span className="sp-review-area" title={describeMark(note.mark)}>{note.mark.width ? "Area" : "Point"}</span>}
                      <span className="sp-review-comment">{note.text}</span>
                    </span>
                  </button>
                  <button type="button" aria-label={"Edit comment " + (i + 1)}
                    title={modified ? "Save or cancel the current comment first" : "Edit comment"}
                    disabled={modified} onClick={() => {
                      jump(note);
                      change({ ...notes, draft: note });
                      editor.current?.focus();
                    }}><Icon name="Edit" className="size-3.5" /></button>
                  <button type="button" aria-label={"Delete comment " + (i + 1)} title="Delete comment"
                    disabled={draft.id === note.id} onClick={() => {
                      change({ ...notes, saved: saved.filter(n => n.id !== note.id) });
                    }}><Icon name="Trash2" className="size-3.5" /></button>
                </li>)}
              </ol>}
            <div className="sp-review-edit">
              {full ? <p>Up to {maxNotes} comments per review. Add these to chat to start another.</p> : <>
                <div className="sp-review-caption">
                  {video && <button type="button" className="sp-review-stamp" title="Jump to comment time"
                    onClick={() => seek(draftTime)}>{timecode(draftTime)}</button>}
                  {draft.mark ? <button type="button" title={describeMark(draft.mark)} aria-label="Remove mark"
                    onClick={() => edit({ mark: undefined })}>
                    {draft.mark.width ? "Area" : "Point"}<Icon name="X" className="size-3" />
                  </button> : <span>Whole {video ? "frame" : "image"}</span>}
                  {video && draft.at !== null && Math.abs(at - draft.at) > 50 &&
                    <button type="button" onClick={() => edit({ at: pause() })}>Use playhead</button>}
                </div>
                <textarea ref={editor} aria-label="Edit request" placeholder="What should change?" rows={2}
                  value={draft.text} maxLength={2000} onFocus={pause} onChange={e => edit({ text: e.currentTarget.value })}
                  onKeyDown={e => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      save();
                    }
                  }} />
                <div className="sp-review-edit-buttons">
                  {modified && <button type="button" onClick={() => change({ ...notes, draft: emptyNotes().draft })}>
                    Cancel
                  </button>}
                  <button type="button" disabled={!hasText} onClick={save} className="sp-save-note">
                    <Icon name={draft.id ? "Check" : "Plus"} className="size-3.5" />
                    {draft.id ? "Save changes" : "Add comment"}
                  </button>
                </div>
              </>}
            </div>
            <footer className="sp-review-footer">
              <p role="status">{copyStatus || (stale ? "Preview changed. Copy your notes to keep them." :
                onAdd ? "Adds an editable draft." : "Copy notes to share them.")}</p>
              {onAdd && !stale ? <button type="button" disabled={!ready || (!saved.length && !hasText)}
                className="sp-review-primary" onClick={add}>Add to chat<Icon name="ArrowRight" className="size-4" /></button> :
                <button type="button" disabled={!ready || (!saved.length && !hasText)}
                  className="sp-review-primary" onClick={() => void copy()}>Copy review</button>}
            </footer>
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
