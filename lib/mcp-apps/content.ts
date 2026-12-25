// MCP Apps UI resources and the older MCP-UI single-resource envelope.
// Nothing here resolves a URL, runs HTML or looks at another message.
export const appMime = "text/html;profile=mcp-app";
export const appVersion = "2026-01-26";
export const accessChangedAfterCall =
  "BB sign-in or access changed. The action may have run. Check the original service before retrying.";
export const appPath = "/mcp-apps";
export const maxBytes = 1024 * 1024;
export const toolPattern = /^[A-Za-z0-9_.-]{1,128}$/;
export const slugPattern = /^[A-Za-z0-9_-]{1,100}$/;
export type Data = Record<string, unknown>;
export type AppTarget = { threadId: string; projectId: string; connection: string };
export type AppTool = { name: string; uri: string; schema: Data };
export type Embedded = { html: string; uri: string; input?: Data; result?: Data };
export type Locator = { connection: string; tool: string; input?: Data; result?: Data };
export function object(value: unknown): value is Data {
  if (typeof value !== "object" || !value || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function byteLength(text: string) {
  return new TextEncoder().encode(text).length;
}
export function bounded(value: unknown, limit: number) {
  try {
    const text = JSON.stringify(value);
    return !!text && text.length <= limit && byteLength(text) <= limit;
  } catch {
    return false;
  }
}
export function isAppUri(uri: unknown): uri is string {
  return typeof uri === "string" && uri.length <= 512 && /^ui:\/\/[^\s\x00-\x1f\x7f\\<>"']+$/u.test(uri);
}
export function toolUri(tool: Data) {
  const meta = object(tool._meta) ? tool._meta : {};
  const ui = object(meta.ui) ? meta.ui : {};
  const uri = ui.resourceUri ?? meta["ui/resourceUri"];
  return isAppUri(uri) ? uri : null;
}

function decode(value: Data) {
  if (typeof value.text === "string" && value.blob === undefined) return value.text;
  if (typeof value.blob === "string" && value.text === undefined && value.blob.length < maxBytes * 1.4) {
    try {
      const raw = atob(value.blob);
      return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(raw, (ch) => ch.charCodeAt(0)));
    } catch {
      return null;
    }
  }
  return null;
}

export function resource(value: unknown, expected?: string): Embedded | null {
  if (!object(value) || !isAppUri(value.uri) || (expected && value.uri !== expected)) return null;
  const mime = typeof value.mimeType === "string" ? value.mimeType.toLowerCase().replace(/\s/g, "") : "";
  if (mime !== appMime && mime !== "text/html" && mime !== "text/html;charset=utf-8") return null;
  const html = decode(value);
  if (!html?.trim() || html.length > maxBytes || byteLength(html) > maxBytes) return null;
  return { html, uri: value.uri };
}

// Only show model-supplied resources as unconnected previews. Supplying a
// server name with an embedded page never grants that page a session.
export function parseBlock(code: string): Embedded | Locator | null {
  if (code.length > maxBytes * 2) return null;
  let data: unknown;
  try {
    data = JSON.parse(code);
  } catch {
    return null;
  }
  if (!object(data)) return null;
  const input = data.arguments ?? data.toolInput;
  if (input !== undefined && (!object(input) || !bounded(input, 16384))) return null;
  const result = object(data.toolResult) ? data.toolResult : data;
  const content = Array.isArray(result.content) ? result.content : [];
  const embedded = content.filter(
    (x) => object(x) && x.type === "resource" && object(x.resource) && isAppUri(x.resource.uri)
  );
  if (embedded.length > 1) return null;
  const clean: Data = {};
  const texts = content.flatMap((x) =>
    object(x) && x.type === "text" && typeof x.text === "string" ? [{ type: "text", text: x.text }] : []
  );
  if (texts.length) clean.content = texts;
  if (object(result.structuredContent)) clean.structuredContent = result.structuredContent;
  if (typeof result.isError === "boolean") clean.isError = result.isError;
  if (!bounded(clean, 128 * 1024)) return null;
  const snapshot = Object.keys(clean).length ? { content: [], ...clean } : undefined;
  // A result can accompany a verified app locator. This is message data,
  // never authentication or proof that the tool ran. Drop private metadata.
  if (
    !embedded.length &&
    typeof data.server === "string" &&
    slugPattern.test(data.server) &&
    typeof data.tool === "string" &&
    toolPattern.test(data.tool) &&
    Object.keys(data).every((k) => ["server", "tool", "arguments", "toolInput", "toolResult"].includes(k))
  ) {
    if (
      data.toolResult !== undefined &&
      (!object(data.toolResult) ||
        !snapshot ||
        content.some((x) => !object(x) || x.type !== "text" || typeof x.text !== "string"))
    )
      return null;
    return { connection: data.server, tool: data.tool, input, result: snapshot };
  }
  const value = data.resource ?? embedded[0]?.resource ?? data;
  const view = resource(value);
  return view ? { ...view, input, result: snapshot } : null;
}
