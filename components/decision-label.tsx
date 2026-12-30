import { useEffect, useRef, useState } from "react";
import { useSdk, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { useT } from "./chat-context";

type Client=ReturnType<typeof useSdk>;
type Pending=Awaited<ReturnType<Client["threads"]["interactions"]["list"]>>[number];

// Discard prompt, command and permission content. A link still opens the
// original interaction, which is the only place a decision can be made.
export function decisionKind(rows:Pending[],id:string,now:number) {
  const pending=rows.filter(r=>r.threadId===id && r.status==="pending" &&
    (r.expiresAt==null || r.expiresAt>now));
  if(pending.some(r=>r.payload.kind==="approval"))return "pulse.approval";
  if(pending.some(r=>r.payload.kind==="user_question"))return "pulse.question";
  return "status.waitingReply";
}

export function DecisionLabel({thread}:{thread:Thread}) {
  const sdk=useSdk();
  const api=useRef(sdk);
  api.current=sdk;
  const t=useT();
  const [value,set]=useState<ReturnType<typeof decisionKind>>("status.waitingReply");
  const {id}=thread;
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const timer=setTimeout(async()=>{
      try{
        const rows=await api.current.threads.interactions.list({threadId:id,signal});
        if(!signal.aborted)set(decisionKind(rows,id,Date.now()));
      }catch{ /* Generic BB decision label remains available. */ }
    },160);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[id]);
  return <>{t(value)}</>;
}
