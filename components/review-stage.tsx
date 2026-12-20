import {
  useRef, useState, type PointerEvent, type ReactNode, type RefObject,
} from "react";
import {
  markBetween, parseTimecode, relativePoint, timecode, type Mark, type Note, type Point,
} from "@/lib/media-review";
import { Icon } from "./ui/icon";
import { extendStroke, type Stroke } from "@/lib/review-ink";
import { useReviewZoom } from "@/hooks/use-review-zoom";
import { Ink } from "./review-ink";

type StageProps = {
  video: boolean;
  player: RefObject<HTMLVideoElement | null>;
  filename: string;
  url: string;
  at: number;
  start: number;
  draft: Note;
  saved: Note[];
  highlight: number;
  onTick: (ms: number) => void;
  onSeek: (ms: number) => void;
  onMark: (mark: Mark) => void;
  pen: boolean;
  onStroke: (stroke: Stroke) => void;
  blocked: boolean;
  children: (viewport: ReturnType<typeof useReviewZoom>["controls"]) => ReactNode;
};

export function Marker({ mark, label, active }: { mark: Mark; label: string; active: boolean }) {
  const percent = (value: number) => value * 100 + "%";
  return <span className="sp-review-region" aria-hidden data-active={active} data-point={!mark.width}
    style={{ left: percent(mark.x), top: percent(mark.y), width: percent(mark.width), height: percent(mark.height) }}>
    <span style={{ transform: "translate(" + (mark.x > 0.85 ? "-100%" : mark.x < 0.15 ? "0%" : "-50%") +
      ", " + (mark.y > 0.85 ? "-100%" : mark.y < 0.15 ? "0%" : "-50%") + ")" }}>{label}</span>
  </span>;
}

function Playhead({ at, duration, onSeek, player, scrub }: Pick<StageProps, "at" | "onSeek" | "player"> & {
  duration: number;
  scrub: RefObject<HTMLInputElement | null>;
}) {
  const [value, setValue] = useState<string>();
  const cancel = useRef(false);
  const display = timecode(at);
  const time = parseTimecode(value ?? display, duration);
  const hint = "Enter seconds or mm:ss, up to " + timecode(duration);
  return <span className="sp-review-time">
    <input type="text" aria-label="Jump to time" title={hint} maxLength={18}
      disabled={!duration} spellCheck={false} autoComplete="off" enterKeyHint="go"
      value={value ?? display} aria-invalid={time === undefined}
      style={{ width: duration >= 3600000 ? "13.5ch" : "10.5ch" }}
      onFocus={e => {
        cancel.current = false;
        player.current?.pause();
        e.currentTarget.select();
      }}
      onChange={e => {
        e.currentTarget.setCustomValidity("");
        setValue(e.currentTarget.value);
      }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
        e.preventDefault();
        cancel.current = e.key === "Escape";
        if (!cancel.current && time === undefined) {
          e.currentTarget.setCustomValidity(hint);
          e.currentTarget.reportValidity();
          return;
        }
        scrub.current?.focus({ preventScroll: true });
      }}
      onBlur={e => {
        if (!cancel.current && value !== undefined && time !== undefined && time !== at) onSeek(time);
        e.currentTarget.setCustomValidity("");
        setValue(undefined);
      }}
    />
    <span> / {timecode(duration)}</span>
  </span>;
}

export function ReviewStage(props: StageProps) {
  const { video, player, at, draft, saved, onTick, onSeek, onMark } = props;
  const scrub = useRef<HTMLInputElement>(null);
  const [ratio, setRatio] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [playError, setPlayError] = useState(false);
  const [drag, setDrag] = useState<Mark>();
  const [line, setLine] = useState<Stroke>();
  const pointer = useRef<{ id: number; start: Point; stroke?: Point[] } | null>(null);
  const { frame: size, canvas, controls, arrows } = useReviewZoom(ratio, cancel);
  const ready = !!size && !failed;
  const update = (node: HTMLVideoElement) => onTick(Math.round(node.currentTime * 1000));
  function down(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0 || pointer.current || props.blocked) return;
    // A touch-generated mousedown after pointerup would focus the frame
    // again just as the comment editor opens the soft keyboard.
    e.preventDefault();
    player.current?.pause();
    const rect = e.currentTarget.getBoundingClientRect();
    const start = relativePoint(e.clientX, e.clientY, rect);
    pointer.current = { id: e.pointerId, start, stroke: props.pen ? [start] : undefined };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (props.pen) setLine([start]);
    else setDrag(markBetween(start, start, rect));
  }
  function move(e: PointerEvent<HTMLButtonElement>, final: boolean) {
    const drawing = pointer.current;
    if (!drawing || drawing.id !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height || props.blocked || props.pen !== !!drawing.stroke) return cancel();
    const point = relativePoint(e.clientX, e.clientY, rect);
    if (drawing.stroke) {
      for (const p of e.nativeEvent.getCoalescedEvents?.() ?? []) {
        extendStroke(drawing.stroke, relativePoint(p.clientX, p.clientY, rect), rect);
      }
      extendStroke(drawing.stroke, point, rect);
      if (!final) return setLine(drawing.stroke.slice());
      cancel();
      props.onStroke(drawing.stroke);
      return;
    }
    const mark = markBetween(drawing.start, point, rect);
    if (!final) return setDrag(mark);
    cancel();
    onMark(mark);
  }
  function cancel() {
    pointer.current = null;
    setDrag(undefined);
    setLine(undefined);
  }
  function interrupted(e: PointerEvent<HTMLButtonElement>) {
    if (pointer.current?.id === e.pointerId) cancel();
  }
  function togglePlayback() {
    const v = player.current;
    if (!v) return;
    setPlayError(false);
    if (!v.paused) v.pause();
    else void v.play().catch(() => { if (v.paused && !v.seeking) setPlayError(true); });
  }
  const near = (time: number | null) => time === null || Math.abs(time - at) <= 50;
  const visibleDraft = drag ?? (near(draft.at) && draft.mark);
  return <div className="sp-review-stage">
    <div className="sp-review-canvas" {...canvas} data-pan={controls.moving}>
      {failed ? <p role="alert">Can’t display this {video ? "video" : "image"}. You can still copy your notes or add general feedback.</p> :
        <div className="sp-review-frame" style={size ?? { width: "100%", height: "100%" }}>
          {video ? <video ref={player} src={props.url} aria-label={props.filename} playsInline preload="auto"
            muted={muted} onError={() => setFailed(true)}
            onLoadedMetadata={e => {
              const v = e.currentTarget;
              if (!Number.isFinite(v.duration) || !v.videoWidth || !v.videoHeight) return setFailed(true);
              setRatio(v.videoWidth / v.videoHeight);
              setDuration(Math.round(v.duration * 1000));
              if (props.start > 0) v.currentTime = Math.min(v.duration, props.start / 1000);
              update(v);
            }} onTimeUpdate={e => update(e.currentTarget)} onSeeked={e => update(e.currentTarget)}
            onPlay={() => setPlaying(true)} onPause={e => { setPlaying(false); update(e.currentTarget); }}
          /> : <img src={props.url} alt={props.filename} draggable={false}
            onLoad={e => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
            onError={() => setFailed(true)} />}
          {ready && <button type="button" className="sp-review-surface" disabled={props.blocked}
            onKeyDown={arrows}
            aria-label={controls.moving ? "Pan media with a drag or arrow keys." : props.pen ? "Draw on media. Press Enter for a red dot in the centre." :
              "Place comment on media. Press Enter for the centre, or drag to mark an area."}
            onContextMenu={e => e.preventDefault()}
            onMouseDown={e => e.preventDefault()} onPointerDown={down}
            onPointerMove={e => move(e, false)} onPointerUp={e => move(e, true)}
            onPointerCancel={interrupted} onLostPointerCapture={interrupted}
            onClick={e => {
              if (e.detail !== 0 || controls.moving) return;
              if (props.pen) props.onStroke([{ x: .5, y: .5 }]);
              else onMark({ x: .5, y: .5, width: 0, height: 0 });
            }}>
            {!playing && saved.map(note => note.id !== draft.id && near(note.at) &&
              note.strokes?.map((stroke, i) => <Ink key={note.id + "-" + i} stroke={stroke} />))}
            {!playing && near(draft.at) && draft.strokes?.map((stroke, i) => <Ink key={i} stroke={stroke} />)}
            {line && <Ink stroke={line} />}
            {!playing && saved.map((note, i) => note.id !== draft.id && note.mark && near(note.at)
              ? <Marker key={note.id} mark={note.mark} label={String(i + 1)} active={note.id === props.highlight} />
              : null)}
            {!playing && visibleDraft && <Marker mark={visibleDraft} label="+" active />}
          </button>}
        </div>}
      {!ready && !failed && <span role="status">Loading preview…</span>}
    </div>
    {playError && <div role="alert">Playback paused. Press Play to try again.</div>}
    {video && !failed && <div className="sp-review-player">
      <div className="sp-review-scrub">
        <input ref={scrub} type="range" aria-label="Video position" min="0" max={duration || 1} step="1"
          value={Math.min(at, duration)} disabled={!duration} aria-valuetext={timecode(at)}
          onKeyDown={e => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            onSeek(at + (e.shiftKey ? 1000 : 100) * (e.key === "ArrowLeft" ? -1 : 1));
          }} onChange={e => onSeek(e.target.valueAsNumber)} />
        {!!duration && <div className="sp-review-ticks" aria-hidden>{saved.map(n => n.at !== null ?
          <i key={n.id} style={{ left: Math.min(100, n.at / duration * 100) + "%" }} /> : null)}</div>}
      </div>
      <div className="sp-review-transport">
        <button type="button" disabled={!ready} onClick={togglePlayback} aria-label={playing ? "Pause" : "Play"}>
          <svg aria-hidden width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
            <path d={playing ? "M4 3h4v14H4zm8 0h4v14h-4z" : "M5 2.5 17 10 5 17.5z"} />
          </svg>
        </button>
        <button type="button" disabled={!ready} aria-label="Back 0.1 seconds" title="Back 0.1s"
          onClick={() => onSeek(at - 100)}><Icon name="ChevronLeft" className="size-4" /></button>
        <button type="button" disabled={!ready} aria-label="Forward 0.1 seconds" title="Forward 0.1s"
          onClick={() => onSeek(at + 100)}><Icon name="ChevronRight" className="size-4" /></button>
        <Playhead {...{ at, duration, onSeek, player, scrub }} />
        <button type="button" disabled={!ready} onClick={() => setMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"}>
          <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75">
            <path d="M3 9v6h4l5 4V5L7 9H3z" />
            <path d={muted ? "m16 9 6 6m0-6-6 6" : "M16 9q3 3 0 6m3-9q6 6 0 12"} />
          </svg>
        </button>
      </div>
    </div>}
    {props.children(controls)}
  </div>;
}
