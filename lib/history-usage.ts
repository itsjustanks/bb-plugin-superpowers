import { z } from "zod";
import { reviewId } from "./artifact-review";
import { projectKey } from "./project-home";

export const historyPath = "/storage/history";
const count = z.number().int().nonnegative().safe();
export const historyRequest = z.object({
  threadId: reviewId, projectId: projectKey, archived: z.boolean(),
  after: count, through: count.nullable(),
}).strict().refine(x => x.through === null ? x.after === 0 : x.after < x.through);
export type HistoryRequest = z.infer<typeof historyRequest>;
export const historyChunk = z.object({
  threadId: reviewId, projectId: projectKey, archived: z.boolean(),
  after: count, through: count, cursor: count, events: count, bytes: count,
  commandBytes: count,
}).strict().refine(x => x.commandBytes <= x.bytes && x.cursor <= x.through &&
  (x.through === 0 ? !x.cursor && !x.after && !x.events && !x.bytes : x.cursor > x.after && x.events > 0));
export type HistoryChunk = z.infer<typeof historyChunk>;
