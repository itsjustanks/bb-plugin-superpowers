import {
  useRef, useState, type PointerEvent, type ReactNode, type RefObject,
} from "react";
import {
  markBetween, relativePoint, type Mark, type Note, type Point,
} from "@/lib/media-review";
import { extendStroke, type Stroke } from "@/lib/review-ink";
import { keyAvailable, layerVisibility, nearFrame, notesAt, poseAt, setPose, type Studio } from "@/lib/review-studio";
import { loopWindow } from "@/lib/review-timeline";
import { useReviewClock } from "@/hooks/use-review-clock";
import { useReviewZoom } from "@/hooks/use-review-zoom";
import { Ink } from "./review-ink";
import { ReviewTransport } from "./review-transport";
import { StudioOverlay, type CaptionBox } from "./studio-overlay";

export type StageProps = {
  video: boolean;
  player: RefObject<HTMLVideoElement | null>;
  filename: string;
  url: string;
  at: number;
  start: number;
  draft: Note;
  saved: Note[];
  fixed?: number[];
  studio: Studio;
  inStudio: boolean;
  captionBox: CaptionBox;
  onPosition?: (point: Point) => void;
  onJump: (note: Note) => void;
  loop?: number;
  onLoop: (at?: number) => void;
  fps: number;
  autoRate: boolean;
  motion: boolean;
  onRate: (rate: number) => void;
  onTiming: () => void;
  onSource: (source?: { width: number; height: number; duration?: number }) => void;
  highlight: number;
  onTick: (ms: number) => void;
  onSeek: (ms: number, origin?: "loop") => void;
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

export function ReviewStage(props: StageProps) {
  const { video, player, at, draft, saved, onTick, onMark, studio, onPosition } = props;
  const [ratio, setRatio] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [playError, setPlayError] = useState(false);
  const [drag, setDrag] = useState<Mark>();
  const [line, setLine] = useState<Stroke>();
  const [placement, place] = useState<Point>();
  const pointer = useRef<{ id: number; start: Point; stroke?: Point[]; offset?: Point } | null>(null);
  const { frame: size, canvas, controls, arrows } = useReviewZoom(ratio, cancel);
  const ready = !!size && !failed;
  const range = loopWindow(props.loop, duration);
  const visible = layerVisibility(studio.layers);
  const caption = visible("caption") && !!studio.text.trim();
  const positioning = !!onPosition && caption && (!studio.keys.length || keyAvailable(studio, at));
  const blocked = props.inStudio ? !positioning : props.blocked;
  useReviewClock(player, playing, range, props.onRate);
  const update = (node: HTMLVideoElement) => onTick(Math.round(node.currentTime * 1000));
  function down(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0 || pointer.current || blocked) return;
    // A touch-generated mousedown after pointerup would focus the frame
    // again just as the comment editor opens the soft keyboard.
    e.preventDefault();
    player.current?.pause();
    const rect = e.currentTarget.getBoundingClientRect();
    const start = relativePoint(e.clientX, e.clientY, rect);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (positioning) {
      const box = props.captionBox.current;
      const hit = box && Math.abs(box.x - start.x) <= box.width / 2 && Math.abs(box.y - start.y) <= box.height / 2;
      const offset = hit ? { x: box.x - start.x, y: box.y - start.y } : { x: 0, y: 0 };
      pointer.current = { id: e.pointerId, start, offset };
      if (!hit) place(start);
      return;
    }
    pointer.current = { id: e.pointerId, start, stroke: props.pen ? [start] : undefined };
    if (props.pen) setLine([start]);
    else setDrag(markBetween(start, start, rect));
  }
  function move(e: PointerEvent<HTMLButtonElement>, final: boolean) {
    const drawing = pointer.current;
    if (!drawing || drawing.id !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height || blocked || positioning !== !!drawing.offset) return cancel();
    const point = relativePoint(e.clientX, e.clientY, rect);
    if (drawing.offset) {
      const target = { x: Math.max(0, Math.min(1, point.x + drawing.offset.x)),
        y: Math.max(0, Math.min(1, point.y + drawing.offset.y)) };
      if (!final) return place(target);
      cancel();
      onPosition?.(target);
      return;
    }
    if (props.pen !== !!drawing.stroke) return cancel();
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
    place(undefined);
  }
  function interrupted(e: PointerEvent<HTMLButtonElement>) {
    if (pointer.current?.id === e.pointerId) cancel();
  }
  function togglePlayback() {
    const v = player.current;
    if (!v) return;
    setPlayError(false);
    if (!v.paused) v.pause();
    else {
      if (range && (v.currentTime * 1000 < range.start || v.currentTime * 1000 >= range.end)) {
        v.currentTime = range.start / 1000;
      }
      void v.play().catch(() => { if (v.paused && !v.seeking) setPlayError(true); });
    }
  }
  const rows = playing ? [] : notesAt(saved, draft, at);
  const visibleDraft = drag ?? (nearFrame(draft.at, at) && draft.mark);
  return <div className="sp-review-stage">
    <div className="sp-review-canvas" {...canvas} data-pan={controls.moving}>
      {failed ? <p role="alert">Can’t display this {video ? "video" : "image"}. You can still copy your notes or add general feedback.</p> :
        <div className="sp-review-frame" style={size ?? { width: "100%", height: "100%" }}>
          {video ? <video ref={player} src={props.url} aria-label={props.filename} playsInline preload="auto"
            muted={muted} onError={() => { props.onSource(); setFailed(true); }}
            onLoadedMetadata={e => {
              const v = e.currentTarget;
              if (!Number.isFinite(v.duration) || !v.videoWidth || !v.videoHeight) return setFailed(true);
              setRatio(v.videoWidth / v.videoHeight);
              setDuration(Math.round(v.duration * 1000));
              props.onSource({ width: v.videoWidth, height: v.videoHeight, duration: Math.round(v.duration * 1000) });
              if (props.start > 0) v.currentTime = Math.min(v.duration, props.start / 1000);
              update(v);
            }} onTimeUpdate={e => update(e.currentTarget)} onSeeked={e => update(e.currentTarget)}
            onEnded={e => {
              if (range && e.currentTarget.ended && !e.currentTarget.closest("[inert]")) {
                e.currentTarget.currentTime = range.start / 1000;
                togglePlayback();
              }
            }}
            onPlay={() => setPlaying(true)} onPause={e => { setPlaying(false); update(e.currentTarget); }}
          /> : <img src={props.url} alt={props.filename} draggable={false}
            onLoad={e => {
              const { naturalWidth: width, naturalHeight: height } = e.currentTarget;
              setRatio(width / height);
              props.onSource({ width, height });
            }}
            onError={() => { props.onSource(); setFailed(true); }} />}
          {size && (caption || visible("guides")) && <StudioOverlay width={size.width} height={size.height}
            studio={placement ? setPose(studio, at, placement) : studio} at={at} box={props.captionBox}
            playback={playing && caption && studio.keys.length > 1 ? player.current : undefined}
            editing={!playing && positioning && !controls.moving} />}
          {ready && <button type="button" className="sp-review-surface" disabled={blocked && !controls.moving}
            data-positioning={positioning} data-studio={props.inStudio}
            onKeyDown={e => {
              if (!positioning || controls.moving) return arrows(e);
              if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
              e.preventDefault();
              const { x, y } = props.captionBox.current ?? poseAt(studio, at);
              const step = e.shiftKey ? .05 : .01;
              onPosition?.({ x: Math.max(0, Math.min(1, x + (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0))),
                y: Math.max(0, Math.min(1, y + (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0))) });
            }}
            aria-label={controls.moving ? "Pan media with a drag or arrow keys." : positioning ? "Move caption with a drag or arrow keys. Press Enter to centre." :
              props.inStudio ? "Media preview" : props.pen ? "Draw on media. Press Enter for a red dot in the centre." :
              "Place comment on media. Press Enter for the centre, or drag to mark an area."}
            onContextMenu={e => e.preventDefault()}
            onMouseDown={e => e.preventDefault()} onPointerDown={down}
            onPointerMove={e => move(e, false)} onPointerUp={e => move(e, true)}
            onPointerCancel={interrupted} onLostPointerCapture={interrupted}
            onClick={e => {
              if (e.detail !== 0 || controls.moving || blocked) return;
              if (positioning) return onPosition?.({ x: .5, y: .5 });
              if (props.pen) props.onStroke([{ x: .5, y: .5 }]);
              else onMark({ x: .5, y: .5, width: 0, height: 0 });
            }}>
            {visible("ink") && rows.map(({ note }) =>
              note.strokes?.map((stroke, i) => <Ink key={note.id + "-" + i} stroke={stroke} />))}
            {line && <Ink stroke={line} />}
            {visible("pins") && rows.map(({ note, label }) => note !== draft && note.mark
              ? <Marker key={note.id} mark={note.mark} label={label} active={note.id === props.highlight} />
              : null)}
            {!playing && (visible("pins") || drag) && visibleDraft && <Marker mark={visibleDraft} label="+" active />}
          </button>}
        </div>}
      {!ready && !failed && <span role="status">Loading preview…</span>}
    </div>
    {playError && <div role="alert">Playback paused. Press Play to try again.</div>}
    {video && !failed && <ReviewTransport {...props} {...{ duration, ready, playing, muted, setMuted, range, togglePlayback }} />}
    {props.inStudio && controls.zoomed && <button type="button" className="sp-review-return"
      onClick={controls.zoom}>Fit to frame</button>}
    {props.children(controls)}
  </div>;
}
