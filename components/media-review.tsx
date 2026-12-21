import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { ComposerAttachment } from "@get-bb/plugin-sdk/app";
import type { DraftOwner } from "@/lib/composer-action";
import { useMarkedReview } from "@/hooks/use-marked-review";
import { hasInk, maxStrokes, type Stroke } from "@/lib/review-ink";
import { markedTimes, maxFrames } from "@/lib/marked-frames";
import type { PreviewElement } from "@/lib/media-preview";
import { InkTools } from "./review-ink";
import {
  describeMark, emptyNotes, maxNotes, openComments, plainReview, saveNote, timecode,
  type Note, type Notes, type ReviewTarget,
} from "@/lib/media-review";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { ReviewStage } from "./review-stage";
import { ReviewComparison } from "./review-comparison";
import { ReviewStudio, type StudioPage } from "./review-studio";
import { captionRequest, initialStudio, reveal, setPose, type Pose, type Studio } from "@/lib/review-studio";
import { loopWindow, mediaTime } from "@/lib/review-timeline";
import type { paintStudio } from "@/lib/studio-canvas";
import type { ReviewBook } from "@/hooks/use-review-book";
import { useDrawerKeyboardInset } from "./ui/responsive-overlay";
import { Icon } from "./ui/icon";

type Props = {
  dialogRef?: RefObject<HTMLDivElement | null>;
  target: Pick<ReviewTarget, "path" | "kind">;
  title?: string;
  picker?: ReactNode;
  url: string;
  start: number;
  notes: Notes;
  book?: ReviewBook;
  onPin?: () => Promise<string>;
  stale: boolean;
  onChange: (notes: Notes) => void;
  onAdd?: (at: number, notes: Notes, attachment?: ComposerAttachment, comparing?: boolean) => void;
  attachmentOwner?: () => DraftOwner | undefined;
  onClose: (at: number) => void;
};

export function ReviewDialog({ target, title, picker, url, start, notes, book, stale, onChange, onClose, onAdd, onPin, attachmentOwner, dialogRef }: Props) {
  const scope = usePortalScopeProps();
  const { draft, saved } = notes;
  const video = target.kind === "video";
  const filename = title ?? target.path.split("/").pop() ?? target.path;
  const [initial] = useState(draft.at ?? start);
  const [at, tick] = useState(initial);
  const [highlight, select] = useState(0);
  const [copyStatus, copied] = useState("");
  const [pen, choosePen] = useState(hasInk(draft));
  const [expanded, expand] = useState(false);
  const [showNotes, show] = useState(false);
  const [comparing, compare] = useState(false);
  const [page, setPage] = useState<StudioPage>();
  const [loop, setLoop] = useState<number>();
  const [rate, setRate] = useState(0);
  const [measured, measure] = useState<number>();
  const [source, setSource] = useState<{ width: number; height: number; duration?: number }>();
  const captionBox = useRef<ReturnType<typeof paintStudio>>(undefined);
  const studioButton = useRef<HTMLButtonElement>(null);
  const studio = notes.studio ?? initialStudio;
  const reposition = page === "Caption" || page === "Motion";
  const clean = page === "Export" && studio.output.mode === "clean";
  const open = openComments(notes);
  const mode = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const attachmentHint = useId();
  const [undone, setUndone] = useState<{ stroke: Stroke; at: number | null }[]>([]);
  const [include, setInclude] = useState(false);
  const share = useMarkedReview(url, attachmentOwner);
  const player = useRef<HTMLVideoElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const focusEditor = useRef(false);
  const localDialog = useRef<HTMLDivElement>(null);
  const dialog = dialogRef ?? localDialog;
  useDrawerKeyboardInset(dialog, true);
  const list = useRef<HTMLOListElement>(null);
  const sending = useRef(false);
  const hasContent = !!draft.text.trim() || hasInk(draft);
  const modified = !!draft.id || hasContent || !!draft.mark;
  const full = saved.length >= maxNotes && !draft.id;
  const ready = !modified || (hasContent && !full);
  const strokes = draft.strokes ?? [];
  const times = markedTimes(openComments(saveNote(notes)));
  const allowImage = !!attachmentOwner && !!onAdd && !stale && times.length > 0 && times.length <= maxFrames;
  const away = video && hasInk(draft) && draft.at !== null && Math.abs(draft.at - at) > 50;
  const atLimit = pen && strokes.length >= maxStrokes;
  // In the folded layout the notes tray hides the editor. Wait for React
  // to reveal it, while still inside the tap that opens the keyboard.
  useLayoutEffect(() => {
    if (!focusEditor.current) return;
    focusEditor.current = false;
    editor.current?.focus({ preventScroll: true });
  });
  const currentTime = () => player.current?.readyState ? Math.round(player.current.currentTime * 1000) : at;
  const pause = () => { player.current?.pause(); return currentTime(); };
  function tools(next?: StudioPage) {
    pause();
    expand(false);
    setPage(next);
    if (!next) studioButton.current?.focus({ preventScroll: true });
  }
  function switchMode(next: boolean) {
    pause();
    book?.flush();
    compare(next);
    mode.current?.focus({ preventScroll: true });
  }
  function clearReview() {
    if (!book?.clear()) return;
    select(0);
    setLoop(undefined);
    setUndone([]);
    show(false);
    choosePen(false);
    setInclude(false);
    copied("");
    share.clear();
    switchMode(false);
  }
  const seek = (ms: number, origin?: "comment" | "loop") => {
    const v = player.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.pause();
    const duration = Math.round(v.duration * 1000);
    const range = loopWindow(loop, duration);
    if (!origin) select(0);
    if (range && origin === "comment") setLoop(ms);
    else if (range && (ms < range.start || ms >= range.end)) setLoop(undefined);
    v.currentTime = mediaTime(ms, duration) / 1000;
    tick(Math.round(v.currentTime * 1000));
  };
  function change(next: Notes) {
    copied("");
    share.clear();
    if (include) {
      const frames = markedTimes(openComments(saveNote(next)));
      if (!frames.length || frames.length > maxFrames) setInclude(false);
    }
    onChange(next);
  }
  function updateStudio(next: Studio) {
    pause();
    change({ ...notes, studio: next });
  }
  function pose(patch: Partial<Pose>) {
    const value = setPose(studio, pause(), patch);
    if (value !== studio) updateStudio(reveal(value, "caption"));
  }
  function captionNote() {
    if (!studio.text.trim() || modified || full) return;
    const time = pause();
    const text = captionRequest(studio, time, captionBox.current);
    change(saveNote({ ...notes, draft: { id: 0, at: video ? time : null, text } }));
    select(notes.next);
    setUndone([]);
    tools();
    show(true);
    requestAnimationFrame(() => list.current?.lastElementChild?.scrollIntoView?.({ block: "nearest" }));
  }
  function edit(partial: Partial<Note>) {
    const time = pause();
    const value = { ...draft, at: video ? draft.at ?? time : null, ...partial };
    if (!value.text && !value.mark && !value.id && !hasInk(value)) value.at = null;
    const layer = partial.mark ? "pins" : partial.strokes?.length ? "ink" : undefined;
    change({ ...notes, draft: value, ...(layer && notes.studio ? { studio: reveal(studio, layer) } : {}) });
  }
  function draw(stroke: Stroke) {
    if (full || away || atLimit) return;
    setUndone([]);
    show(false);
    edit({ strokes: [...strokes, stroke], at: video ? (hasInk(draft) ? draft.at : pause()) : null });
  }
  function undo() {
    const stroke = strokes.at(-1);
    if (!stroke) return;
    setUndone([...undone, { stroke, at: draft.at }]);
    edit({ strokes: strokes.slice(0, -1) });
  }
  function redo() {
    const last = undone.at(-1);
    if (!last) return;
    setUndone(undone.slice(0, -1));
    if (last.at !== null) seek(last.at);
    edit({ strokes: [...strokes, last.stroke], at: last.at });
  }
  function jump(note: Note) {
    select(note.id);
    show(false);
    if (note.at !== null) seek(note.at, "comment");
  }
  function save() {
    if (!hasContent || full) return;
    const next = saveNote(notes);
    setUndone([]);
    show(false);
    change(next);
    select(draft.id || notes.next);
    if (!draft.id) requestAnimationFrame(() => list.current?.lastElementChild?.scrollIntoView?.({ block: "nearest" }));
    editor.current?.blur();
  }
  function add() {
    if (!onAdd || !ready || sending.current || share.pending) return;
    const time = pause(), pending = saveNote(notes);
    const commit = (image?: ComposerAttachment) => {
      sending.current = true;
      onAdd(time, pending, image);
    };
    if (include && allowImage) {
      const media = dialog.current?.querySelector<PreviewElement>(".sp-review-frame > :is(img, video)") ?? null;
      void share.attach(media, openComments(pending), commit);
    } else commit();
    // A successful append unmounts this dialog. No automatic retry on error.
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(plainReview(target, openComments(saveNote(notes))));
      copied("Notes copied");
    } catch { copied("Clipboard unavailable. Select the notes to copy them."); }
  }
  const draftTime = draft.at ?? at;
  return <Dialog.Root open onOpenChange={next => { if (!next) onClose(pause()); }}>
    <Dialog.Portal>
      <Dialog.Overlay {...scope} className="sp-review-shade" />
      <Dialog.Content ref={dialog} {...scope} className="sp-review" onCloseAutoFocus={e => e.preventDefault()}
        data-expanded={!comparing && expanded} data-comments={!page && showNotes && !!saved.length} data-studio={!!page}
        onEscapeKeyDown={e => {
          if (comparing) { e.preventDefault(); switchMode(false); }
          else if (e.target instanceof Element && e.target.matches(".sp-review-time input")) e.preventDefault();
          else if (expanded) { e.preventDefault(); expand(false); }
          else if (page) { e.preventDefault(); tools(); }
        }}
        onKeyDown={e => {
          e.stopPropagation();
          if (page || comparing || share.pending || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z" ||
              (e.target instanceof Element && e.target.matches("textarea, input, select"))) return;
          e.preventDefault();
          if (!away) e.shiftKey ? redo() : undo();
        }} onPointerDownOutside={e => e.preventDefault()}>
        <header className="sp-review-head">
          <Icon name="Edit" className="size-4" />
          <Dialog.Title title={target.path}>{filename}</Dialog.Title>
          {!comparing && picker && <div inert={share.pending}>{picker}</div>}
          <Dialog.Description>{page ? "Preview and export · Original unchanged" : comparing ? "Review the open edits against this revision" : pen ? "Draw on the frame · Undo one stroke at a time" :
            "Tap to pin · Drag to mark an area"}</Dialog.Description>
          {!comparing && <button type="button" ref={studioButton} className="sp-studio-toggle" aria-pressed={!!page}
            aria-label={page ? "Back to comments" : "Studio"} disabled={share.pending} onClick={() => tools(page ? undefined : "Caption")}
            title={page ? "Back to comments" : "Studio · Captions, layers and PNG downloads"}>
            <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" strokeWidth="1.75" stroke="currentColor" fill="none"
              strokeLinecap="round" strokeLinejoin="round">
              <path d={page ? "M20 12H4m7-7-7 7 7 7" : "m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"} />
            </svg>
            <span>{page ? "Comments" : "Studio"}</span>
          </button>}
          {book && !page && <button type="button" ref={mode} className="sp-review-mode" disabled={share.pending}
            onClick={() => switchMode(!comparing)}>{comparing ? "Annotate" : "Compare"}</button>}
          {!page && !comparing && !!saved.length && <button type="button" className="sp-review-comments-toggle" aria-expanded={showNotes} aria-label={"Notes (" + saved.length + ")"}
            aria-controls={listId} disabled={share.pending} onClick={() => show(!showNotes)}>
            <Icon name="MessageSquare" className="size-4" /><span>Notes</span>{saved.length}
          </button>}
          <Dialog.Close type="button" aria-label="Close review" title={book ? "Close review · Keep notes on this device" : "Close review · Keep notes in this tab"}>
            <Icon name="X" className="size-4" />
          </Dialog.Close>
        </header>
        {book && book.status !== "saved" && <p role="alert" className="sp-review-failure">{book.status === "conflict"
          ? "Saved notes changed elsewhere. Copy these edits before reopening."
          : "Device storage unavailable. Copy your edits before leaving."}</p>}
        {stale && comparing && <p className="sp-review-failure" role="alert">
          The preview or chat changed. Copy your edits or reopen the revision.
        </p>}
        {book && comparing && <ReviewComparison book={book} url={url} target={target} onPin={stale ? undefined : onPin}
          onClear={saved.length || modified || notes.studio || book.pairs.length ? clearReview : undefined}
          onAdd={!stale && onAdd ? edits => {
            if (sending.current) return;
            sending.current = true;
            onAdd(pause(), { ...emptyNotes(), saved: edits }, undefined, true);
          } : undefined} />}
        <div className="sp-review-body" hidden={comparing} inert={share.pending || comparing} aria-busy={share.pending}>
          <ReviewStage {...{ video, player, filename, url, at, draft, saved, highlight }} start={initial}
            studio={clean ? { ...studio, layers: { ...studio.layers, markup: false } } : studio} inStudio={!!page} fixed={notes.fixed} onJump={jump}
            captionBox={captionBox} onPosition={reposition ? pose : undefined}
            loop={loop} onLoop={setLoop} fps={rate || measured || 30} autoRate={!rate && !measured} onRate={measure}
            motion={page === "Motion"}
            onTiming={() => tools("Motion")} onSource={setSource}
            pen={pen} onStroke={draw} blocked={full || away || atLimit || share.pending}
            onTick={tick} onSeek={seek} onMark={mark => {
              if (full || away) return;
              setUndone([]);
              show(false);
              focusEditor.current = !expanded;
              edit({ mark, at: video ? (hasInk(draft) ? draft.at : pause()) : null });
            }}>
            {viewport => page ? null : <>
              {away ? <button type="button" className="sp-review-return"
                onClick={() => seek(draftTime)}>Return to drawing · {timecode(draftTime)}</button> :
                atLimit && <span className="sp-review-limit" role="status">Save this drawing to add more strokes.</span>}
              <InkTools {...viewport} pen={pen} onMode={mode => {
                pause();
                viewport.setPan(false);
                choosePen(mode);
                if (notes.studio) updateStudio(reveal(studio, mode ? "ink" : "pins"));
                show(false);
              }} undo={strokes.length && !away ? undo : undefined} redo={undone.length && !away ? redo : undefined}
                expanded={expanded} toggle={() => expand(!expanded)} />
            </>}
          </ReviewStage>
          {page ? <ReviewStudio {...{ video, page, studio, at, notes, seek, pause, pose, filename, url, stale,
            rate, setRate, measured, source }} select={tools} change={updateStudio}
            media={() => dialog.current?.querySelector<PreviewElement>(".sp-review-frame > :is(img, video)") ?? null}
            addNote={!full && !modified ? captionNote : undefined} /> :
          <div className="sp-review-rail">
            <div className="sp-review-summary">
              <h3>Comments <span>{notes.fixed?.length ? open.length + " open" : saved.length}</span></h3>
              {!!saved.length && <button type="button" disabled={!ready || !open.length && !hasContent} onClick={() => void copy()}>
                <Icon name="Copy" className="size-3.5" />{copyStatus === "Notes copied" ? "Copied" : notes.fixed?.length ? "Copy open" : "Copy notes"}
              </button>}
            </div>
            {!saved.length ? <div className="sp-review-empty">
              <strong>{video ? "Pause where you want an edit" : "Point out what to change"}</strong>
              <p>{video ? "Each note keeps its timecode. " : ""}Tap a spot, drag a box or use the red pen to draw.</p>
            </div> :
              <ol id={listId} ref={list} className="sp-review-notes" aria-label="Saved comments">
                {saved.map((note, i) => <li key={note.id} data-fixed={!!notes.fixed?.includes(note.id)}
                  data-active={highlight === note.id || note.id === draft.id}>
                  <button type="button" className="sp-review-jump" onClick={() => jump(note)}>
                    <span className="sp-review-number">{i + 1}</span>
                    <span>
                      {note.at !== null && <span className="sp-review-stamp">{timecode(note.at)}</span>}
                      {note.mark && <span className="sp-review-area" title={describeMark(note.mark)}>{note.mark.width ? "Area" : "Point"}</span>}
                      {hasInk(note) && <span className="sp-review-area sp-review-drawn">Red pen</span>}
                      {note.text && <span className="sp-review-comment">{note.text}</span>}
                    </span>
                  </button>
                  <button type="button" className="sp-note-check" disabled={draft.id === note.id}
                    title={notes.fixed?.includes(note.id) ? "Reopen note" : "Mark fixed"}
                    aria-label={(notes.fixed?.includes(note.id) ? "Reopen note " : "Mark note fixed ") + (i + 1)}
                    onClick={() => change({ ...notes, fixed: notes.fixed?.includes(note.id)
                      ? notes.fixed.filter(id => id !== note.id) : [...(notes.fixed ?? []), note.id] })}>
                    <Icon name="Check" className="size-3.5" />
                  </button>
                  <button type="button" aria-label={"Edit comment " + (i + 1)}
                    title={modified ? "Save or cancel the current comment first" : "Edit comment"}
                    disabled={modified} onClick={() => {
                      jump(note);
                      setUndone([]);
                      choosePen(hasInk(note));
                      focusEditor.current = true;
                      change({ ...notes, draft: note });
                    }}><Icon name="Edit" className="size-3.5" /></button>
                  <button type="button" aria-label={"Delete comment " + (i + 1)} title="Delete comment"
                    disabled={draft.id === note.id} onClick={() => {
                      if (saved.length === 1) show(false);
                      if (highlight === note.id) { select(0); setLoop(undefined); }
                      change({ ...notes, saved: saved.filter(n => n.id !== note.id), fixed: notes.fixed?.filter(id => id !== note.id) });
                    }}><Icon name="Trash2" className="size-3.5" /></button>
                </li>)}
              </ol>}
            <div className="sp-review-edit">
              {full ? <p>Up to {maxNotes} comments per review. Delete a comment to add another.</p> : <>
                <div className="sp-review-caption" data-modified={modified || pen}>
                  {video && <button type="button" className="sp-review-stamp" title="Jump to comment time"
                    onClick={() => seek(draftTime)}>{timecode(draftTime)}</button>}
                  {draft.mark ? <button type="button" title={describeMark(draft.mark)} aria-label="Remove mark"
                    onClick={() => edit({ mark: undefined })}>
                    {draft.mark.width ? "Area" : "Point"}<Icon name="X" className="size-3" />
                  </button> : !hasInk(draft) && <span>{pen ? "Draw on the " : "Whole "}{video ? "frame" : "image"}</span>}
                  {hasInk(draft) && <span className="sp-review-drawn">Red pen</span>}
                  {video && draft.at !== null && Math.abs(at - draft.at) > 50 &&
                    <button type="button" onClick={() => { setUndone([]); edit({ at: pause() }); }}>Use playhead</button>}
                </div>
                <textarea ref={editor} aria-label="Edit request" placeholder={hasInk(draft) ? "Add a note" : "What should change?"} rows={2}
                  value={draft.text} maxLength={2000} onFocus={pause} onChange={e => edit({ text: e.currentTarget.value })}
                  onKeyDown={e => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      save();
                    }
                  }} />
                <div className="sp-review-edit-buttons">
                  {modified && <button type="button" aria-label="Cancel" title="Cancel comment" onClick={() => {
                    setUndone([]); change({ ...notes, draft: emptyNotes().draft });
                  }}>
                    <span>Cancel</span><Icon name="X" className="sp-review-cancel-icon size-4" />
                  </button>}
                  <button type="button" disabled={!hasContent} onClick={save} className="sp-save-note"
                    title={draft.id ? "Save changes" : "Add comment"} aria-label={draft.id ? "Save changes" : "Add comment"}>
                    <Icon name={draft.id ? "Check" : "Plus"} className="size-3.5" />
                    <span>{draft.id ? "Save changes" : "Add comment"}</span>
                  </button>
                </div>
              </>}
            </div>
            {share.failure && <p className="sp-review-failure" role="alert">{share.failure}</p>}
            {allowImage && copyStatus && <p role="status" className={copyStatus === "Notes copied" ? "sr-only" : "sp-review-failure"}>
              {copyStatus}
            </p>}
            <footer className="sp-review-footer">
              {allowImage ? <label className="sp-review-attach" title="Include a JPEG of the full marked frames in your BB draft">
                <input type="checkbox" aria-label="Attach drawing" aria-describedby={attachmentHint} checked={include}
                  onChange={e => { setInclude(e.target.checked); share.clear(); }} />
                <span>Attach drawing<small id={attachmentHint}>
                  {!include ? "Text only" : video ? times.length === 1 ? "1 full frame" : times.length + " full frames" : "Full image"}
                </small></span>
              </label> : <p role="status">{copyStatus || (stale ? "Preview changed. Copy your notes to keep them." :
                times.length > maxFrames ? "Text only above " + maxFrames + " marked frames." :
                notes.fixed?.length ? open.length ? "Only open comments." : "All notes fixed." :
                onAdd ? "Adds an editable draft." : "Copy notes to share them.")}</p>}
              {onAdd && !stale ? <button type="button" disabled={!ready || (!open.length && !hasContent)}
                className="sp-review-primary" onClick={add}>Add to chat<Icon name="ArrowRight" className="size-4" /></button> :
                <button type="button" disabled={!ready || (!open.length && !hasContent)}
                  className="sp-review-primary" onClick={() => void copy()}>Copy review</button>}
            </footer>
          </div>}
        </div>
        {share.pending && <div className="sp-review-progress" role="status">Preparing drawing…</div>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
