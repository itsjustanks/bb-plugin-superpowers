import { z } from "zod";
import { relativeFile } from "./output-pins";
import { pagePath } from "./artefacts";

export const storageReview = "Do a read-only storage review for this BB chat only. Use supported storage reports first. " +
  "Measure the largest working folders and identify redundant renders, logs and caches. Separate confirmed measurements " +
  "from estimates. Flag dependencies of pages, pinned outputs, links, attachments and worktrees. " +
  "Keep the report in chat. Do not delete, move, compress, archive, change policies or modify files.";

export const storagePath = "/artifact-storage";
export const reviewId = z.string().regex(/^thr_[A-Za-z0-9_-]{1,128}$/);
const days = z.number().int().positive().nullable();
export const retention = z.object({
  archiveAfterDays:days, coldStoreAfterDays:days, deleteAfterDays:days, deleteStorageOnArchive:z.boolean(),
});
export const usage = z.object({
  sizes:z.array(z.object({
    threadId:reviewId, projectId:z.string(), hostId:z.string(), bytes:z.number().int().nonnegative(),
    scannedAt:z.number().int().positive(),
  })).max(500),
  policy:retention.nullable(),
});
export type Usage = z.infer<typeof usage>;
export type Measure = Usage["sizes"][number];

export function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const unit=Math.min(4,Math.floor(Math.log2(bytes)/10));
  return Number((bytes/1024**unit).toFixed(2))+" "+["B","KiB","MiB","GiB","TiB"][unit];
}

const privateNames = /(?:^|[./ _-])(?:secrets?|private|credentials?|passwords?|tokens?|cookies?|keychain|sessions?|auth|env|id_rsa|id_ed25519)(?:$|[./ _-])|\.(?:pem|p12|pfx|key|kdbx|jks|db|sqlite\d*|crt|der)$/i;
const work = /(?:^|[./ _-])(?:temp|tmp|cache|build|dist|node_modules|captures?|screenshots?|logs?|proof|tests?|playwright|coverage|debug|scratch|drafts?|fixtures?|traces?|thumbnails?|previews?|frames?|renders?|attachments|uploads|vendor)(?:$|[./ _-])/i;
const deliverable = /\.(?:html?|pdf|docx?|pptx?|xlsx?|csv|odt|rtf|keynote|pages|numbers|mp4|m4v|mov|webm|m4a|wav|mp3|webp|jpe?g|png|gif|svg|md|txt)$/i;

// Hints for sorting, never evidence of disposability. Opening a review doesn't
// read a file. BB owns every preview, including any access restrictions.
export function classifyWorkingFile(path:string) {
  if (!relativeFile(path) || path.length>1024 || pagePath(path) || privateNames.test(path) ||
      path.split("/").some(part=>part.trimStart().startsWith(".")) ||
      /[\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(path)) return null;
  return !work.test(path) && deliverable.test(path) ? "output" : "work";
}
