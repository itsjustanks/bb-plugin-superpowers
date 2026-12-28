import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { purposeRecord } from "./project-info";

export const purposeKey=(project:string,thread:string|null)=>"purpose:"+project+":"+(thread??"project");

// Keep explicit directory labels separate. Finding threads never reads a
// notebook, a bot's private rules, a file or any part of the chat transcript.
export async function readPurpose(bb:BbPluginApi, project:string, thread:string|null) {
  const stored=await bb.storage.kv.get<unknown>(purposeKey(project,thread));
  return purposeRecord.parse(stored??{revision:0,purpose:""});
}
