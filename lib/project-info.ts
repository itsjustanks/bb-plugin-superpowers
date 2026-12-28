import { z } from "zod";
import { threadIdPattern } from "./provider-sessions";
import { invalidLesson } from "./thread-context";
import { projectKey } from "./project-home";

export const PROJECT_INFO = "/project-info";
export const MAX_CONTEXTS=16;
export const MAX_NOTE=3200;
export const MAX_PURPOSE=200;
const revision=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const id=z.string().regex(/^[a-f0-9]{32}$/);
const threadId=z.string().regex(threadIdPattern);
const title=z.string().trim().min(1).max(80);
const body=z.string().trim().min(1).max(MAX_NOTE);
const purpose=z.string().trim().max(MAX_PURPOSE).refine(s=>!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s));
export const noteBook=z.object({
  revision, notes:z.array(z.object({id,title,body}).strict()).max(MAX_CONTEXTS),
}).strict();
export const purposeRecord=z.object({revision,purpose}).strict();

const shareable = purpose.refine(text => !invalidLesson({ doing:text, avoid:"" }));
const identity={projectId:projectKey};
export const stages=z.enum(["on_track","at_risk","off_track","paused","complete"]);
export const UPDATE_LIMIT=480;
const message=z.string().trim().max(UPDATE_LIMIT).refine(s=>!/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s));
export const statusLog=z.object({...identity,revision,entries:z.array(z.strictObject({
  id, stage:stages, message, at:z.number().int().nonnegative().max(8640000000000000),
})).max(8)}).strict();
export type ProjectLog=z.infer<typeof statusLog>;
export const infoRequest=z.discriminatedUnion("action",[
  z.strictObject({...identity,action:z.literal("status")}),
  z.strictObject({...identity,action:z.literal("update"),revision,stage:stages,message}),
  z.strictObject({...identity,action:z.literal("remove-update"),revision,id}),
  z.object({...identity,action:z.literal("read"),threadId:threadId.nullable()}).strict(),
  z.object({...identity,action:z.literal("purpose"),threadId:threadId.nullable(),purpose:shareable,revision}).strict(),
  z.object({...identity,action:z.literal("save"),id:id.nullable(),title,body,revision}).strict(),
  z.object({...identity,action:z.literal("delete"),id,revision}).strict(),
  z.object({...identity,action:z.literal("agents"),threadId}).strict(),
]);
export const contextDetails=z.object({...identity,threadId:threadId.nullable(),project:purposeRecord,
  chat:purposeRecord.nullable(),book:noteBook}).strict();
export const agentsResult=z.object({...identity,threadId,truncated:z.boolean(),agents:z.array(z.object({
  label:z.string().min(1).max(120),status:z.enum(["completed","error","interrupted","pending"]),
}).strict()).max(24)}).strict();

export type InfoRequest=z.infer<typeof infoRequest>;
export type Details=z.infer<typeof contextDetails>;
export type Notebook=z.infer<typeof noteBook>;
export type ProjectPurpose=z.infer<typeof purposeRecord>;
export type AgentPage=z.infer<typeof agentsResult>;
