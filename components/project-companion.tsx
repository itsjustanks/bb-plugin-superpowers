import { useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { companions, confirmCompanion, reviewCompanion, type Companion } from "@/lib/project-companions";
import "./project-companion.css";

type Review=Awaited<ReturnType<typeof reviewCompanion>>;

type Props={id:Companion;refresh:()=>void};

export function ProjectCompanion(props:Props) {
  return <CompanionSetup key={props.id} {...props}/>;
}

function CompanionSetup({id,refresh}:Props) {
  const {plugins}=useSdk();
  const nav=useBbNavigate();
  const {name,impact}=companions[id];
  const [plan,setPlan]=useState<Review>();
  const [message,show]=useState("");
  const [loading,wait]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const canChange=plan?.id===id && (plan.state==="enable" || plan.state==="install");
  const apply=plan?.state==="install"?"Install":"Enable";
  useLayoutEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  async function check(review?:Review) {
    if(pending.current || (review && review.id!==id))return;
    const controller=new AbortController();
    const {signal}=controller;
    pending.current=controller;
    wait(true);
    show("");
    try {
      const result=review ? await confirmCompanion(plugins,review,signal) : await reviewCompanion(plugins,id,signal);
      if(!result || result.id!==id || (review && result.state===review.state))throw Error();
      if(signal.aborted){
        // BB may complete a confirmed install after this tab closed. Report
        // what the fresh inventory proves without refreshing a different tab.
        if(review)toast.info(result.state==="running"?name+" is running.":"Check "+name+" in Plugins.");
        return;
      }
      setPlan(result);
      if(result.state==="running") {
        show(name+" is running.");
        refresh();
      } else if(result.state==="manage")show("Check the plugin and its source in BB settings.");
      else if(review)show("Review the new plugin status before continuing.");
    } catch {
      const text=review?"Couldn’t confirm the change. Check "+name+" in Plugins.":"Check "+name+" in Plugins.";
      if(signal.aborted){if(review)toast.info(text);return;}
      setPlan(undefined);
      show(text);
    } finally {
      if(!signal.aborted){pending.current=null;wait(false);}
    }
  }
  return <div className="sp-pr-companion">
    {message && <p role="status">{message}</p>}
    {canChange && <div>
      <strong>{apply} {name}{plan.version?" "+plan.version:""}?</strong>
      <p>Built into BB. This changes the whole server. {impact}</p>
    </div>}
    <div className="sp-pr-actions">
      {canChange ? <>
        <button type="button" disabled={loading} onClick={()=>{setPlan(undefined);show("");}}>Cancel</button>
        <button type="button" className="sp-pr-primary" disabled={loading}
          onClick={e=>{if(e.nativeEvent.isTrusted)void check(plan);}}>{loading?"Checking…":apply+" "+name}</button>
      </> : <>
        <button type="button" disabled={loading} onClick={()=>void check()}>
          {loading?"Checking…":plan?.state==="running"?"Refresh":"Set up "+name}
        </button>
        <button type="button" disabled={loading} onClick={()=>nav.experimental_toSettings({section:"plugins"})}>Open Plugins</button>
      </>}
    </div>
  </div>;
}
