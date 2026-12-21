import { useLayoutEffect, useRef, useState } from "react";
import { timecode, type Notes } from "@/lib/media-review";
import type { PreviewElement } from "@/lib/media-preview";
import {
  applyPreset, layerVisibility, makePreset, maxPresets, notesAt, poseAt, readPresets, writePresets,
  type Studio, type StudioPreset,
} from "@/lib/review-studio";
import { downloadPng, pngFilename, pngSize, renderPng } from "@/lib/studio-export";
import { Icon } from "./ui/icon";

type Settings = {
  studio: Studio; at: number; change: (studio: Studio) => void; pause: () => number;
};
type Props = Settings & {
  filename: string; url: string; notes: Notes; media: () => PreviewElement | null; stale: boolean;
  source?: { width: number; height: number };
};

function visibleParts(studio: Studio, notes: Notes, at: number) {
  const visible = layerVisibility(studio.layers);
  const rows = notesAt(notes.saved, notes.draft, at);
  return [
    visible("caption") && studio.text.trim() && poseAt(studio, at).opacity > 0 && "Caption",
    visible("ink") && rows.some(({ note }) => note.strokes?.length) && "Red pen",
    visible("pins") && rows.some(({ note }) => note.mark) && "Markers",
    visible("guides") && "Safe area",
  ].filter(Boolean).join(" · ");
}

export function StudioExport(props: Props) {
  const { studio, notes, at, change, filename, url, media, source, stale } = props;
  const [pending, busy] = useState(false);
  const [notice, report] = useState("");
  const request = useRef(false);
  useLayoutEffect(() => () => { request.current = false; }, [url, stale]);
  const { mode, edge } = studio.output;
  const size = source && pngSize(source.width, source.height, edge);
  const parts = visibleParts(studio, notes, at);
  const marked = mode === "marked";

  async function save() {
    const element = media();
    if (!element || request.current || stale) return;
    request.current = true;
    busy(true);
    report("");
    try {
      const time = props.pause();
      if (marked && !visibleParts(studio, notes, time)) {
        report("No visible markup at this time. Choose Clean or jump to a note.");
        return;
      }
      const result = await renderPng(element, url, studio, notes);
      if (!request.current || media() !== element) return;
      downloadPng(result.blob, pngFilename(filename, mode, result.time));
      report("Download started" + (result.time === undefined ? "" : " · " + timecode(result.time)));
    } catch {
      if (request.current) report("Couldn’t capture the frame. Let it finish loading, then try again.");
    } finally {
      if (request.current) { request.current = false; busy(false); }
    }
  }
  return <>
    <div className="sp-studio-line">
      <h3>Save a PNG</h3>
      {size && <span className="sp-studio-clock">{size.w} × {size.h}</span>}
    </div>
    <div role="group" aria-label="PNG content" className="sp-studio-choices">
      {(["clean", "marked"] as const).map(value => <button key={value} type="button" aria-pressed={mode === value}
        onClick={() => { report(""); change({ ...studio, output: { mode: value, edge } }); }}>
        {value === "clean" ? "Clean" : "Marked"}
      </button>)}
    </div>
    <p>{!marked ? "Source pixels only." : parts || "No visible markup here. Choose Clean or enable a layer."}</p>
    <label className="sp-studio-line">Long edge
      <select value={edge} onChange={e => {
        report(""); change({ ...studio, output: { mode, edge: Number(e.target.value) as typeof edge } });
      }}>
        <option value={4096}>Original · up to 4096 px</option>
        <option value={1920}>1920 px</option><option value={1280}>1280 px</option><option value={720}>720 px</option>
      </select>
    </label>
    <button className="sp-review-primary" type="button" onClick={() => void save()}
      disabled={pending || !size || stale || (marked && !parts)}>
      {pending ? "Preparing…" : marked ? "Download marked PNG" : "Download clean PNG"}
    </button>
    <p role="status">{stale ? "Reopen the source to export." : notice || "Full frame, never enlarged. Your original stays unchanged."}</p>
    <PresetTools {...props} />
  </>;
}

function PresetTools({ studio, change, pause }: Settings) {
  const [records, show] = useState(readPresets);
  const [name, type] = useState("");
  const [confirm, ask] = useState<StudioPreset>();
  const [status, report] = useState("");
  if (!records) return <p role="status">Device presets unavailable. You can still download a PNG.</p>;
  const taken = records.some(p => p.name.toLowerCase() === name.trim().toLowerCase());
  function commit(next: StudioPreset[], message: string) {
    ask(undefined);
    if (!records || !writePresets(records, next)) {
      show(readPresets());
      report("Couldn’t save. Check the list and device storage.");
      return;
    }
    show(next);
    type("");
    report(message);
  }
  return <div className="sp-studio-section">
    <h3>My presets</h3>
    <p>Reuse the style, layers and export settings on this device. Captions and keyframes stay with each review.</p>
    {records.map(p => <div className="sp-preset" key={p.name}>
      {p === confirm ? <>
        <button type="button" onClick={() => commit(records.filter(item => item !== p), "Preset deleted.")}>
          Delete {p.name}?
        </button>
        <button type="button" onClick={() => ask(undefined)}>Cancel</button>
      </> : <>
        <button type="button" title={"Apply " + p.name} onClick={() => {
          ask(undefined); change(applyPreset(studio, p)); report("Applied " + p.name + ".");
        }}>
          <i style={{ backgroundColor: p.look.color }} /><span>{p.name}</span>
          <small>{p.output.mode === "marked" ? "Marked" : "Clean"} · {p.output.edge}</small>
        </button>
        <button type="button" aria-label={"Delete preset " + p.name} onClick={() => ask(p)}>
          <Icon name="Trash2" className="size-3.5" />
        </button>
      </>}
    </div>)}
    {records.length === maxPresets ? <p>Remove a preset to save another.</p> :
      <div className="sp-studio-actions">
        <input aria-label="Preset name" placeholder="Preset name" maxLength={32} value={name} autoComplete="off"
          onChange={e => { type(e.target.value); report(""); }} />
        <button type="button" disabled={taken || !name.trim()} onClick={() =>
          commit([...records, makePreset(name, studio, pause())], "Preset saved.")}>Save preset</button>
      </div>}
    {(status || taken) && <p role="status">{taken ? "Choose a different preset name." : status}</p>}
  </div>;
}
