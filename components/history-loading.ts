import { historyLoading } from "@/lib/device-toggle";
import { mountDeviceStyle } from "@/lib/device-style";

// BB 0.52 checks the marker's bounding box up to three viewports ahead.
// While following the latest reply it also releases >200 extra rows. With
// short, folded turns the two behaviours repeatedly request the same page.
// Target only BB's top-level marker, never text or a message's own live region.
const page = "[data-thread-window] [data-page-scroll-viewport] > .min-h-full";
const marker = ".flex.flex-1 > .flex.justify-center.pt-2.mb-3";
// The timeline's image-preview provider renders a display:contents element.
// It is invisible in the box tree, but still the marker's actual DOM sibling.
// Accept only the two known paths to BB's top-level list.
const rows = '.relative > [data-timeline-row-list="top-level"]';
const followedByRows = (prefix = "") => `:has(${prefix}+ .contents > ${rows}, ${prefix}+ ${rows})`;
const live = 'span[role="status"][aria-live="polite"]:only-child';
const control = `:is(${live}, button[type="button"]:only-child)`;
const attached = `${page} > [data-scroll-attached] ${marker}${followedByRows()}:has(> ${live})`;

const css = `
/* Even a single short turn needs a scroll gesture beyond BB's 4px bottom
   threshold. Keep the turn at the composer so its anchor survives a prepend. */
${page}${followedByRows(`> .min-w-0 ${marker} `)}:has(> .min-w-0 ${marker} > ${control}) {
  min-height: calc(100% + 16px);
}
${page} > .min-w-0 ${marker}${followedByRows()}:has(> ${control}) {
  margin-block-start: auto;
}
/* Move only the measurement box outside the preload band. Counter-translate
   the live label to keep its paint and layout unchanged. BB removes the
   attachment attribute on scroll, restoring its native loader immediately. */
${attached} {
  --sp-history-distance: max(640px, 400vh);
  translate: 0 calc(-1 * var(--sp-history-distance));
}
${attached} > ${live} {
  translate: 0 var(--sp-history-distance);
}
`;

export function mountHistoryLoading({ signal }: { signal: AbortSignal }) {
  return mountDeviceStyle(signal, "history-loading", historyLoading, css);
}
