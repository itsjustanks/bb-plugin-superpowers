import { z } from "zod";
import { isToolcraftLayerVisibleInTree } from "./toolcraft/layer-visibility";
import { progressAt } from "./toolcraft/keyframe-easing";
import type { Note, Point } from "./media-review";

export const maxKeys = 64;
export const maxCaption = 240;
export const fonts = {
  system: { name: "System", family: "system-ui, sans-serif" },
  editorial: { name: "Editorial", family: "Georgia, 'Times New Roman', serif" },
  mono: { name: "Mono", family: "ui-monospace, 'Courier New', monospace" },
  rounded: { name: "Rounded", family: "ui-rounded, 'Arial Rounded MT Bold', system-ui, sans-serif" },
  display: { name: "Display", family: "Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif" },
};
export const palettes = {
  Signal: ["#ffffff", "#17191c", "#ff565c", "#ffc85c", "#96f2ce", "#82baff", "#cfb0ff"],
  Earth: ["#fff3dd", "#362520", "#cb5a3a", "#eba267", "#dad08f", "#98bea2", "#417878"],
  Neon: ["#effcff", "#17122b", "#ff69c9", "#ff8a46", "#e1ff51", "#38ffe3", "#9b88ff"],
};
const unit = z.number().min(0).max(1);
const pose = z.object({ x: unit, y: unit, size: z.number().min(3).max(20), opacity: unit });
const look = z.object({
  font: z.enum(["system", "editorial", "mono", "rounded", "display"]),
  color: z.string().regex(/^#[a-f0-9]{6}$/i),
  backdrop: z.enum(["plate", "outline", "none"]),
});
const layers = z.object({
  markup: z.boolean(), ink: z.boolean(), pins: z.boolean(), caption: z.boolean(), guides: z.boolean(),
});
const output = z.object({
  mode: z.enum(["clean", "marked"]),
  edge: z.union([z.literal(4096), z.literal(1920), z.literal(1280), z.literal(720)]),
});
const keys = z.array(pose.extend({ at: z.number().int().nonnegative() })).max(maxKeys)
  .refine(rows => rows.every((row, i) => i === 0 || rows[i - 1]!.at < row.at));
export const studioSchema = z.object({
  text: z.string().max(maxCaption), pose, look, layers, output, keys,
  easing: z.enum(["linear", "smooth", "hold"]),
});
export type Studio = z.infer<typeof studioSchema>;
export type Pose = Studio["pose"];
export type LayerId = keyof Studio["layers"];
export const initialStudio: Studio = {
  text: "", pose: { x: .5, y: .84, size: 8, opacity: 1 }, keys: [], easing: "linear",
  look: { font: "system", color: "#ffffff", backdrop: "plate" },
  layers: { markup: true, ink: true, pins: true, caption: true, guides: false },
  output: { mode: "marked", edge: 4096 },
};

export function layerVisibility(layers: Studio["layers"]) {
  const tree = Object.entries(layers).map(([id, visible]) =>
    ({ id, visible, parentGroupId: id === "markup" ? undefined : "markup" }));
  return (id: LayerId) => isToolcraftLayerVisibleInTree(tree, id);
}

export function reveal(studio: Studio, layer: LayerId): Studio {
  return { ...studio, layers: { ...studio.layers, markup: true, [layer]: true } };
}

// Use integer media milliseconds throughout. Seeking and playback evaluate
// the same track, independent of wall time, frame delivery or playback rate.
export function poseAt(studio: Studio, at: number): Pose {
  const { keys } = studio;
  if (!keys.length) return studio.pose;
  const i = keys.findIndex(row => row.at >= at);
  const b = keys[i < 0 ? keys.length - 1 : i]!;
  const a = i > 0 ? keys[i - 1]! : b;
  const t = a === b ? 0 : progressAt((at - a.at) / (b.at - a.at), studio.easing);
  // Keep constant boundary values (including max size) exact when an
  // interpolated pose becomes a new key or preset.
  const mix = (a: number, b: number) => t === 1 ? b : a + (b - a) * t;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), size: mix(a.size, b.size), opacity: mix(a.opacity, b.opacity) };
}

export function keyAvailable(studio: Studio, at: number) {
  return studio.keys.length < maxKeys || studio.keys.some(k => k.at === at);
}

export function setPose(studio: Studio, at: number, patch: Partial<Pose>, key = !!studio.keys.length): Studio {
  const next = { ...poseAt(studio, at), ...patch };
  if (!key) return { ...studio, pose: next };
  if (!keyAvailable(studio, at)) return studio;
  const keys = [...studio.keys.filter(k => k.at !== at), { ...next, at }].sort((a, b) => a.at - b.at);
  return { ...studio, keys };
}

export function removeKey(studio: Studio, at: number): Studio {
  return { ...studio, pose: poseAt(studio, at), keys: studio.keys.filter(k => k.at !== at) };
}

export function captionRequest(studio: Studio, at: number, layout?: Point & { size: number }) {
  const p = { ...poseAt(studio, at), ...layout };
  const percent = (v: number) => Math.round(v * 1000) / 10 + "%";
  return "Caption " + JSON.stringify(studio.text.trim()) + " · centre " + percent(p.x) + " across, " +
    percent(p.y) + " down · " + fonts[studio.look.font].name + ", " + studio.look.color +
    ", " + Math.round(p.size * 10) / 10 + "% of short edge, " + percent(p.opacity) +
    " opacity · " + (studio.look.backdrop === "none" ? "no backdrop" : studio.look.backdrop) + ".";
}

export function nearFrame(time: number | null, at: number) {
  return time === null || Math.abs(time - at) <= 50;
}

// The in-progress replacement for a note hides its saved version. The
// annotation layer and downloaded PNG use the same membership and labels.
export function notesAt(saved: Note[], draft: Note, at: number) {
  const rows = saved.flatMap((note, i) => note.id !== draft.id && nearFrame(note.at, at)
    ? [{ note, label: String(i + 1) }] : []);
  if (nearFrame(draft.at, at)) rows.push({ note: draft, label: "+" });
  return rows;
}

export const anchorOptions: { label: string; position: Point }[] = ["Top", "Centre", "Bottom"].flatMap((row, y) =>
  ["left", "centre", "right"].map((col, x) => ({
    label: (y === 1 && x === 1 ? row : row + " " + col),
    position: { x: [.1, .5, .9][x]!, y: [.16, .5, .84][y]! },
  })));

// Project settings explicitly. A preset has no file, owner, time, caption,
// annotation or keyframes. Its only user-authored string is the name.
const preset = z.object({
  name: z.string().trim().min(1).max(32), look, layers, output,
  size: pose.shape.size, opacity: unit,
});
export type StudioPreset = z.infer<typeof preset>;
export const maxPresets = 8;
const presetsSchema = z.array(preset).max(maxPresets);
const presetKey = "superpowers:media-presets:1";
export function makePreset(name: string, studio: Studio, at: number) {
  const { size, opacity } = poseAt(studio, at);
  return preset.parse({ name, look: studio.look, layers: studio.layers, output: studio.output, size, opacity });
}
export function applyPreset(studio: Studio, item: StudioPreset) {
  // Never move a key or overwrite animated values when changing a preset.
  const pose = studio.keys.length ? studio.pose : { ...studio.pose, size: item.size, opacity: item.opacity };
  return { ...studio, pose, look: item.look, layers: item.layers, output: item.output };
}
export function readPresets(): StudioPreset[] | undefined {
  try {
    const raw = localStorage.getItem(presetKey);
    return raw === null ? [] : raw.length <= 16384 ? presetsSchema.parse(JSON.parse(raw)) : undefined;
  } catch { return; }
}
export function writePresets(before: StudioPreset[], next: StudioPreset[]) {
  try {
    if (JSON.stringify(readPresets()) !== JSON.stringify(before)) return false;
    localStorage.setItem(presetKey, JSON.stringify(presetsSchema.parse(next)));
    return true;
  } catch { return false; }
}
