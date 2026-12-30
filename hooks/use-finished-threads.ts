import { useEffect, useMemo, useRef, useState } from "react";
import { useSdk, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { activityKind, liveStatus } from "@/lib/thread-activity";
import { suggestionLifetime } from "@/lib/project-activity";

type Client=ReturnType<typeof useSdk>;
type Target=[string,string,number];

// Reading a thread also advances updatedAt. Use only BB's durable transition
// and the exact last top-level completion. Idle alone includes interruptions.
export async function finished(sdk:Client,[threadId,,at]:Target,signal:AbortSignal) {
  const events=await sdk.threads.events.list({threadId,types:["turn/started","turn/completed"],
    limit:16,order:"desc",signal});
  const start=events.find(e=>e.type==="turn/started" && e.threadId===threadId &&
    e.scope.kind==="turn" && !e.data.parentToolCallId);
  const end=events[0];
  return !signal.aborted && start?.scope.kind==="turn" && end?.type==="turn/completed" &&
    end.threadId===threadId && end.scope.kind==="turn" && end.scope.turnId===start.scope.turnId &&
    end.seq>start.seq && end.data.status==="completed" && Math.abs(end.createdAt-at)<=60_000;
}

export function recentTargets(threads:readonly Thread[],now:number):Target[] {
  return threads.filter(t=>!t.isHidden && !t.isArchived && t.archivedAt==null &&
    t.status==="idle" && t.runtimeStatus==="idle" && activityKind(liveStatus(t))==="quiet" &&
    t.experimental_statusChangedAt>t.createdAt && t.experimental_statusChangedAt<=now &&
    now-t.experimental_statusChangedAt<suggestionLifetime)
    .sort((a,b)=>b.experimental_statusChangedAt-a.experimental_statusChangedAt || a.id.localeCompare(b.id))
    .slice(0,12).map(t=>[t.id,t.projectId,t.experimental_statusChangedAt]);
}

// Only while the activity centre is open. Two bounded readers, no history
// scans, no polling. A rename or read does not trigger more event lookups.
export function useFinishedThreads(threads:readonly Thread[],now:number) {
  const sdk=useSdk();
  const api=useRef(sdk);
  api.current=sdk;
  const cache=useRef(new Map<string,boolean>());
  const targets=useMemo(()=>recentTargets(threads,Math.max(now,Date.now())),[threads,now]);
  const key=JSON.stringify(targets);
  const [checked,set]=useState<{key:string; completed:ReadonlySet<string>}>();
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const pending:Target[]=JSON.parse(key);
    const keep=new Set(pending.map(t=>JSON.stringify(t)));
    for(const id of cache.current.keys()) if(!keep.has(id))cache.current.delete(id);
    async function read(){
      while(pending.length && !signal.aborted){
        const target=pending.shift()!;
        const id=JSON.stringify(target);
        if(cache.current.has(id))continue;
        const success=await finished(api.current,target,signal).catch(()=>false);
        if(!signal.aborted)cache.current.set(id,success);
      }
    }
    void Promise.all([read(),read()]).then(()=>{
      if(!signal.aborted)set({key,completed:new Set([...keep].filter(id=>cache.current.get(id)))});
    });
    return ()=>controller.abort();
  },[key]);
  const done=useMemo(()=>new Set(targets.filter(target=>checked?.completed.has(JSON.stringify(target)))
    .map(([id])=>id)),[checked,targets]);
  return {checking:checked?.key!==key && targets.length>0, done};
}
