import { memo } from "react";
import { inkColor, strokePath, type Stroke } from "@/lib/review-ink";

// Both the screen path and the export stay legible against light and dark media.
export const Ink = memo(function Ink({ stroke }: { stroke: Stroke }) {
  const d = strokePath(stroke);
  return <svg className="sp-review-stroke" viewBox="0 0 1000 1000" preserveAspectRatio="none"
    aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} stroke="#fffc" vectorEffect="non-scaling-stroke" strokeWidth="4.5" />
    <path d={d} stroke={inkColor} vectorEffect="non-scaling-stroke" strokeWidth="3" />
  </svg>;
});

type Props = {
  pen: boolean;
  onMode: (pen: boolean) => void;
  undo?: () => void;
  redo?: () => void;
  expanded: boolean;
  toggle: () => void;
  zoomed: boolean;
  moving: boolean;
  setPan: (value: boolean) => void;
  zoom: () => void;
};

const paths = {
  mark: "M4 10V5a1 1 0 0 1 1-1h5m4 0h5a1 1 0 0 1 1 1v5m0 4v5a1 1 0 0 1-1 1h-5m-4 0H5a1 1 0 0 1-1-1v-5 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  pen: "M2 17C6 8 14 1 14 5 14 9 5 19 8 19c2 0 8-9 9-8 1 1-3.5 7-1 7 2 0 4-3 6-4",
  undo: "M9 5 3 11l6 6M3 11h11a7 7 0 0 1 7 7v1",
  redo: "m15 5 6 6-6 6m6-6H10a7 7 0 0 0-7 7v1",
  expand: "M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6",
  shrink: "M10 4v6H4m16 0h-6V4m0 16v-6h6M4 14h6v6",
  zoom: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6M7 10h6m-3-3v6",
  fit: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6M7 10h6",
  pan: "M8 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7c-3 0-5-1-7-4l-3-5a1.7 1.7 0 0 1 2.5-2L8 14Z",
};

function Glyph({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke={name === "pen" ? "#ff565c" : "currentColor"} strokeLinecap="round"
    strokeLinejoin="round" strokeWidth={name === "pen" ? 2.5 : 1.8}>
    <path d={paths[name]} />
  </svg>;
}

export function InkTools({ pen, onMode, undo, redo, expanded, toggle, zoomed, moving, setPan, zoom }: Props) {
  return <div className="sp-review-inkbar" data-zoomed={zoomed} role="group" aria-label="Drawing tools">
    <div className="sp-review-modes">
      <button type="button" aria-label="Mark" aria-pressed={!pen && !moving} onClick={() => onMode(false)}
        title="Tap for a point or drag a box"><Glyph name="mark" />Mark</button>
      <button type="button" aria-pressed={pen && !moving} onClick={() => onMode(true)}
        aria-label="Red pen" title="Draw with the red pen"><Glyph name="pen" />Pen</button>
      {zoomed && <button type="button" aria-pressed={moving} onClick={() => setPan(!moving)}
        aria-label="Pan media" title="Move with one finger or use the arrow keys"><Glyph name="pan" /></button>}
    </div>
    <button type="button" disabled={!undo} onClick={undo} aria-label="Undo stroke"
      title="Undo stroke"><Glyph name="undo" /></button>
    <button type="button" disabled={!redo} onClick={redo} aria-label="Redo stroke"
      title="Redo stroke"><Glyph name="redo" /></button>
    <button type="button" onClick={zoom} aria-label={zoomed ? "Fit media" : "Zoom in"}
      title={zoomed ? "Fit media" : "Zoom in · Pinch with two fingers to adjust"}>
      <Glyph name={zoomed ? "fit" : "zoom"} />
    </button>
    <button type="button" aria-label={expanded ? "Return to review" : "Expand media"} aria-pressed={expanded}
      onClick={toggle} title={expanded ? "Return to review" : "Expand media"}>
      <Glyph name={expanded ? "shrink" : "expand"} />
    </button>
  </div>;
}
