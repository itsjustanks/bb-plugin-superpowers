import type { ExperimentalLiveFileTarget, PluginFileOpenerSource } from "@get-bb/plugin-sdk/app";

export const htmlOpener = "html-preview";
export const htmlPick = "superpowers/" + htmlOpener;
export const nativeHtmlLimit = 5 * 1024 * 1024;
export const autoHtmlLimit = 32 * 1024 * 1024;

type Source = PluginFileOpenerSource | ExperimentalLiveFileTarget;
const id = (value: string | undefined | null) => !!value && /^[A-Za-z0-9_-]{1,160}$/.test(value);

// These are BB's authenticated *live* file routes. No directory lease,
// guessed host, filesystem lookup or URL supplied by the document.
export function htmlRoute(path: string, source: Source): string | undefined {
  if (!path || path.length > 4096 || !/\.html?$/i.test(path) ||
      /[\u0000-\u001f\u007f]/.test(path) || ("experimental_ref" in source && source.experimental_ref)) return;
  let root: string;
  if (source.kind === "host") {
    if (!/^(?:\/(?!\/)|[a-z]:[\\/])/i.test(path)) return;
    if (path.startsWith("/")) {
      if (path.includes("\\")) return;
      path = path.slice(1);
    } else path = path.replaceAll("\\", "/");
    if ("hostId" in source && id(source.hostId)) root = "hosts/" + source.hostId + "/files";
    else if ("threadId" in source && id(source.threadId) && !source.experimental_hostId)
      root = "threads/" + source.threadId + "/host-files";
    else return;
  } else {
    if (path.includes("\\") || /^[a-z][a-z0-9+.-]*:/i.test(path)) return;
    if (source.kind === "thread-storage" && id(source.threadId))
      root = "threads/" + source.threadId + "/thread-storage/files";
    else if (source.kind === "workspace" && id(source.environmentId))
      root = "environments/" + source.environmentId + "/files";
    else if (source.kind === "workspace" && source.environmentId === null && "projectId" in source && id(source.projectId)) {
      const host = source.experimental_hostId;
      if (host !== undefined && !id(host)) return;
      root = "projects/" + source.projectId + (host ? "/hosts/" + host : "") + "/files";
    } else return;
  }
  const segments = path.split("/");
  if (segments.some(s => !s || s === "." || s === ".." || /%[\da-f]{2}/i.test(s))) return;
  try { return "/api/v1/" + root + "/" + segments.map(encodeURIComponent).join("/"); }
  catch { return; }
}

// BB 0.52 switches from a sandboxed HTML preview to source above 5 MiB.
// HEAD requests no content chunks. Only take over for a confirmed HTML
// response with BB's raw-file sandbox. Never turn a sign-in page into a report.
export async function htmlSize(route: string, signal: AbortSignal): Promise<number | undefined> {
  const options: RequestInit = {
    credentials: "same-origin", redirect: "error", mode: "same-origin", cache: "no-store", signal,
  };
  let response = await fetch(route, { ...options, method: "HEAD" });
  let bytes = response.headers.get("content-length");
  // Some proxies compress HTML or omit its length. Ask BB for only the
  // first byte and use the full size from Content-Range. Never buffer a report.
  if (response.status === 405 || (response.status === 200 && (!bytes || response.headers.has("content-encoding")))) {
    response = await fetch(route, { ...options, headers: { Range: "bytes=0-0" } });
    await response.body?.cancel();
    if (response.status !== 206) return;
    bytes = /^bytes 0-0\/(\d+)$/.exec(response.headers.get("content-range") ?? "")?.[1] ?? null;
  } else if (response.status !== 200) return;
  const csp = response.headers.get("content-security-policy") ?? "";
  if (response.redirected || !bytes || !/^\d+$/.test(bytes) ||
      !/^text\/html(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "") ||
      !/(?:^|;)\s*sandbox(?:\s+allow-scripts)?\s*(?:;|$)/i.test(csp)) return;
  const size = Number(bytes);
  return Number.isSafeInteger(size) ? size : undefined;
}
