import { touchQuery } from "@/hooks/use-touch-layout";
import { getMediaQuerySnapshot } from "@/components/ui/hooks/use-media-query";
import { useSyncExternalStore } from "react";
import { readStored, writeStored } from "@/lib/storage";

// Keep BB's provider, zoom, editor, attachment picker, voice recording and
// virtual-keyboard controller intact. Scope touch targets to the stock composer and panel controls.
// BB's data attributes are version-specific. A different composer is untouched.
const key = "superpowers/phone-composer";
const changed = "superpowers:phone-composer";
let session: boolean | undefined;
const enabled = () => session ?? readStored(key, raw => raw !== "off", true);

function subscribe(refresh: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key !== null && event.key !== key) return;
    session = undefined;
    refresh();
  };
  window.addEventListener(changed, refresh);
  window.addEventListener("storage", sync);
  return () => {
    window.removeEventListener(changed, refresh);
    window.removeEventListener("storage", sync);
  };
}

export function usePhoneSpacing() {
  return useSyncExternalStore(subscribe, enabled, () => true);
}

export function PhoneComposerSetting() {
  const active = usePhoneSpacing();
  return <label className="sp-phone-choice">
    <input type="checkbox" role="switch" checked={active} onChange={event => {
      session = event.currentTarget.checked;
      writeStored(key, session ? "on" : "off");
      window.dispatchEvent(new Event(changed));
    }} />
    Phone composer spacing
  </label>;
}

const box = '[data-bb-plugin="bb--composer"] form[data-promptbox]:not([data-promptbox-compact]):not([data-promptbox-voice-active])';
const compact = '[data-bb-plugin="bb--composer"] form[data-promptbox][data-promptbox-compact]:not([data-promptbox-voice-active])';
const narrow = box + "[data-promptbox-collapsed]";
const row = box + " [data-promptbox-action-row]";
const compactLayout = (compact: string) => `
  ${compact} [data-promptbox-main],
  ${compact} [data-promptbox-editor-scroll] {
    min-height: max(48px, 3rem) !important;
  }
  ${compact} [data-promptbox-editor-content] [contenteditable="true"] {
    font-size: max(16px, 1rem);
  }
  ${compact} [data-promptbox-action-row] {
    column-gap: 0;
    padding: 0 .25rem 0 0;
    flex-wrap: nowrap;
  }
  ${compact} [data-promptbox-standard-actions] {
    gap: 0;
    flex-wrap: nowrap;
  }
  ${compact} [data-promptbox-standard-actions] button:not([aria-hidden="true"]) {
    min-width: 44px;
    min-height: 44px;
    touch-action: manipulation;
  }
  ${compact} [data-promptbox-action-row] > [data-sp-tools-root] {
    order: -1;
  }
`;

const css = `
@media ${touchQuery}, (max-width: 480px) {
  ${box} [data-promptbox-editor-scroll] {
    font-size: max(16px, 1rem);
    padding-inline-start: .875rem;
    overscroll-behavior-y: contain;
    scroll-padding-block: 8px;
  }
  ${box} [data-promptbox-editor-content] [contenteditable="true"] {
    font-size: max(16px, 1rem);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  ${row} {
    padding: .25rem .5rem .375rem;
    gap: .25rem .375rem;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
  }
  ${row} > [data-promptbox-expanded-only][data-promptbox-standard-actions] {
    flex: 1 1 9.5rem;
    min-width: 0;
    max-width: 100%;
    column-gap: .25rem;
  }
  ${row} > [data-promptbox-standard-actions]:not([data-promptbox-expanded-only]) {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 100%;
    gap: .25rem;
    margin-inline-start: auto;
  }
  ${row} > [data-promptbox-standard-actions] > button,
  ${row} [data-promptbox-submit-group] button {
    min-height: 44px;
    min-width: 44px;
    touch-action: manipulation;
  }
  ${row} [data-promptbox-submit-group] { gap: 2px; max-width: 100%; }
  ${row} [data-promptbox-submit-action] { margin-inline-start: 0; }
  /* Let five touch targets share the lower line. At larger scales the
     row still wraps, retaining every label including Queue or Steer. */
  ${row} > [data-promptbox-standard-actions]:not([data-promptbox-expanded-only]):has(> button:nth-of-type(3)) {
    column-gap: clamp(2px, 100vw - 19rem, .25rem);
  }
  ${row} [data-promptbox-standard-actions]:has(> button:nth-of-type(3)) button[data-promptbox-submit-action]:has([data-promptbox-submit-label]) {
    padding-inline: clamp(.375rem, 100vw - 19rem, .75rem);
    gap: clamp(.25rem, 100vw - 19rem, .375rem);
  }
}
@media ${touchQuery} {
  ${box} [data-promptbox-editor-scroll] {
    /* Preserve BB's height cap, editor, voice and attachment controls. */
    min-height: min(44px, max(28px, var(--composer-editor-available-height, 44px))) !important;
    padding-block: .5rem .25rem;
  }
  ${box} [data-promptbox-input-region]:not(:has(button, [role="button"])) > [data-promptbox-editor-scroll]:last-child {
    padding-inline-end: .875rem;
  }
  ${row} > [data-promptbox-expanded-only] button {
    min-height: 44px;
    min-width: 44px;
    touch-action: manipulation;
  }
  /* Compact and full-width renderers share BB's submit and voice handlers.
     Keep the editor single-line until BB expands it. The available size here
     can be much smaller than the window when a panel is open. */
  ${compactLayout(compact)}
  @container follow-up-composer style(--follow-up-composer-container-compact: true) {
    ${compactLayout(narrow)}
    /* The CSS-collapsed renderer still mounts every plugin action. Match
       BB's single-line renderer until the editor expands. Never hide
       attachment, send, stop, queue or microphone controls. */
    ${narrow} [data-promptbox-action-row] [data-plugin-composer-action-placement="inline"],
    ${narrow} [data-promptbox-action-row] [data-plugin-composer-action-placement="inline"] ~ button[aria-label="More plugin actions"] {
      display: none;
    }
  }
  ${row} [data-plugin-composer-action-placement="inline"] > [data-plugin-composer-action] {
    height: max(44px, 2.25rem);
    max-height: max(44px, 2.25rem);
  }
  ${box} [data-promptbox-input-region] > [data-promptbox-standard-actions] > button,
  ${row} [data-plugin-composer-action-placement="inline"] [data-plugin-composer-action] button {
    min-width: 44px;
    min-height: 44px;
    touch-action: manipulation;
  }
  ${box} [data-promptbox-input-region] > [data-promptbox-standard-actions] {
    top: 0;
    right: .5rem;
  }
  /* Side Chat is often narrower than the main conversation. Keep the
     provider controls together and let the actions wrap when needed.
     In a short viewport leave the extra line for the conversation. */
  @media (min-height: 451px) {
    [data-app-composer-role="secondary"] ${row} > [data-promptbox-standard-actions][data-promptbox-expanded-only] {
      flex-basis: max-content;
    }
  }
  ${box}:has([data-sp-tools-root]) [data-promptbox-action-row] > [data-promptbox-standard-actions][data-promptbox-expanded-only] {
    container: duo-model / inline-size;
    flex: 16 1 max(164px, 10.75rem);
  }
  ${box} [data-promptbox-input-region]:has(> [data-sp-tools-root]) {
    display: flex;
    align-items: flex-start;
    padding-inline-end: .25rem;
  }
  ${box} [data-promptbox-input-region]:has(> [data-sp-tools-root]) > [data-promptbox-editor-scroll] {
    flex: 1;
    min-width: 0;
    padding-inline: .75rem 0;
  }
  ${box} [data-promptbox-input-region] > [data-sp-tools-root] { flex: none; }
  @container promptbox-shell (max-width: 22rem) {
    ${row} > [data-promptbox-standard-actions]:not([data-promptbox-expanded-only]) { column-gap: 2px; }
  }
  ${row} > [data-promptbox-standard-actions]:not([data-promptbox-expanded-only]) { row-gap: 2px; }
  ${row} [data-promptbox-send-menu] > button[aria-hidden="true"] {
    min-width: 0;
  }
  ${row} [data-promptbox-standard-actions]:not([data-promptbox-expanded-only]):has(> button[data-promptbox-expanded-only]) {
    flex-grow: 1;
  }
  ${row} [data-promptbox-standard-actions] > button[data-promptbox-expanded-only] {
    margin-inline-start: auto;
  }
  ${row} [data-promptbox-standard-actions]:not(:has(> button[data-promptbox-expanded-only])) > [data-promptbox-submit-group] {
    margin-inline-start: auto;
  }

  /* Keep the native panel toggle at the edge of its own pane. The host
     replaces it with the panel's own controls in a wide, open split. */
  header:has([data-thread-header-pane-actions] > button[aria-expanded]:not([inert], [hidden])),
  [data-testid="thread-secondary-panel-top-chrome"] {
    min-height: 44px;
  }
  [data-thread-header-pane-actions] > button:not([hidden], [inert]),
  [data-testid="thread-secondary-panel-top-chrome"] > [role="toolbar"] + div > button:not([hidden], [inert]) {
    min-width: 44px;
    min-height: 44px;
    touch-action: manipulation;
  }
  @container page-header (max-width: 360px) {
    [data-testid="app-page-header-content-row"] > div:has(> [data-thread-header-pane-actions]),
    [data-thread-header-pane-actions] { column-gap: 0; }
    [data-thread-header-pane-actions] { margin-inline-start: 0; }
  }
  header.px-4 [data-thread-header-pane-actions] > button[aria-expanded]:last-child:not([inert], [hidden]) {
    margin-inline-end: -.625rem;
  }
  [data-testid="thread-secondary-panel-top-chrome"]:has(> [role="toolbar"]) {
    padding-inline-end: .375rem;
    column-gap: .25rem;
  }
  [data-testid="thread-secondary-panel-top-chrome"] > [role="toolbar"] + div {
    column-gap: 0;
  }
  ${row} [data-sp-tools-root] { margin-inline-start: auto; flex: none; }
  ${row} > [data-promptbox-standard-actions] > [data-sp-tools-root] { order: 99; }
}
`;

// On a geometric change, only move the focused stock editor's own scroller.
// Never focus a field, change the selection or scroll the conversation.
// Sampling on resize avoids a listener that fights normal draft scrolling.
function followInsertionPoint(style: HTMLStyleElement) {
  const viewport = window.visualViewport;
  let frame = 0;
  let composing = false;
  const start = () => { composing = true; };
  const end = () => { composing = false; };
  function adjust() {
    frame = 0;
    if (!style.isConnected || composing || (viewport && viewport.scale !== 1) ||
        !getMediaQuerySnapshot(touchQuery)) return;
    const editor = document.activeElement;
    if (!(editor instanceof HTMLElement) || !editor.isContentEditable || !editor.closest(box)) return;
    const scroll = editor.closest<HTMLElement>("[data-promptbox-editor-scroll]");
    if (!scroll || scroll.scrollHeight <= scroll.clientHeight) return;
    const selection = document.getSelection();
    if (selection?.rangeCount !== 1 || !selection.isCollapsed || !editor.contains(selection.anchorNode)) return;
    const cursor = selection.getRangeAt(0).getBoundingClientRect();
    if (cursor.height < 1 || scroll.clientHeight < cursor.height) return;
    const bounds = scroll.getBoundingClientRect();
    const gap = Math.min(6, (scroll.clientHeight - cursor.height) / 2);
    if (cursor.bottom > bounds.bottom - gap) scroll.scrollTop += cursor.bottom - bounds.bottom + gap;
    else if (cursor.top < bounds.top + gap) scroll.scrollTop -= bounds.top - cursor.top + gap;
  }
  const resized = () => {
    if (!frame && style.isConnected && !composing && getMediaQuerySnapshot(touchQuery) && document.activeElement?.closest?.(box)) {
      frame = window.requestAnimationFrame(adjust);
    }
  };
  document.addEventListener("compositionstart", start);
  document.addEventListener("compositionend", end);
  window.addEventListener("resize", resized);
  viewport?.addEventListener("resize", resized);
  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    window.removeEventListener("resize", resized);
    viewport?.removeEventListener("resize", resized);
    document.removeEventListener("compositionstart", start);
    document.removeEventListener("compositionend", end);
  };
}

export function mountPhoneSpacing({ signal }: { signal: AbortSignal }) {
  if (signal.aborted || typeof document === "undefined") return;
  const style = document.createElement("style");
  style.dataset.superpowers = "phone-composer";
  style.textContent = css;
  const refresh = () => {
    if (enabled() && !signal.aborted) {
      if (!style.isConnected) document.head.append(style);
    } else style.remove();
  };
  refresh();
  const unsubscribe = subscribe(refresh);
  const detach = followInsertionPoint(style);
  const dispose = () => {
    detach();
    signal.removeEventListener("abort", dispose);
    unsubscribe();
    style.remove();
  };
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
