import type { useSdk } from "@get-bb/plugin-sdk/app";

// Only copies distributed with this BB build. No arbitrary plugin ids, URLs,
// settings, experiment flags or credentials can come from an agent or a chat.
export const companions = {
  tasks: { name:"BB Tasks", source:"builtin:tasks",
    impact:"Use BB’s task boards and delegate work. This step creates no board, tasks or agents." },
  memory: { name:"BB Memory", source:"builtin:memory",
    impact:"BB Memory can share global and project summaries with agents. Private Superpowers notes stay private." },
} as const;
export type Companion = keyof typeof companions;
type Plugins = Pick<ReturnType<typeof useSdk>["plugins"],"list"|"experimental_getSafeMode"|"enable"|"install">;
type Review = {
  id: Companion;
  state: "enable"|"install"|"running"|"manage";
  version: string | null;
};

export async function reviewCompanion(plugins:Plugins,id:Companion,signal?:AbortSignal):Promise<Review> {
  const blocked:Review = {id,state:"manage",version:null};
  if(id!=="memory" && id!=="tasks")return blocked;
  const safeMode=await plugins.experimental_getSafeMode({signal});
  if(signal?.aborted || safeMode.enabled!==false)return blocked;
  const {plugins:installed}=await plugins.list({signal});
  if(signal?.aborted)return blocked;
  const matches=installed.filter(p=>p.id===id);
  const source=companions[id].source;
  if(!matches.length && !installed.some(p=>p.source===source))return {id,state:"install",version:null};
  const [row]=matches;
  if(matches.length!==1 || !row || row.source!==source || row.isOrphanedBuiltin || !row.version)return blocked;
  if(!row.enabled && row.status==="disabled")return {id,state:"enable",version:row.version};
  if(row.enabled && row.status==="running")return {id,state:"running",version:row.version};
  return blocked;
}

const pending=new Set<Companion>();
export async function confirmCompanion(plugins:Plugins,review:Review,signal:AbortSignal) {
  const {id,state,version}=review;
  if(pending.has(id) || signal.aborted || (state!=="enable" && state!=="install"))return;
  pending.add(id);
  try {
    const fresh=await reviewCompanion(plugins,id,signal);
    if(signal.aborted || fresh.state!==state || fresh.version!==version)return;
    // No implicit retry or chained enable. Re-read BB even on a lost reply.
    try {
      if(state==="install")await plugins.install({source:companions[id].source});
      else await plugins.enable({pluginId:id});
    } catch { /* Verify the authoritative state below. */ }
    return await reviewCompanion(plugins,id);
  } finally {
    pending.delete(id);
  }
}
