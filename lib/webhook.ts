import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants, openSync, closeSync, fstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SKEW = 300_000;
const MAX_BYTES = 2048;

// One private installation key. Per-inbox signing secrets are derived only
// for delivery verification and a one-time response to the signed-in owner.
export function rootKey(directory: string, allowCreate: boolean): Buffer {
  const path = join(directory, ".assistant-event-key");
  if (allowCreate) {
    try {
      writeFileSync(path, randomBytes(32), { flag: "wx", mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== 32 ||
        (process.platform !== "win32" && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())))
      throw new Error("Private storage unavailable");
    const bytes = readFileSync(fd);
    if (bytes.length !== 32) throw new Error("Private storage unavailable");
    return bytes;
  } finally { closeSync(fd); }
}

export function signingKey(root: Buffer, owner: string, endpoint: string) {
  return createHmac("sha256", root).update("superpowers/assistant-events/v1\0" + owner + "\0" + endpoint).digest();
}

export async function boundedBody(request: Request, maxBytes = MAX_BYTES): Promise<Buffer | null> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json" ||
      request.headers.has("content-encoding") || Number(request.headers.get("content-length")) > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const buffer = Buffer.alloc(maxBytes);
  let used = 0;
  let expired = false;
  const timeout = setTimeout(() => { expired = true; void reader.cancel().catch(() => {}); }, 5000);
  try {
    while (!expired) {
      const { value, done } = await reader.read();
      if (expired || request.signal.aborted) return null;
      if (done) return used ? buffer.subarray(0, used) : null;
      if (used + value.length > maxBytes) {
        void reader.cancel().catch(() => {});
        return null;
      }
      buffer.set(value, used);
      used += value.length;
    }
    return null;
  } catch { return null; }
  finally { clearTimeout(timeout); reader.releaseLock(); }
}

// Standard Webhooks v1 signs the original bytes, including JSON whitespace.
export function authenticatedId(headers: Headers, raw: Buffer, key: Buffer, now: number) {
  const id = headers.get("webhook-id") ?? "";
  const seconds = headers.get("webhook-timestamp") ?? "";
  const candidates = headers.get("webhook-signature") ?? "";
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || !/^\d{10}$/.test(seconds) ||
      Math.abs(now - Number(seconds) * 1000) > SKEW || candidates.length > 512) return null;
  const expected = createHmac("sha256", key).update(id + "." + seconds + ".").update(raw).digest();
  for (const entry of candidates.split(" ")) {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(entry)) continue;
    const supplied = Buffer.from(entry.slice(3), "base64");
    if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) return id;
  }
  return null;
}
