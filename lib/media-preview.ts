import type { ReviewTarget } from "./media-review";

export type PreviewElement = HTMLImageElement | HTMLVideoElement;
export type Preview = { element: PreviewElement; controls: HTMLElement; url: string };
export type RetainedPreview = Pick<Preview, "element" | "url"> & { viewer: PreviewElement };
const mediaSelector = "video[title],img[alt]";
const inactive = '[hidden],[inert],[aria-hidden="true"]';
const fileBody = '[data-testid="fm-opener-body"]';
const fileAction = '[data-testid="fm-open-location"]';
const nativeBody = "[data-file-preview-scroll-container]";
const originalBody = "[data-sp-original]";

// A plugin opener can live in a portaled drawer. Keep the exact tab and
// composer identity private, and never infer ownership from a filename alone.
const originals = new WeakMap<HTMLElement, string>();
export function bindOriginal(node: HTMLElement | null, key: string) {
  if (node) originals.set(node, key);
}
export type PreviewSource = "inline" | "panel" | { openerKey: string };

// Read only the existing native preview. Never resolve a user-entered URL or
// manufacture a file route. BB can use object URLs and signed file URLs.
export function previewUrl(element: PreviewElement) {
  const src = element.getAttribute("src");
  if (!src) return;
  return localPreviewUrl(src, element.baseURI);
}

// On a fold BB can remove the entire pane while keeping its tab selected.
// The mounted review must still show the exact same local capability.
export function retainedPreviewMatches(held: RetainedPreview) {
  return !held.element.isConnected && held.viewer.isConnected &&
    held.element.tagName === held.viewer.tagName &&
    previewUrl(held.element) === held.url && previewUrl(held.viewer) === held.url;
}

export function localPreviewUrl(src: string, base = document.baseURI) {
  if (!src || src.length > 16384) return;
  try {
    const url = new URL(src, base);
    if (url.origin !== window.location.origin || url.username || url.password) return;
    if (url.protocol === "blob:" || (/^https?:$/.test(url.protocol) && url.host === location.host)) {
      return url.href;
    }
  } catch { /* Wait for BB's preview to finish loading. */ }
}

// File Manager delegates its preview to BB. Bridge only its known folder
// strip, or BB's own file scroller, in the current thread pane. Never scan
// arbitrary chat attachments, Markdown bodies, or another plugin's viewer.
export function findPreview(marker: HTMLElement, target: ReviewTarget, source: PreviewSource = "panel"): Preview | undefined {
  const doc = marker.ownerDocument;
  if (typeof source === "object") {
    const bodies = [...doc.querySelectorAll<HTMLElement>(originalBody)]
      .filter(body => originals.get(body) === source.openerKey);
    if (bodies.length !== 1) return;
    const body = bodies[0]!;
    const controls = body.previousElementSibling;
    if (!(controls instanceof HTMLElement) || !controls.matches("[data-sp-strip]")) return;
    const preview = findPreview(body, target, "inline");
    return preview && { ...preview, controls };
  }
  const direct = source === "inline";
  const pane = marker.closest("[data-pane-content]");
  const root = direct ? marker : pane ?? doc;
  if (!direct && !pane && doc.querySelectorAll("[data-pane-content]").length > 1) return;
  const matches: Preview[] = [];
  const containers = direct ? [marker] : root.querySelectorAll<HTMLElement>(
    target.opener === "file-manager" ? fileBody : nativeBody);
  for (const body of containers) {
    const panel = body.closest('aside[data-surface-tone="sidebar"],[role="dialog"]');
    if (!direct && !panel) continue;
    // Radix hides the entire application root until after a modal closes.
    // Only BB's own panel and its descendants determine which file is active.
    const hidden = (el: Element) => (panel ?? body).contains(el.closest(inactive));
    if (hidden(body)) continue;
    if (!direct && body.closest("[data-sp-original]")) continue;
    const strip = body.previousElementSibling;
    let controls: HTMLElement | null = body;
    if (!direct && target.opener === "file-manager") {
      controls = strip?.querySelector<HTMLElement>(fileAction)?.parentElement ?? null;
      const folder = strip?.querySelector('[data-testid="fm-opener-folder"]');
      if (!controls || controls !== strip || folder && folder.getAttribute("title") !== target.path) continue;
    }
    for (const element of body.querySelectorAll<PreviewElement>(mediaSelector)) {
      const video = element instanceof HTMLVideoElement;
      if (video !== (target.kind === "video") || hidden(element) ||
          (video ? element.title : element.alt) !== target.path ||
          (!direct && element.closest(fileBody + "," + nativeBody) !== body)) continue;
      if (!video && !element.parentElement?.matches('button[aria-label]')) continue;
      const url = previewUrl(element);
      if (url) matches.push({ controls, element, url });
    }
  }
  return matches.length === 1 ? matches[0] : undefined;
}

export function observePreview(marker: HTMLElement, target: ReviewTarget, source: PreviewSource, onUpdate: (p?: Preview) => void) {
  const pane = source === "panel" && marker.closest("[data-pane-content]");
  const root = source === "inline" ? marker : pane || marker.ownerDocument.body;
  let prior: Preview | undefined;
  let initial = true;
  const update = () => {
    const next = findPreview(marker, target, source);
    if (!initial && next?.element === prior?.element && next?.controls === prior?.controls && next?.url === prior?.url) return;
    initial = false;
    prior = next;
    onUpdate(next);
  };
  const relevant = [mediaSelector, fileBody, fileAction, nativeBody, originalBody, "[data-pane-content]"].join(",");
  const observer = new MutationObserver(records => {
    if (records.some(r => {
      if (r.type === "attributes") return r.target instanceof Element &&
        (r.target.matches(relevant) || r.target.matches("aside,[data-split-pane-id]"));
      return [...r.addedNodes, ...r.removedNodes].some(n =>
        n instanceof Element && (n.matches(relevant) || n.querySelector(relevant)));
    })) update();
  });
  observer.observe(root, { subtree: true, childList: true, attributes: true,
    attributeFilter: ["src", "alt", "title", "hidden", "inert", "aria-hidden"] });
  // On close, BB can swap the active preview as Radix removes the overlay.
  // Wait for the committed DOM, including any returning focus guards.
  const frame = requestAnimationFrame(update);
  return () => { observer.disconnect(); cancelAnimationFrame(frame); };
}
