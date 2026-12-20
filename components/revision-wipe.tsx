import { useLayoutEffect, useRef, useState } from "react";
import { fitFrame, type Note } from "@/lib/media-review";
import { hasInk } from "@/lib/review-ink";
import { Marker } from "./review-stage";
import { Ink } from "./review-ink";

type Props = {
  original: string | undefined;
  revision: string;
  note: Note;
  number: number;
  at: number | undefined;
  onDuration: (ms: number | undefined) => void;
};

// Two paused frames. The wipe clips the whole original, including its own
// letterbox and markup. Changing the divider must never seek a player.
function Frame({ src, label, at, note, number, fail, duration }: {
  src: string; label: string; at: number | undefined; note?: Note; number?: number;
  fail: () => void; duration?: Props["onDuration"];
}) {
  const surface = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [ratio, setRatio] = useState(0);
  const [size, resize] = useState<ReturnType<typeof fitFrame>>();
  const [missing, outside] = useState(false);
  useLayoutEffect(() => {
    const box = surface.current;
    if (!box || !note || !ratio) return;
    const fit = () => resize(fitFrame(box.clientWidth, box.clientHeight, ratio));
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [ratio, !!note]);
  function seek() {
    const el = video.current;
    if (!el || !Number.isFinite(el.duration) || at === undefined) return;
    const invalid = at < 0 || at > Math.round(el.duration * 1000);
    outside(invalid);
    if (!invalid) {
      try { el.currentTime = at / 1000; }
      catch { fail(); }
    }
  }
  useLayoutEffect(seek, [at, src]);
  return <div className="sp-cut-layer" ref={surface}>
    {at === undefined
      ? <img alt={label} src={src} draggable={false} onError={fail}
          onLoad={e => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
      : <video src={src} muted playsInline preload="auto" ref={video} aria-label={label} onError={fail}
          onLoadedMetadata={e => {
            const v = e.currentTarget;
            if (!Number.isFinite(v.duration) || v.duration <= 0) return fail();
            setRatio(v.videoWidth / v.videoHeight);
            duration?.(Math.round(v.duration * 1000));
            seek();
          }} />}
    {missing ? <span className="sp-cut-error">{label} time out of range</span> :
      note && size && <div className="sp-cut-ink" style={size}>
        {note.mark && <Marker mark={note.mark} active label={String(number)} />}
        {note.strokes?.map((stroke, i) => <Ink key={i} stroke={stroke} />)}
      </div>}
  </div>;
}

export function RevisionWipe({ original, revision, note, number, at, onDuration }: Props) {
  const [position, move] = useState(50);
  const [marks, showMarks] = useState(true);
  const [missing, fail] = useState(false);
  const [error, setError] = useState(false);
  const [local, setLocal] = useState<string>();
  useLayoutEffect(() => () => { if (local) URL.revokeObjectURL(local); }, [local]);
  const source = !missing && (local || original);
  const video = note.at !== null;
  const split = source ? position : 0;
  return <>
    <div className="sp-cut-stage">
      {error ? <p className="sp-cut-error" role="alert">Revision unavailable. Reopen it in BB.</p> :
        <Frame label="Revision" src={revision} at={at} duration={onDuration}
          fail={() => { setError(true); onDuration(undefined); }} />}
      {source && <div className="sp-cut-origin" style={{ clipPath: "inset(0 " + (100 - split) + "% 0 0)" }}>
        <Frame key={source} label="Original" src={source} at={note.at ?? undefined} note={marks ? note : undefined}
          number={number} fail={() => fail(true)} />
      </div>}
      {source && split > 0 && split < 100 && <span className="sp-cut-line" style={{ left: split + "%" }} />}
      {source && <input className="sp-cut-wipe" type="range" min={0} max={100} value={position}
        aria-label="Compare original and revision" aria-valuetext={position + "% original"}
        onChange={e => move(e.currentTarget.valueAsNumber)} />}
    </div>
    {source ? <div className="sp-cut-switch">
      <div role="group" aria-label="Comparison view">
        {(["Original", "Wipe", "Revision"] as const).map((name, i) =>
          <button key={name} type="button" aria-pressed={i === 1 ? split > 0 && split < 100 : split === (i ? 0 : 100)}
            onClick={() => move([100, 50, 0][i]!)}>{name}</button>)}
      </div>
      {(note.mark || hasInk(note)) && <label>
        <input type="checkbox" checked={marks} onChange={e => showMarks(e.currentTarget.checked)} /> Marks
      </label>}
    </div> : <div className="sp-cut-reload">
      <p>Showing the revision. Reopen the original in BB first, or choose the matching local file to compare. It stays on this device.</p>
      <input aria-label="Choose local original" type="file"
        accept={video ? "video/*" : "image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp"}
        onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!file || !(video ? file.type.startsWith("video/") : /^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(file.type))) return;
          setLocal(URL.createObjectURL(file));
          fail(false);
        }} />
      {missing && <p role="alert">Couldn’t load the original.</p>}
    </div>}
  </>;
}
