import { request } from "node:http";
import { object, slugPattern, type AppTarget } from "./content";
import { exchange, type Wire } from "./transport";

export const gatewayId = "bb--mcp-gateway";
const root = "/api/v1/plugins/" + gatewayId;
const mcp = root + "/http/mcp";
const tokenHeader = "x-bb-mcp-token";
export const gatewayLifetime = 10 * 60_000;

export type Gateway = (scope: AppTarget, signal: AbortSignal) => Promise<Wire>;
const unavailable = () => new Error("BB Gateway is unavailable.");

// BB 0.52 exposes token issuance through its plugin CLI, not the tools.list
// RPC. Invoke only that command on this BB instance. No shell, machine token,
// forwarded cookie, tunnel marker, stored connection secret or client URL.
async function issue(port: number, threadId: string, outer: AbortSignal) {
  const body = JSON.stringify({ threadId, argv: ["token", "--thread", threadId, "--ttl", "11m", "--json"] });
  const signal = AbortSignal.any([outer, AbortSignal.timeout(5000)]);
  signal.throwIfAborted();
  const response = await new Promise<string>((resolve, reject) => {
    const fail = () => reject(unavailable());
    const req = request(
      {
        hostname: "127.0.0.1",
        port,
        method: "POST",
        path: root + "/cli",
        signal,
        agent: false,
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
      },
      (res) => {
        res.once("error", fail);
        res.once("aborted", fail);
        const type = res.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
        if (res.statusCode !== 200 || type !== "application/json") {
          res.destroy();
          return fail();
        }
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          if ((data += chunk).length > 8192) {
            res.destroy();
            fail();
          }
        });
        res.once("end", () => resolve(data));
      }
    );
    req.once("error", fail);
    req.end(body);
  });
  try {
    const result: unknown = JSON.parse(response);
    if (!object(result) || result.exitCode !== 0 || typeof result.stdout !== "string") throw unavailable();
    const grant: unknown = JSON.parse(result.stdout);
    if (
      !object(grant) ||
      grant.threadId !== threadId ||
      grant.header !== tokenHeader ||
      grant.url !== "http://127.0.0.1:" + port + mcp ||
      grant.ttlMs !== gatewayLifetime + 60_000 ||
      typeof grant.token !== "string" ||
      !/^[!-~]{16,2048}$/.test(grant.token)
    )
      throw unavailable();
    return grant.token;
  } catch {
    // Parser errors can contain the credential.
    throw unavailable();
  }
}

export function gatewayTransport(loopback: () => string): Gateway {
  return async ({ connection, threadId }, signal) => {
    const origin = loopback();
    const port = Number(new URL(origin).port);
    if (
      !port ||
      origin !== "http://127.0.0.1:" + port ||
      !/^thr_[A-Za-z0-9_-]{1,156}$/.test(threadId) ||
      !slugPattern.test(connection)
    )
      throw unavailable();
    const path = mcp + "?connection=" + encodeURIComponent(connection);
    const token = await issue(port, threadId, signal);
    // This token belongs to the thread. Keep it in this closure and pin every
    // request, including DELETE, to exactly one BB connection on loopback.
    return (_upstream, body, headers, id, signal, endSession = false) =>
      exchange(body, id, endSession, (receive) =>
        request(
          {
            hostname: "127.0.0.1",
            port,
            path,
            method: endSession ? "DELETE" : "POST",
            signal,
            agent: false,
            headers: { ...headers, [tokenHeader]: token, "Content-Length": Buffer.byteLength(body) },
          },
          receive
        )
      );
  };
}
