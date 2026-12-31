import { PALETTE, swatch } from "@/lib/colors";

// BB renders the banner stack and editor as siblings. Match the marker
// in this pane's stack only. No overlay, editor mutation or resize observer.
const shell = "[data-app-composer][data-promptbox-shell]:not([data-inline-message-editor-frame] *)";
const stack = "> :first-child:not([data-follow-up-composer-anchor])";
const box = '> [data-follow-up-composer-anchor] [data-bb-plugin="bb--composer"] form[data-promptbox]:not([data-promptbox-voice-active])';
const glow = `${shell}:has(${stack} [data-sp-composer-glow]) ${box}`;
// BB owns the context section. Only join a standalone Superpowers row to
// an immediately following Queue or the stock follow-up editor. Other
// segments, intervening cards and inline editors keep BB's layout.
const solo = '> div:first-child > [data-bb-plugin="superpowers"] > [role="group"] > [data-sp-activity-solo]';
const activity = `${shell}:has(${box}) ${stack} > section:has(${solo})`;
const recap = `${shell}:has(${box}) ${stack} > [data-bb-plugin="superpowers"].contents`;
const queue = "+ section > header[data-queued-messages-mode]";
const css = `
${activity}:is(:last-child, :has(${queue})),
${recap}:is(:last-child, :has(${queue}), :has(+ section ${solo})) > .sp-work-so-far {
  /* Mirror Queue's padding and overlap, including the two-unit stack gap. */
  padding-bottom: calc(3 * var(--spacing));
  margin-bottom: calc(-5 * var(--spacing));
  border-bottom-width: 0;
  border-radius: calc(var(--radius) + 4px) calc(var(--radius) + 4px) 0 0;
}
${activity} > div:first-child { padding: 0; }
/* Leave the activity toggle reachable below the project tabs on short screens. */
${activity}:has(${queue}:not([data-queued-messages-mode="collapsed"])) {
  --sp-activity-results-limit: clamp(6rem, 100dvh - 34rem, 30dvh);
}
@media (forced-colors: none) {
  ${PALETTE.map(color =>
    `${shell}:has(${stack} [data-sp-composer-glow="${color.id}"]) { --sp-composer-glow: ${swatch(color)}; }`
  ).join("\n")}
  ${glow} {
    --sp-light: var(--sp-composer-glow, #8960ed);
    border-color: color-mix(in srgb, var(--sp-light) 42%, var(--border));
    box-shadow: var(--tw-shadow, 0 0 #0000),
      0 0 .875rem color-mix(in srgb, var(--sp-light) 15%, transparent),
      inset 0 0 .65rem color-mix(in srgb, var(--sp-light) 5%, transparent);
  }
  ${glow}:focus-within {
    border-color: color-mix(in srgb, var(--sp-light) 67%, var(--border));
  }
}`;

export function mountComposerGlow({signal}: {signal: AbortSignal}) {
  if (signal.aborted || typeof document === "undefined") return;
  const style = document.createElement("style");
  style.dataset.superpowers = "composer-glow";
  style.textContent = css;
  document.head.append(style);
  const dispose = () => { signal.removeEventListener("abort", dispose); style.remove(); };
  signal.addEventListener("abort", dispose, {once:true});
  return dispose;
}
