import { PALETTE, swatch } from "@/lib/colors";

// BB renders the banner stack and editor as siblings. Match the marker
// in this pane's stack only. No overlay, editor mutation or resize observer.
const shell = "[data-app-composer][data-promptbox-shell]:not([data-inline-message-editor-frame] *)";
const stack = "> :first-child:not([data-follow-up-composer-anchor])";
const box = '> [data-follow-up-composer-anchor] [data-bb-plugin="bb--composer"] form[data-promptbox]:not([data-promptbox-voice-active])';
const glow = `${shell}:has(${stack} [data-sp-composer-glow]) ${box}`;
const css = `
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
