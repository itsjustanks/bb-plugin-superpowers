import { z } from "zod";
import { projectKey } from "./project-home";
import { cleanLesson, invalidLesson } from "./thread-context";

export const PROJECT_MEMORY = "/project-memory";
export const MAX_SUMMARY = 400;
export const MAX_DETAILS = 16_000;
export const MAX_AGREEMENT = 4_000;
export function sharedAgreement(dos:string,donts:string) {
  const doing=cleanLesson(dos), avoid=cleanLesson(donts);
  const error=invalidLesson({doing,avoid}) || (!doing && !avoid ? "Add at least one agreement to share." : null);
  return {dos:doing,donts:avoid,error};
}

const source = z.enum(["private","bb"]);
export const memoryId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const revision = z.number().int().nonnegative();
const target = {projectId:projectKey,source,id:memoryId,version:z.number().int().positive()};
const summary = z.string().max(MAX_SUMMARY).trim().min(1);
const details = z.string().max(MAX_DETAILS).trim();
const agreements = {
  dos:z.string().trim().max(MAX_AGREEMENT),
  donts:z.string().trim().max(MAX_AGREEMENT),
};
const local = {projectId:projectKey,source:z.literal("private"),revision};

export const memoryRequest = z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("list"),projectId:projectKey,source}),
  z.strictObject({action:z.literal("inspect"),...target}),
  z.strictObject({action:z.literal("add"),...local,summary,details}),
  z.strictObject({action:z.literal("edit"),...target,summary,details}),
  z.strictObject({action:z.literal("forget"),...target,confirm:z.literal(true)}),
  z.strictObject({action:z.literal("agreements"),...local,...agreements,enabled:z.boolean().default(false)}),
]);

const entry = z.strictObject({id:memoryId,version:target.version,summary});
export const privateMemory = z.strictObject({
  ...local,...agreements,rows:z.array(entry.extend({details})).max(100),
}).refine(state=>state.rows.every(row=>row.version<=state.revision) &&
  new Set(state.rows.map(row=>row.id)).size===state.rows.length);

export const memoryIndex = z.discriminatedUnion("source",[
  z.strictObject({...local,...agreements,enabled:z.boolean().default(false),canShare:z.boolean().default(false),rows:z.array(entry).max(100)}),
  z.strictObject({projectId:projectKey,source:z.literal("bb"),unsupported:z.number().int().nonnegative().default(0),rows:z.array(entry.extend({name:z.string().max(80)}))}),
]);
export const memoryDetail = z.strictObject({...target,summary,details});
export type MemoryRequest = z.infer<typeof memoryRequest>;
export type MemoryIndex = z.infer<typeof memoryIndex>;
export type MemoryDetail = z.infer<typeof memoryDetail>;
