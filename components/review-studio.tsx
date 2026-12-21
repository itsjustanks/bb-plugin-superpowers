import { useId, useLayoutEffect, useRef, useState } from "react";
import { timecode, type Notes } from "@/lib/media-review";
import type { PreviewElement } from "@/lib/media-preview";
import {
  anchorOptions, fonts, keyAvailable, maxCaption, maxKeys, palettes, poseAt, removeKey, reveal, setPose,
  type LayerId, type Pose, type Studio,
} from "@/lib/review-studio";
import { frameRates, rateText } from "@/lib/review-timeline";
import { Icon } from "./ui/icon";
import { StudioExport } from "./studio-export";

export type StudioPage = "Caption" | "Motion" | "Layers" | "Export";
type Controls = {
  studio: Studio; at: number; change: (next: Studio) => void;
};
type Props = Controls & {
  page: StudioPage; select: (page: StudioPage) => void;
  video: boolean; rate: number; measured?: number; setRate: (rate: number) => void;
  seek: (at: number) => void; pause: () => number; pose: (patch: Partial<Pose>) => void;
  addNote?: () => void; notes: Notes; filename: string;
  url: string; media: () => PreviewElement | null; stale: boolean;
  source?: { width: number; height: number; duration?: number };
};

export function ReviewStudio(props: Props) {
  const { page, select, video, studio, at, change, pause } = props;
  const pages: StudioPage[] = video ? ["Caption", "Motion", "Layers", "Export"] : ["Caption", "Layers", "Export"];
  const id = useId();
  const nav = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    nav.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, [page]);
  const hidden = !studio.layers.markup || !studio.layers.caption;
  return <section className="sp-review-rail sp-studio" aria-label="Media Studio">
    <div className="sp-studio-tabs" role="tablist" aria-label="Studio tools" ref={nav}>
      {pages.map((item, i) => <button key={item} type="button" id={id + item} role="tab" aria-selected={item === page}
        aria-controls={id} tabIndex={item === page ? 0 : -1} onClick={() => select(item)} onKeyDown={event => {
          const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (!step && event.key !== "Home" && event.key !== "End") return;
          event.preventDefault();
          const index = step ? (i + step + pages.length) % pages.length : event.key === "Home" ? 0 : pages.length - 1;
          select(pages[index]!);
        }}>{item}</button>)}
    </div>
    <div className="sp-studio-body" key={page} role="tabpanel" tabIndex={0} id={id} aria-labelledby={id + page}>
      {hidden && (page === "Caption" || page === "Motion") && <button type="button" className="sp-studio-reveal"
        onClick={() => change(reveal(studio, "caption"))}>Show hidden caption</button>}
      {page === "Caption" && <CaptionTools {...props} />}
      {page === "Motion" && <MotionTools {...props} />}
      {page === "Layers" && <LayerTools {...{ studio, change }} />}
      {page === "Export" && <StudioExport {...{ studio, change, at, pause }} notes={props.notes}
        media={props.media} filename={props.filename} url={props.url} source={props.source} stale={props.stale} />}
    </div>
  </section>;
}

function CaptionTools({ studio, change, at, pose, pause, addNote, video, select, source }: Props) {
  const [palette, choose] = useState<keyof typeof palettes>("Signal");
  const current = poseAt(studio, at);
  const look = studio.look;
  const style = (value: Partial<Studio["look"]>) => change({ ...studio, look: { ...look, ...value } });
  const limited = !keyAvailable(studio, at);
  return <>
    <label className="sp-studio-field"><span>Caption<span>{studio.text.length} / {maxCaption}</span></span>
      <textarea aria-label="Caption text" value={studio.text} maxLength={maxCaption} rows={2}
        placeholder="Try a title on this frame" onFocus={pause} onChange={e => change({ ...studio, text: e.target.value })} />
    </label>
    <div className="sp-studio-pair">
      <label>Font
        <select value={look.font} style={{ fontFamily: fonts[look.font].family }}
          onChange={e => style({ font: e.target.value as typeof look.font })}>
          {Object.entries(fonts).map(([key, item]) =>
            <option key={key} value={key} style={{ fontFamily: item.family }}>{item.name}</option>)}
        </select>
      </label>
      <label>Backdrop
        <select value={look.backdrop} onChange={e => style({ backdrop: e.target.value as typeof look.backdrop })}>
          <option value="plate">Contrast</option><option value="outline">Outline</option><option value="none">None</option>
        </select>
      </label>
    </div>
    <div className="sp-studio-colours">
      <label>Palette<select value={palette} onChange={e => choose(e.target.value as typeof palette)}>
        {Object.keys(palettes).map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label title="Choose any caption colour" className="sp-studio-custom">
        <input type="color" aria-label="Custom caption colour" value={look.color} onChange={e => style({ color: e.target.value })} />
        {look.color.toUpperCase()}
      </label>
      <div role="group" aria-label="Caption colours" className="sp-studio-swatches">
        {palettes[palette].map(color => <button type="button" key={color} aria-label={"Use " + color} title={color}
          aria-pressed={look.color.toLowerCase() === color} onClick={() => style({ color })}>
          <span style={{ backgroundColor: color }} />
        </button>)}
      </div>
    </div>
    <div className="sp-studio-placement">
      <div className="sp-studio-field">Position
        <div className="sp-studio-anchors" role="group" aria-label="Caption position">
          {anchorOptions.map(({ label, position }) => <button type="button" key={label} aria-label={label} title={label}
            disabled={limited} aria-pressed={Math.hypot(position.x - current.x, position.y - current.y) < .001}
            onClick={() => pose(position)}><i /></button>)}
        </div>
      </div>
      <div>
        <label className="sp-studio-field"><span>Size <span>{Number(current.size.toFixed(1))}%</span></span>
          <input type="range" aria-label="Caption size" min="3" max="20" step=".5" value={current.size} disabled={limited}
            onChange={e => pose({ size: e.target.valueAsNumber })} />
        </label>
        <label className="sp-studio-field"><span>Opacity <span>{Math.round(current.opacity * 100)}%</span></span>
          <input type="range" aria-label="Caption opacity" min="0" max="100" value={Math.round(current.opacity * 100)}
            disabled={limited} onChange={e => pose({ opacity: e.target.valueAsNumber / 100 })} />
        </label>
      </div>
    </div>
    <p>{limited ? "Remove a keyframe in Motion to adjust a new time." :
      "Drag the caption on the preview or use the arrow keys." + (studio.keys.length ? " Changes set a keyframe here." : "")}</p>
    <div className="sp-studio-actions">
      {video && <button type="button" onClick={() => select("Motion")}>Motion · {studio.keys.length}</button>}
      <button type="button" className="sp-review-primary" disabled={!source || !addNote || !studio.text.trim()} onClick={addNote}>
        Add as comment
      </button>
    </div>
    {!source ? <p>Load the preview to add a caption comment.</p> :
      !addNote && <p>Save or cancel your current note and make room for a new one first.</p>}
  </>;
}

function MotionTools({ studio, at, change, rate, measured, setRate, seek, pause, select, source }: Props) {
  const active = studio.keys.find(k => k.at === at);
  const limited = !keyAvailable(studio, at);
  return <>
    <div className="sp-studio-line">
      <h3>Caption keyframes</h3>
      <span className="sp-studio-clock">{timecode(at)}</span>
    </div>
    <p>{!studio.text.trim() ? "Enter a caption to animate its position, size and opacity." :
      studio.keys.length ? "Move the playhead and drag the caption. Changes set a keyframe at that time." :
      "Set your first position here. Then move the playhead and drag the caption to its next position."}</p>
    {!studio.text.trim() ? <button type="button" onClick={() => select("Caption")}>Write a caption</button> :
      <button type="button" className="sp-review-primary" disabled={!source?.duration || limited} onClick={() => {
        if (active) { pause(); change(removeKey(studio, active.at)); }
        else change(setPose(studio, pause(), {}, true));
      }}>{active ? "Remove keyframe" : "Add keyframe"}</button>}
    {limited && <p role="status">Up to {maxKeys} keyframes. Remove one to add another.</p>}
    {studio.keys.length > 0 && <>
      <label className="sp-studio-line">Transition
        <select value={studio.easing} onChange={e => change({ ...studio, easing: e.target.value as Studio["easing"] })}>
          <option value="linear">Linear</option><option value="smooth">Ease in &amp; out</option><option value="hold">Hold</option>
        </select>
      </label>
      <ol className="sp-studio-keys" aria-label="Caption keyframes">
        {studio.keys.map(k => <li key={k.at}>
          <button type="button" aria-current={at === k.at} aria-label={"Go to keyframe " + timecode(k.at)}
            disabled={!source?.duration || k.at > source.duration} onClick={() => seek(k.at)}>
            <i aria-hidden />{timecode(k.at)}<small>{Math.round(k.x * 100)}% · {Math.round(k.y * 100)}%</small>
          </button>
          <button type="button" aria-label={"Remove keyframe " + timecode(k.at)} onClick={() => change(removeKey(studio, k.at))}>
            <Icon name="X" className="size-3.5" />
          </button>
        </li>)}
      </ol>
    </>}
    <div className="sp-studio-section">
      <label className="sp-studio-line">Frame rate<select value={rate} onChange={e => { pause(); setRate(Number(e.target.value)); }}>
        <option value={0}>Auto</option>
        {frameRates.map(fps => <option key={fps} value={fps}>{rateText(fps)}</option>)}
      </select></label>
      <p>{rate ? "Stepping at " + rateText(rate) + "." : measured ? "Estimated " + rateText(measured) + " during playback." :
        "Play to estimate the rate. Steps use 30 fps until measured."} Variable-rate video may differ.</p>
    </div>
  </>;
}

const layerNames: Record<LayerId, string> = {
  markup: "All markup", caption: "Caption", ink: "Red pen", pins: "Comment markers", guides: "Safe area · 10%",
};
function LayerTools({ studio, change }: Pick<Controls, "studio" | "change">) {
  return <>
    <div className="sp-studio-layers">
      {(Object.keys(layerNames) as LayerId[]).map(id => <button key={id} type="button" role="switch"
        aria-checked={studio.layers[id]} disabled={id !== "markup" && !studio.layers.markup}
        onClick={() => change({ ...studio, layers: { ...studio.layers, [id]: !studio.layers[id] } })}>
        {layerNames[id]}<i aria-hidden />
      </button>)}
    </div>
    <p>Hide everything to check the source. Turn markup back on to restore the layers you chose.</p>
    <p>These switches affect the preview and marked PNGs. Comments and draft attachments stay separate.</p>
  </>;
}
