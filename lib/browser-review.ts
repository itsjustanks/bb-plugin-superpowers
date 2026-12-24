export const reviewId = "browser-step";
export const reviewUsage = "bb superpowers review-browser <https-origin> click <control> | <https-origin> type <field> <public-text>";
export type BrowserStep = { site:string; label:string } &
  ({kind:"click"} | {kind:"type"; text:string});

// Only a public origin, a visible control name and optional non-sensitive
// literal text belong on the card. Never include selectors, tokens or commands.
export function readableLabel(value:unknown, max = 96): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max &&
    value.trim() === value && !/[\p{C}\p{Zl}\p{Zp}]/u.test(value);
}
const sensitive = /password|passcode|token|secret|credential|security code|verification|otp\b|api[ _-]?key|credit card|card number|payment|billing|pin\b|2fa|one.time|private key/i;
function publicText(value:unknown): value is string {
  return readableLabel(value,240) && !sensitive.test(value) && !/@|(?:\d[ -]?){4,}|[\w+/=-]{24,}|:\/\/|\bbearer\b/i.test(value);
}

export function publicOrigin(url: unknown): string | undefined {
  if (typeof url !== "string" || url.length > 4096) return;
  try {
    const u = new URL(url);
    if (u.username || u.password || u.origin.length > 253) return;
    if (u.protocol === "https:" || (u.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(u.hostname)))
      return u.origin;
  } catch { /* unsupported or unfinished address */ }
}

export function browserStep(args:readonly unknown[]): BrowserStep | undefined {
  const [site,kind,label,text] = args;
  if (typeof site !== "string" || publicOrigin(site) !== site || !readableLabel(label) || sensitive.test(label)) return;
  if (kind === "click" && args.length === 3) return {kind,site,label};
  if (kind === "type" && args.length === 4 && publicText(text)) return {kind,site,label,text};
}

export function reviewPayload(value:unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const p = value as Record<string,unknown>;
  if (typeof p.id !== "string" || !/^[a-f0-9]{32}$/.test(p.id)) return;
  const step = browserStep("text" in p ? [p.site,p.kind,p.label,p.text] : [p.site,p.kind,p.label]);
  if (!step || Object.keys(value).length !== (step.kind === "type" ? 5 : 4)) return;
  return {id:p.id,step};
}
