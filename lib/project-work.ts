import { z } from "zod";
import { projectKey } from "./project-home";
import { taskStatus } from "./task-contract";

export const PROJECT_WORK="/project-work";
const id=z.string().regex(/^[\w-]{1,160}$/);
export const workThreadId=z.string().regex(/^thr_[\w-]{1,128}$/);
const parentId=workThreadId;
const title=z.string().trim().min(1).max(240).regex(/^[^\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+$/);
const token=z.string().regex(/^[a-f0-9]{32}$/);
const modelName=z.string().min(1).max(260).regex(/^[^\x00-\x1f\x7f]+$/);
const selection=z.object({
  providerId:id,model:modelName,reasoningLevel:z.string().max(80),serviceTier:z.string().max(80).optional(),
}).strict();
const row=z.object({id,key:z.string().regex(/^[A-Z][A-Z0-9]{0,9}-[1-9]\d*$/),title:z.string().max(240),status:taskStatus});
const assignment={projectId:projectKey,board:id,taskId:id,parentId};
const workspace=z.enum(["worktree","reuse"]);
const subthread={projectId:projectKey,parentId};
export const SUBTHREAD_INSTRUCTIONS_MAX=6000;
export const subthreadDraft=z.object({
  title:z.union([z.literal(""),title]),
  instructions:z.string().trim().min(1).max(SUBTHREAD_INSTRUCTIONS_MAX).refine(value=>!value.includes("\x00")),
}).strict();
export const workRequest=z.discriminatedUnion("action",[
  z.object({action:z.literal("board"),projectId:projectKey,nonce:token,name:title,prefix:z.string().regex(/^[A-Z][A-Z0-9]{0,9}$/)}).strict(),
  z.object({action:z.literal("create"),projectId:projectKey,nonce:token,board:id,title,description:z.string().trim().max(6000),
    priority:z.enum(["none","low","medium","high","urgent"])}).strict(),
  z.object({action:z.literal("review"),...assignment}).strict(),
  z.object({action:z.literal("launch"),...assignment,token,workspace,selection}).strict(),
  z.object({action:z.literal("release"),...assignment,token,confirmed:z.literal(true)}).strict(),
  z.object({action:z.literal("subthread-review"),...subthread}).strict(),
  z.object({action:z.literal("subthread-launch"),...subthread,...subthreadDraft.shape,token,workspace,selection}).strict(),
]);
const workResults=z.discriminatedUnion("action",[
  z.object({action:z.literal("board"),projectId:projectKey,board:id}),
  z.object({action:z.literal("create"),projectId:projectKey,board:id,task:row}),
  z.object({action:z.literal("review"),...assignment,token,task:row,prompt:z.string().max(16000),parent:title,
    environmentId:id.nullable(),location:z.string().max(360),base:z.string().max(280).nullable(),selection}),
  z.object({action:z.literal("launch"),...assignment,childId:parentId,linked:z.boolean()}),
  z.object({action:z.literal("release"),...assignment}),
  z.object({action:z.literal("subthread-review"),...subthread,token,parent:title,
    environmentId:id.nullable(),location:z.string().max(360),base:z.string().max(280).nullable(),selection}),
  z.object({action:z.literal("subthread-launch"),...subthread,childId:parentId}),
]);
const recovery=z.object({action:z.literal("review"),...assignment,existing:workThreadId.nullable(),
  releaseToken:token.optional()}).strict().refine(reply=>!reply.existing || !reply.releaseToken);
export const workReply=z.union([workResults,recovery]);
export type WorkRequest=z.infer<typeof workRequest>;
export type WorkReply=z.infer<typeof workReply>;
export type WorkReview=Extract<WorkReply,{action:"review";token:string}>;
export type WorkRecovery=z.infer<typeof recovery>;
export type SubthreadReview=Extract<WorkReply,{action:"subthread-review"}>;
