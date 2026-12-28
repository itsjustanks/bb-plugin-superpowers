import { FOLDER_BRIEF_PATH, type FolderBrief } from "@/lib/folder-brief";

type Command = { folderId: string } & (
  | { action:"read" }
  | { action:"save"; expected:string | null; layoutRevision:number; enabled:boolean; text:string; projects:string[] }
  | { action:"clear"; expected:string }
  | { action:"add"; expected:string; layoutRevision:number; threadIds:string[] }
);

type Addition = Extract<Command, {action:"add"}>;
export function briefRequest(command: Addition): Promise<void>;
export function briefRequest(command: Exclude<Command, Addition>, signal?: AbortSignal): Promise<FolderBrief>;
export async function briefRequest(command: Command, signal?: AbortSignal): Promise<FolderBrief | void> {
  const response = await fetch("/api/v1/plugins/superpowers/http" + FOLDER_BRIEF_PATH, {
    credentials:"same-origin", cache:"no-store", redirect:"error", method:"POST", signal,
    headers:{"Content-Type":"application/json"}, body:JSON.stringify(command),
  });
  if (!response.ok) throw new Error(String(response.status));
  if (command.action === "add") return;
  return response.json();
}
