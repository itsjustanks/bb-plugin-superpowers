import { useEffect, useId, useState } from "react";
import type { ReviewBook } from "@/hooks/use-review-book";
import { describeMark, parseTimecode, plainReview, timecode, type Note, type ReviewTarget } from "@/lib/media-review";
import { editsForCut, initialAlignment, mappedTime, originalsFor, unchanged, type Alignment, type Original } from "@/lib/review-book";
import { hasInk } from "@/lib/review-ink";
import { RevisionWipe } from "./revision-wipe";
import { Icon } from "./ui/icon";

type Props = {
  book: ReviewBook;
  url: string;
  target: Pick<ReviewTarget, "path" | "kind">;
  onClear?: () => void;
  onPin?: () => Promise<string>;
  onAdd?: (open: Note[]) => void;
};

export function ReviewComparison({ book, url, target, onClear, onPin, onAdd }: Props) {
  const [originals] = useState(() => originalsFor(book.item));
  const [id, choose] = useState(() =>
    originals.find(o => o.record.revision === book.pairs[0]?.original)?.asset.id ?? originals[0]?.asset.id);
  const [clearing, confirm] = useState(false);
  const [pinning, busy] = useState(false);
  const [result, report] = useState("");
  async function pinFile() {
    if (!onPin || pinning) return;
    busy(true);
    try { report(await onPin()); }
    catch { report("Check this chat’s pinned outputs."); }
    finally { busy(false); }
  }
  const original = originals.find(o => o.asset.id === id);
  const name = (path: string) => path.split(/[\\/]/).at(-1) || path;
  const label = (path: string) => originals.some(o => o.asset.label !== path && name(o.asset.label) === name(path))
    ? path : name(path);
  const footer = <div className="sp-cut-storage">
    {clearing ? <>
      <strong>Clear notes, Studio edits and comparisons for this revision on this device?</strong>
      <button type="button" onClick={() => confirm(false)}>Cancel</button>
      <button type="button" onClick={onClear}>Clear this review</button>
    </> : <>
      <span>Reviews stay on this device.</span>
      {result ? <span role="status">{result}</span> : onPin &&
        <button type="button" onClick={() => void pinFile()} disabled={pinning}><Icon name="Pin" className="size-3.5" />Pin file</button>}
      {onClear && <button type="button" onClick={() => confirm(true)}>Clear review…</button>}
    </>}
  </div>;
  if (!original) return <div className="sp-cut-intro">
    <div>
      <Icon name="Layers" className="size-6" />
      <h3>Compare two versions</h3>
      <p>Save a comment on the original, then open a different {target.kind} in this chat and choose Compare.</p>
      <p>Keep each version as a separate file or message. BB previews are only available while the media is open or recently viewed.</p>
    </div>
    {footer}
  </div>;
  return <div className="sp-cut">
    <div className="sp-cut-pair">
      <label>Original
        <select aria-label="Original review" title={original.asset.label} value={id}
          onChange={e => { choose(e.currentTarget.value); confirm(false); }}>
          {originals.map(o => <option key={o.asset.id} value={o.asset.id}>{label(o.asset.label)}</option>)}
        </select>
      </label>
      <span>Revision<strong title={book.item.label}>{name(book.item.label)}</strong></span>
    </div>
    <Comparison key={original.asset.id} {...{ book, url, target, original, onAdd }} />
    {footer}
  </div>;
}

function Comparison({ book, url, target, original, onAdd }: Omit<Props, "onClear"> & { original: Original }) {
  const { revision, notes } = original.record;
  const pair = book.pairs.find(p => p.original === revision) ?? initialAlignment(revision);
  const [index, select] = useState(() => Math.max(0, notes.saved.findIndex(n => !pair.fixed.includes(n.id))));
  const [duration, setDuration] = useState<number>();
  const [time, typeTime] = useState<string>();
  const [adjusting, adjust] = useState(false);
  const timeId = useId();
  const [notice, notify] = useState("");
  const [stale, invalidate] = useState(false);
  const note = notes.saved[index]!;
  const mapped = mappedTime(note, pair);
  const proposed = time === undefined || duration === undefined ? undefined : parseTimecode(time, duration);
  const pending = time !== undefined && proposed !== mapped;
  const { open, outside, ready } = editsForCut(notes, pair, duration);
  const playable = duration !== undefined && duration > 0;
  const blocked = stale || book.status === "conflict";
  const canAdd = !blocked && !pending && ready.length > 0;
  const timeLabel = (v: number) => (v < 0 ? "−" : "") + timecode(Math.abs(v));
  const outsideTime = mapped !== null && playable && (mapped < 0 || mapped > duration);

  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if ((!e.key || e.key === original.asset.id) && !unchanged(original)) invalidate(true);
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [original]);
  function fresh() {
    if (blocked) return false;
    if (unchanged(original)) return book.current();
    invalidate(true);
    return false;
  }
  function commit(next: Alignment) {
    if (!fresh()) return;
    notify("");
    typeTime(undefined);
    book.align(next);
  }
  function align(all: boolean) {
    if (proposed === undefined || note.at === null || !pending) return;
    commit(all ? { ...pair, offset: proposed - note.at, adjustments: [] } :
      { ...pair, adjustments: [...pair.adjustments.filter(a => a.id !== note.id), { id: note.id, at: proposed }] });
    adjust(false);
  }
  function toggle(id: number) {
    if (pending) return;
    commit({ ...pair, fixed: pair.fixed.includes(id) ? pair.fixed.filter(v => v !== id) : [...pair.fixed, id] });
  }
  async function copy() {
    if (!canAdd || !fresh()) return;
    try {
      await navigator.clipboard.writeText(plainReview(target, ready));
      notify("Open edits copied");
    } catch { notify("Clipboard unavailable"); }
  }

  return <>
    <div className="sp-cut-preview">
      <RevisionWipe original={original.url} revision={url} note={note} number={index + 1}
        at={proposed ?? mapped ?? undefined} onDuration={setDuration} />
      {mapped !== null && note.at !== null && <>
        <button type="button" className="sp-cut-adjust" aria-expanded={adjusting || pending} aria-controls={timeId}
          onClick={() => { if (!pending) adjust(!adjusting); }} disabled={pending}>
          <span>{timecode(note.at)} → {timeLabel(mapped)}</span>
          <span>{adjusting || pending ? "Done" : "Adjust timing"}<Icon name={adjusting || pending ? "ChevronUp" : "ChevronDown"} className="size-3.5" /></span>
        </button>
        <div className="sp-cut-timing" id={timeId} data-open={adjusting || pending}>
        <div>
          <span>Original <strong>{timecode(note.at)}</strong></span>
          <label>Revision <input aria-label="Revision time" type="text" autoComplete="off" spellCheck={false} maxLength={18}
            value={time ?? timeLabel(mapped)} disabled={!playable || blocked} onFocus={e => e.currentTarget.select()}
            title="Enter seconds or mm:ss.sss" aria-invalid={time !== undefined ? proposed === undefined : outsideTime}
            onChange={e => { notify(""); typeTime(e.currentTarget.value); }} /></label>
        </div>
        <input type="range" aria-label="Seek revision" step="1" min={0} max={duration ?? 0}
          disabled={!playable || blocked} value={proposed ?? Math.max(0, Math.min(mapped, duration ?? 0))}
          aria-valuetext={timeLabel(proposed ?? mapped)}
          onChange={e => { notify(""); typeTime(timecode(e.currentTarget.valueAsNumber)); }} />
        {pending ? <>
          <div>
            <button type="button" onClick={() => typeTime(undefined)}>Cancel</button>
            <button type="button" disabled={blocked || proposed === undefined} onClick={() => align(true)}>Align all</button>
            <button type="button" className="sp-review-primary" disabled={blocked || proposed === undefined}
              onClick={() => align(false)}>Just this note</button>
          </div>
          <p role="status">{proposed === undefined ? "Enter a time from 0 to " + timecode(duration ?? 0) + "." :
            "Align all shifts every note and replaces individual timings."}</p>
        </> : <div>
          <p>{!playable ? "Waiting for the revision…" : outsideTime ? "Outside this cut. Choose a time or mark fixed." :
            "Move the playhead to realign notes."}</p>
          {(!!pair.adjustments.length || !!pair.offset) && <button type="button" disabled={blocked}
            onClick={() => commit({ ...pair, offset: 0, adjustments: [] })}>Reset timing</button>}
        </div>}
        </div>
      </>}
    </div>
    <div className="sp-cut-rail">
      <div className="sp-cut-summary">
        <h3>Original comments</h3>
        <span role="status">{open.length} open · {notes.saved.length - open.length} fixed</span>
      </div>
      <ol aria-label="Revision comments">
        {notes.saved.map((row, i) => {
          const fixed = pair.fixed.includes(row.id);
          const at = mappedTime(row, pair);
          return <li key={row.id} data-active={i === index} data-fixed={fixed}>
            <button type="button" aria-pressed={i === index} className="sp-cut-note" disabled={pending}
              onClick={() => { select(i); typeTime(undefined); }}>
              <span className="sp-review-number">{fixed ? <Icon name="Check" className="size-3.5" /> : i + 1}</span>
              <span>
                {row.at !== null && at !== null && <span className="sp-review-stamp">{timecode(row.at)} → {timeLabel(at)}</span>}
                {playable && outside.includes(row.id) && <small>Outside cut</small>}
                {row.mark && <span title={describeMark(row.mark)}>{row.mark.width ? "Area" : "Point"}</span>}
                {hasInk(row) && <span className="sp-review-drawn">Red pen</span>}
                {row.text && <span className="sp-review-comment">{row.text}</span>}
              </span>
            </button>
            <button type="button" disabled={blocked || pending}
              aria-label={(fixed ? "Reopen comment " : "Mark fixed ") + (i + 1)}
              onClick={() => toggle(row.id)}>{fixed ? "Reopen" : "Mark fixed"}</button>
          </li>;
        })}
      </ol>
      {stale && <p role="alert" className="sp-review-failure">The original changed. Reopen Compare to review the latest notes.</p>}
      {notice && <p role="status">{notice}</p>}
      <footer className="sp-review-footer">
        {!open.length ? <strong>All edits fixed for this revision</strong> :
          outside.length && playable && !pending ? <p>Realign or mark each out-of-range note fixed to continue.</p> : <>
            <button type="button" disabled={!canAdd} onClick={() => void copy()}>Copy open</button>
            {onAdd && <button type="button" className="sp-review-primary" disabled={!canAdd}
              onClick={() => { if (canAdd && fresh()) onAdd(ready); }}>Add open to chat<Icon name="ArrowRight" className="size-4" /></button>}
          </>}
      </footer>
    </div>
  </>;
}
