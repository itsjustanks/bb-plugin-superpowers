import { z } from "zod";
import { LINK_PAGE, taskStatus } from "./task-contract";

export const PROJECT_HOME = "/project-home";
export const projectKey = z.string().regex(/^proj_[A-Za-z0-9_-]{1,128}$/);
const key = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const revision = z.string().regex(/^[0-9a-f]{64}$/);
const override = z.enum(["on","off"]).nullable();
const bookmark = z.object({ board:key, cursor:z.string().min(1).max(2048).optional() }).strict();
export const projectRequest = z.discriminatedUnion("action", [
  z.object({action:z.literal("tasks"),projectId:projectKey,page:bookmark.optional()}).strict(),
  z.object({action:z.literal("connections"),projectId:projectKey}).strict(),
  z.object({action:z.literal("set"),projectId:projectKey,connection:key,expected:revision,override}).strict(),
]);
export type ProjectRequest = z.infer<typeof projectRequest>;
export const projectTasks = z.object({
  projectId:projectKey,
  boards:z.array(z.object({id:key,name:z.string().max(240)})),
  board:key.nullable(),
  rows:z.array(z.object({id:key,key:z.string().max(100),title:z.string().max(240),status:taskStatus})).max(LINK_PAGE),
  next:bookmark.nullable(),
});
export const projectConnections = z.object({
  projectId:projectKey,
  rows:z.array(z.object({
    id:key, name:z.string().max(240), slug:z.string().max(240),
    on:z.boolean(), enabled:z.boolean(), override, revision,
  }).strict()),
});
export type ProjectTaskPage = z.infer<typeof projectTasks>;
export type ProjectConnections = z.infer<typeof projectConnections>;
export type ProjectConnection = ProjectConnections["rows"][number];
export type Override = ProjectConnection["override"];
