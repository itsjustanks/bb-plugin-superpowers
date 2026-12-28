import { z } from "zod";
import { projectKey } from "./project-home";

export const PROJECT_MEMORY = "/project-memory";
export const MAX_SUMMARY = 400;
export const MAX_DETAILS = 16_000;
export const MAX_AGREEMENT = 4_000;
const source = z.enum(["private","bb"]);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const revision = z.number().int().nonnegative();
const target = {projectId:projectKey,source,id,version:z.number().int().positive()};
const summary = z.string().trim().min(1).max(MAX_SUMMARY);
const details = z.string().trim().max(MAX_DETAILS);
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
  z.strictObject({action:z.literal("agreements"),...local,...agreements}),
]);

const entry = z.strictObject({id,version:target.version,summary});
export const privateMemory = z.strictObject({
  ...local,...agreements,rows:z.array(entry.extend({details})).max(100),
}).refine(state=>state.rows.every(row=>row.version<=state.revision) &&
  new Set(state.rows.map(row=>row.id)).size===state.rows.length);

export const memoryIndex = z.discriminatedUnion("source",[
  z.strictObject({...local,...agreements,rows:z.array(entry).max(100)}),
  z.strictObject({projectId:projectKey,source:z.literal("bb"),rows:z.array(entry.extend({name:z.string().max(80)}))}),
]);
export const memoryDetail = z.strictObject({...target,summary,details});
export type MemoryRequest = z.infer<typeof memoryRequest>;
export type MemoryIndex = z.infer<typeof memoryIndex>;
export type MemoryDetail = z.infer<typeof memoryDetail>;
