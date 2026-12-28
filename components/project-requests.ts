import { PROJECT_HOME, projectConnections, projectTasks, type ProjectRequest, type ProjectConnections,
  type ProjectTaskPage } from "@/lib/project-home";

type Tasks = Extract<ProjectRequest,{action:"tasks"}>;
export function projectFetch(cmd: Tasks, signal?:AbortSignal):Promise<ProjectTaskPage>;
export function projectFetch(cmd: Exclude<ProjectRequest,Tasks>, signal?:AbortSignal):Promise<ProjectConnections>;
export async function projectFetch(cmd:ProjectRequest, signal?:AbortSignal) {
  const res=await fetch("/api/v1/plugins/superpowers/http"+PROJECT_HOME,{
    method:"POST", credentials:"same-origin", cache:"no-store", redirect:"error", signal,
    headers:{"Content-Type":"application/json"}, body:JSON.stringify(cmd),
  });
  if (!res.ok) throw Error(String(res.status));
  const data=await res.json();
  const result=cmd.action==="tasks"?projectTasks.parse(data):projectConnections.parse(data);
  if (result.projectId!==cmd.projectId) throw Error("Project changed");
  return result;
}
