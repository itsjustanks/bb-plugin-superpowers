import { resolve4 } from "node:dns/promises";
import type { ClientRequest, IncomingMessage } from "node:http";
import { isIPv4 } from "node:net";
import { request } from "node:https";
import { appMime, maxBytes, object, type Data } from "./content";

const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const denied = () => new Error("The app server did not return a supported response.");

// Direct transport is for anonymous Streamable HTTP only. Authenticated
// connections use the separate, fixed BB Gateway transport.
// Never follow a redirect, resolve a name twice or accept credentials.
export function publicEndpoint(raw: string) {
  const target = new URL(raw);
  if (
    target.protocol !== "https:" ||
    target.port ||
    target.username ||
    target.password ||
    target.hash ||
    target.search ||
    /[?#\\]/.test(raw) ||
    !target.hostname.includes(".") ||
    isIPv4(target.hostname) ||
    !/^[a-z0-9.-]+$/.test(target.hostname) ||
    /(?:^|\.)(localhost|local|internal|lan|home|arpa|onion)\.?$/.test(target.hostname)
  )
    throw denied();
  return target;
}
export function publicIp(ip: string) {
  if (!isIPv4(ip)) return false;
  const [a, b, c] = ip.split(".").map(Number) as [number, number, number, number];
  return (
    a > 0 &&
    a < 224 &&
    a !== 10 &&
    a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113)
  );
}

// Read each event once. A UTF-8 character or the CRLF boundary can straddle
// transport chunks. Streamable HTTP can keep the stream open after the reply.
export class InvalidToolInput extends Error {}

export function replyReader(id: number, stream: boolean) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const fragments: string[] = [];
  let bytes = 0;
  let chunks = 0;
  let scanFrom = 0;
  let line = "";
  const data: string[] = [];
  function parse(text: string): Data | undefined {
    if (!text.trim()) return;
    const msg: unknown = JSON.parse(text);
    if (!object(msg) || msg.jsonrpc !== "2.0") throw denied();
    if (msg.id !== id || msg.method !== undefined) return;
    if (object(msg.error) && msg.error.code === -32602 && msg.result === undefined)
      throw new InvalidToolInput();
    if (msg.error !== undefined || !object(msg.result)) throw denied();
    return msg.result;
  }
  function onLine(value: string) {
    if (value === "") {
      if (data.length) return parse(data.splice(0).join("\n"));
    } else if (value === "data") data.push("");
    else if (value.startsWith("data:")) data.push(value.slice(5).trimStart());
  }
  return (chunk: Uint8Array, final = false) => {
    if ((bytes += chunk.byteLength) > 2 * maxBytes || (!final && ++chunks > 4096)) throw denied();
    const text = decoder.decode(chunk, { stream: !final });
    if (!stream) {
      fragments.push(text);
      if (!final) return;
      const result = parse(fragments.join(""));
      if (result) return result;
    } else {
      line += text;
      for (;;) {
        const end = line.indexOf("\n", scanFrom);
        if (end < 0) break;
        const value = line.slice(0, end);
        line = line.slice(end + 1);
        scanFrom = 0;
        const result = onLine(value.endsWith("\r") ? value.slice(0, -1) : value);
        if (result) return result;
      }
      scanFrom = line.length;
      if (!final) return;
      const result = onLine(line) ?? onLine("");
      if (result) return result;
    }
    throw denied();
  };
}
export type Wire = (
  url: URL,
  body: string,
  headers: Record<string, string>,
  id: number | null,
  signal: AbortSignal,
  endSession?: boolean
) => Promise<{ result: Data; session?: string }>;

const wire: Wire = async (url, body, headers, id, signal, endSession = false) => {
  const address = await Promise.race([
    resolve4(url.hostname),
    new Promise<never>((_, reject) => {
      if (signal.aborted) reject(denied());
      else signal.addEventListener("abort", () => reject(denied()), { once: true });
    }),
  ]);
  if (!address[0] || !address.every(publicIp)) throw denied();
  return exchange(body, id, endSession, (receive) =>
    request(
      {
        hostname: address[0],
        servername: url.hostname,
        port: 443,
        path: url.pathname,
        method: endSession ? "DELETE" : "POST",
        agent: false,
        signal,
        rejectUnauthorized: true,
        headers: { ...headers, host: url.hostname, "Content-Length": Buffer.byteLength(body) },
      },
      receive
    )
  );
};

// Both transports accept exactly the same bounded JSON and event streams.
// Only the caller chooses a destination. Responses never trigger redirects.
export function exchange(
  body: string,
  id: number | null,
  endSession: boolean,
  start: (receive: (res: IncomingMessage) => void) => ClientRequest
): ReturnType<Wire> {
  return new Promise((resolve, reject) => {
    const req = start((res) => {
      const fail = (reason?: unknown) => {
        res.destroy();
        reject(reason instanceof InvalidToolInput ? reason : denied());
      };
      res.on("error", () => reject(denied()));
      if (res.statusCode !== 200 && !(id === null && (endSession || res.statusCode === 202))) return fail();
      if (id === null) {
        res.destroy();
        resolve({ result: {} });
        return;
      }
      const mime = res.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
      if (mime !== "application/json" && mime !== "text/event-stream") return fail();
      const feed = replyReader(id, mime === "text/event-stream");
      const read = (chunk: Uint8Array, final = false) => {
        try {
          const result = feed(chunk, final);
          if (!result) return;
          const session = res.headers["mcp-session-id"];
          if (session && (typeof session !== "string" || !/^[!-~]{1,512}$/.test(session))) return fail();
          resolve({ result, session });
          res.destroy();
        } catch (error) {
          fail(error);
        }
      };
      res.on("data", read);
      res.once("end", () => read(new Uint8Array(), true));
      res.once("aborted", () => reject(denied()));
    });
    req.once("error", () => reject(denied()));
    req.end(body);
  });
}

export class AppConnection {
  private id = 0;
  private session?: string;
  private version?: string;
  private controller = new AbortController();
  constructor(
    private url: URL,
    private send: Wire = wire
  ) {}
  close() {
    if (this.controller.signal.aborted) return;
    this.controller.abort();
    // End only the transport session we opened. Stateless servers
    // and servers that do not support session termination need no cleanup.
    if (this.session && this.version) {
      const headers = { "MCP-Session-Id": this.session, "MCP-Protocol-Version": this.version };
      void this.send(this.url, "", headers, null, AbortSignal.timeout(4000), true).catch(() => {});
      this.session = undefined;
    }
  }
  async request(method: string, params: Data, outer: AbortSignal) {
    const id = method.startsWith("notifications/") ? null : ++this.id;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (this.session) headers["MCP-Session-Id"] = this.session;
    if (this.version) headers["MCP-Protocol-Version"] = this.version;
    const signal = AbortSignal.any([
      outer,
      this.controller.signal,
      AbortSignal.timeout(method === "tools/call" ? 60000 : 8000),
    ]);
    signal.throwIfAborted();
    const body = JSON.stringify({ jsonrpc: "2.0", id: id ?? undefined, method, params });
    const { result, session } = await this.send(this.url, body, headers, id, signal);
    signal.throwIfAborted();
    if (method === "initialize") {
      if (typeof result.protocolVersion !== "string" || !versions.includes(result.protocolVersion))
        throw denied();
      this.version = result.protocolVersion;
      this.session = session;
    } else if (session && session !== this.session) throw denied();
    return result;
  }
  async start(signal: AbortSignal) {
    await this.request(
      "initialize",
      {
        protocolVersion: versions[0],
        capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [appMime] } } },
        clientInfo: { name: "BB Superpowers", version: "0.8.0" },
      },
      signal
    );
    await this.request("notifications/initialized", {}, signal);
  }
}
