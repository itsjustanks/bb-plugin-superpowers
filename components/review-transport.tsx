import { useRef, useState, type RefObject } from "react";
import { parseTimecode, timecode } from "@/lib/media-review";
import { loopWindow, rateText, stepFrame } from "@/lib/review-timeline";
import type { StageProps } from "./review-stage";
import { ReviewMarkers } from "./review-markers";
import { Icon } from "./ui/icon";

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

export function ReviewTransport(props: StageProps & {
  duration: number; ready: boolean; playing: boolean; muted: boolean; setMuted: (v: boolean) => void;
  range: ReturnType<typeof loopWindow>; togglePlayback: () => void;
}) {
  const { player, at, duration, ready, playing, muted, setMuted, range, togglePlayback, onSeek, fps } = props;
  const scrub = useRef<HTMLInputElement>(null);
  const frame = (direction: -1 | 1) => {
    const now = player.current ? Math.round(player.current.currentTime * 1000) : at;
    onSeek(stepFrame(now, direction, fps, duration));
  };
  const keys = props.motion ? props.studio.keys : undefined;
  const focus = props.motion ? undefined : props.saved.find(note => note.id === props.highlight)?.at;
  const loopLabel = range ? "Stop looping" : focus != null ? "Loop around selected comment" : "Loop around playhead";
  function loop() {
    if (range) return props.onLoop(undefined);
    const anchor = focus ?? (player.current ? Math.round(player.current.currentTime * 1000) : at);
    const next = loopWindow(anchor, duration);
    if (!next || !player.current) return;
    onSeek(next.start, "loop");
    props.onLoop(anchor);
    if (player.current.paused) togglePlayback();
  }
  return <div className="sp-review-player">
      <div className="sp-review-scrub" data-markers={!!(keys?.length || props.saved.length)}>
        <ReviewMarkers {...props} keys={keys} jump={props.onJump} />
        <input ref={scrub} type="range" aria-label="Video position" min="0" max={duration || 1} step="1"
          value={Math.min(at, duration)} disabled={!duration} aria-valuetext={timecode(at)}
          onKeyDown={e => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            onSeek(at + (e.shiftKey ? 1000 : 100) * (e.key === "ArrowLeft" ? -1 : 1));
          }} onChange={e => onSeek(e.target.valueAsNumber)} />
      </div>
      <div className="sp-review-transport">
        <button type="button" disabled={!ready} onClick={togglePlayback} aria-label={playing ? "Pause" : "Play"}>
          <svg aria-hidden width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
            <path d={playing ? "M4 3h4v14H4zm8 0h4v14h-4z" : "M5 2.5 17 10 5 17.5z"} />
          </svg>
        </button>
        <button type="button" disabled={!ready} aria-label="Previous frame" title={"Previous frame · " + rateText(fps)}
          onClick={() => frame(-1)}><Icon name="ChevronLeft" className="size-4" /></button>
        <button type="button" disabled={!ready} aria-label="Next frame" title={"Next frame · " + rateText(fps)}
          onClick={() => frame(1)}><Icon name="ChevronRight" className="size-4" /></button>
        <Playhead {...{ at, duration, onSeek, player, scrub }} />
        <button type="button" disabled={!ready} className="sp-frame-rate" aria-label="Set frame rate"
          title={props.autoRate ? "Play to estimate the rate · Steps currently use 30 fps" : "Frame stepping settings"}
          onClick={props.onTiming}>{props.autoRate ? "Auto fps" : rateText(fps)}</button>
        <button type="button" disabled={!ready} className="sp-loop" aria-label={loopLabel} aria-pressed={!!range}
          title={range ? loopLabel + " · " + range.label : loopLabel + " · up to 3 seconds"} onClick={loop}>
          <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 2l4 4-4 4M20 6H8a5 5 0 0 0-5 5v1m5 10-4-4 4-4m-4 4h12a5 5 0 0 0 5-5v-1" />
          </svg>
          <span>{range?.label ?? "Loop"}</span>
        </button>
        <button type="button" disabled={!ready} onClick={() => setMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"}>
          <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75">
            <path d="M3 9v6h4l5 4V5L7 9H3z" />
            <path d={muted ? "m16 9 6 6m0-6-6 6" : "M16 9q3 3 0 6m3-9q6 6 0 12"} />
          </svg>
        </button>
      </div>
    </div>;
}
