import { useEffect, useState } from "react";
import { useSdk, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { contextLevel, eligibleOrigin } from "@/lib/project-handoff";
import { activityDuration, liveStatus } from "@/lib/thread-activity";
import { reviewHandoff } from "./project-handoff";
import { useT } from "./chat-context";
import { Icon } from "./ui/icon";

export function longRun(thread:Thread,now:number) {
  const start=thread.experimental_statusChangedAt;
  return !!start && now-start>=30*60_000 && thread.status==="active" && liveStatus(thread)==="Working";
}

// Only the explicitly expanded row reads BB's context snapshot. Never request
// a model estimate or use the length of a conversation as a token estimate.
export function ThreadHealth({thread,now}:{thread:Thread;now:number}) {
  const t=useT();
  const sdk=useSdk();
  const [reading,set]=useState<ReturnType<typeof contextLevel>>();
  const [refresh,reload]=useState(0);
  const id=thread.id;
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    set(undefined);
    void (async()=>{
      try {
        const data=await sdk.threads.context({threadId:id,signal});
        if(!signal.aborted)set(contextLevel(data.usage));
      }catch{if(!signal.aborted)set(null);}
    })();
    return ()=>controller.abort();
  },[id,refresh]);
  const elapsed=activityDuration({thread,status:liveStatus(thread)},now);
  const long=longRun(thread,now);
  return <div className="sp-pulse-health" data-high={reading?.high || undefined}>
    <div><b>{t("pulse.health")}</b>
      <button type="button" disabled={reading===undefined} aria-label="Refresh context reading"
        onClick={()=>reload(v=>v+1)}>Refresh</button>
    </div>
    <span>{reading===undefined ? "Checking context…" : reading ?
      (reading.estimated?"Estimated ":"")+reading.percent+"% context used" : "Context usage unavailable"}
      {elapsed && " · "+elapsed+" active"}</span>
    {reading && <span>{reading.used.toLocaleString()} of {reading.limit.toLocaleString()} tokens</span>}
    {reading && <meter min={0} low={reading.limit*.8} high={reading.limit*.95} optimum={0} max={reading.limit} value={Math.min(reading.limit,reading.used)}
      aria-label="Model context used" title={reading.used.toLocaleString()+" of "+reading.limit.toLocaleString()+" tokens"}/>}
    {reading?.high && <p>Context is filling up. Review a short handoff before starting more work.</p>}
    {long && <p>Long run. Check the latest step before starting another worker.</p>}
    {eligibleOrigin(thread) && <button type="button" onClick={e=>reviewHandoff(thread,e.currentTarget)}>
      Review handoff <Icon name="ArrowUpRight"/></button>}
  </div>;
}
