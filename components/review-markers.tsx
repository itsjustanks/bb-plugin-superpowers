import { timecode, type Note } from "@/lib/media-review";
import type { Studio } from "@/lib/review-studio";
import type { loopWindow } from "@/lib/review-timeline";

export function ReviewMarkers({ saved, fixed, duration, highlight, jump, range, keys, at, onSeek }: {
  saved: Note[]; fixed?: number[]; duration: number; highlight: number;
  keys?: Studio["keys"]; at: number; onSeek: (ms: number) => void;
  jump: (note: Note) => void; range: ReturnType<typeof loopWindow>;
}) {
  if (!duration) return null;
  const percent = (ms: number) => Math.min(100, ms / duration * 100) + "%";
  return <>
    {range && <span aria-hidden className="sp-loop-window">
      <i style={{ left: percent(range.start), width: percent(range.end - range.start) }} />
    </span>}
    {keys?.length ? <div className="sp-review-markers" role="group" aria-label="Motion markers" data-motion>
      {keys.map(key => {
        const label = "Timeline keyframe at " + timecode(key.at);
        return <button key={key.at} type="button" aria-label={label} title={label}
          aria-current={key.at === at} style={{ left: percent(key.at) }} disabled={key.at > duration}
          onClick={() => onSeek(key.at)}><i /></button>;
      })}
    </div> : !!saved.length && <div className="sp-review-markers" role="group" aria-label="Comment markers">
      {saved.map((note, index) => {
        if (note.at === null) return null;
        const done = fixed?.includes(note.id);
        const label = "Comment " + (index + 1) + " at " + timecode(note.at) + (done ? " · fixed" : "");
        return <button key={note.id} type="button" aria-label={label} title={label}
          aria-current={highlight === note.id} data-fixed={!!done} style={{ left: percent(note.at) }}
          onClick={() => jump(note)}><i /></button>;
      })}
    </div>}
  </>;
}
