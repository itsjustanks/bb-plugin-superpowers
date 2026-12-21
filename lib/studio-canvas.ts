import { fonts, layerVisibility, poseAt, type Studio } from "./review-studio";
import type { Mark } from "./media-review";

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width <= width) { line = next; continue; }
      if (line) lines.push(line);
      line = "";
      // Keep a long URL, CJK sentence or emoji string inside the frame.
      const units = typeof Intl.Segmenter === "function"
        ? Array.from(new Intl.Segmenter().segment(word), part => part.segment) : Array.from(word);
      for (const unit of units) {
        if (line && ctx.measureText(line + unit).width > width) { lines.push(line); line = ""; }
        line += unit;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function contrastColor(hex: string) {
  const v = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  };
  return .2126 * v(1) + .7152 * v(3) + .0722 * v(5) > .179 ? "#090a0d" : "#ffffff";
}

// Work in a normalised space so zoom, drawer size, pixel density and the
// chosen output edge do not reflow the text. Shrink tall blocks as a unit.
export function paintStudio(ctx: CanvasRenderingContext2D, studio: Studio, at: number, w: number, h: number) {
  const visible = layerVisibility(studio.layers);
  if (visible("guides")) {
    ctx.save();
    const unit = Math.min(w, h) / 320;
    ctx.setLineDash([unit * 5, unit * 4]);
    ctx.lineWidth = Math.max(1, unit);
    ctx.strokeStyle = "rgba(255,255,255,.92)";
    ctx.shadowColor = "#101114";
    ctx.shadowBlur = unit * 2;
    ctx.strokeRect(w * .1, h * .1, w * .8, h * .8);
    ctx.restore();
  }
  if (!visible("caption") || !studio.text.trim()) return;
  const { look } = studio;
  const pose = poseAt(studio, at);
  const short = Math.min(w, h), unit = short / 1000;
  const width = w * 1000 / short, height = h * 1000 / short;
  const size = pose.size * 10, pad = size * .32;
  ctx.save();
  ctx.font = "700 " + size + "px " + fonts[look.font].family;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const lines = wrap(ctx, studio.text.trim(), width * .92 - pad * 2);
  const blockWidth = Math.max(...lines.map(line => ctx.measureText(line).width)) + pad * 2;
  const lineHeight = size * 1.2, blockHeight = lines.length * lineHeight + pad;
  const fit = Math.min(1, height * .92 / blockHeight, width * .92 / blockWidth);
  const centre = (p: number, side: number, frame: number) =>
    Math.max(side * fit / 2, Math.min(frame - side * fit / 2, p * frame)) / frame;
  const x = centre(pose.x, blockWidth, width), y = centre(pose.y, blockHeight, height);
  ctx.translate(x * w, y * h);
  ctx.scale(unit * fit, unit * fit);
  ctx.globalAlpha = pose.opacity;
  const contrast = contrastColor(look.color);
  if (look.backdrop === "plate") {
    ctx.fillStyle = contrast + "e6";
    ctx.beginPath();
    ctx.roundRect(-blockWidth / 2, -blockHeight / 2, blockWidth, blockHeight, pad * .7);
    ctx.fill();
  }
  ctx.lineWidth = size * .11;
  ctx.lineJoin = "round";
  ctx.strokeStyle = contrast;
  ctx.fillStyle = look.color;
  lines.forEach((line, i) => {
    const offset = (i - (lines.length - 1) / 2) * lineHeight;
    if (look.backdrop === "outline") ctx.strokeText(line, 0, offset);
    ctx.fillText(line, 0, offset);
  });
  ctx.restore();
  return { x, y, width: blockWidth * fit / width, height: blockHeight * fit / height, size: pose.size * fit };
}

export function paintPin(ctx: CanvasRenderingContext2D, mark: Mark, label: string, w: number, h: number) {
  const radius = Math.min(w, h) * .026;
  const left = mark.x * w, top = mark.y * h;
  ctx.save();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = radius / 8;
  if (mark.width) {
    ctx.fillStyle = "rgba(36,121,237,.14)";
    ctx.fillRect(left, top, mark.width * w, mark.height * h);
    ctx.strokeRect(left, top, mark.width * w, mark.height * h);
  }
  const x = Math.min(w - radius, Math.max(radius, left));
  const y = Math.min(h - radius, Math.max(radius, top));
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#215fca";
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 " + radius + "px system-ui, sans-serif";
  ctx.fillText(label, x, y, radius * 1.65);
  ctx.restore();
}
