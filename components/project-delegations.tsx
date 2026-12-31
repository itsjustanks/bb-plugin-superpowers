import { projectRuns, size, workSummary } from "@/lib/agent-runs";
import { AgentRun, childCount, WorkMix } from "./agent-run";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useBbNavigate, type PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import type { AgentPage } from "@/lib/project-info";
import { infoFetch } from "./project-info-request";
import { Icon } from "./ui/icon";
import "./project-delegations.css";

type Props = { projectId:string; threads:Thread[]; parent?:Thread; close?:()=>void };
export function ProjectDelegations(props:Props) {
  return <Delegations key={JSON.stringify([props.projectId, props.parent?.id])} {...props}/>;
}

function Delegations({ projectId, threads, parent, close }:Props) {
  const nav = useBbNavigate();
  const heading = useId();
  const [picked, pick] = useState<string>();
  const {roots,nodes}=useMemo(()=>projectRuns(projectId,threads),[projectId,threads]);
  const selected=parent?.projectId===projectId ? nodes.get(parent.id) : undefined;
  const choice=roots.find(r=>r.thread.id===picked);
  const lead=choice ?? roots.find(r=>r===selected) ?? roots[0];
  const review=choice?.thread ?? selected?.thread ?? (!parent ? lead?.thread : undefined);
  const [all,showAll]=useState(false);
  const featured=roots.slice(0,3);
  if(lead && !featured.includes(lead)) featured[2]=lead;
  const total=roots.reduce((n,r)=>n+size(r.below),0);
  if (!lead && !review) return null;
  return <section className="sp-pr-block sp-delegations" aria-labelledby={total ? heading : undefined}
    aria-label={total ? undefined : "Delegated work"}>
    {lead && <>
      <header className="sp-delegations-heading">
        <h3 id={heading}>Delegated work</h3>
        <span>{childCount(total)}</span>
      </header>
      {roots.length>1 && <div className="sp-fleet" role="group" aria-label="Parent threads">
        {(all ? roots : featured).map(run=><button type="button" key={run.thread.id} aria-pressed={run===lead}
          title={run.thread.displayTitle} onClick={()=>pick(run.thread.id)}>
          <bdi>{run.thread.displayTitle}</bdi>{" "}
          <small>{workSummary(run.below) || childCount(size(run.below))}</small>
          <WorkMix work={run.below}/>
        </button>)}
      </div>}
      {roots.length>3 && <button type="button" className="sp-delegations-action" aria-expanded={all}
        onClick={()=>showAll(!all)}>{all?"Show fewer parents":"Show all "+roots.length+" parents"}</button>}
      <AgentRun fleet={roots.length>1} key={lead.thread.id} root={lead} open={thread=>{
        close?.();
        nav.toThread(thread.id);
      }}/>
    </>}
    {review && lead && lead.thread.id!==review.id && <small>Provider activity for {review.displayTitle}</small>}
    {review && <ProviderReview key={review.id} chat={review}/>}
  </section>;
}

const providerStatus: Record<AgentPage["agents"][number]["status"], string> = {
  pending: "Pending", completed: "Completed", error: "Error", interrupted: "Interrupted",
};
type Review = { state:"loading" | "error" } | { state:"ready"; page:AgentPage };

function ProviderReview({ chat }: { chat:Thread }) {
  const [review, setReview] = useState<Review>();
  const request = useRef<AbortController | undefined>(undefined);
  const details = useId();
  function cancel() {
    request.current?.abort();
    request.current = undefined;
  }
  useLayoutEffect(() => cancel, []);

  async function toggle() {
    if (review && review.state !== "error") {
      cancel();
      setReview(undefined);
      return;
    }
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setReview({ state:"loading" });
    try {
      const page = await infoFetch({ action:"agents", projectId:chat.projectId, threadId:chat.id }, controller.signal);
      if (request.current === controller) setReview({ state:"ready", page });
    } catch {
      if (request.current === controller) setReview({ state:"error" });
    } finally {
      if (request.current === controller) request.current = undefined;
    }
  }

  const label = !review ? "Review provider agents" : review.state === "error"
    ? "Retry provider review" : "Hide provider agents";
  return <div className="sp-delegations-review">
    <button type="button" className="sp-delegations-action" aria-expanded={!!review} aria-controls={details}
      onClick={toggle}><Icon name="GitBranch"/>{label}</button>
    <div id={details} hidden={!review}>
      {review && <p>Recent provider agents in <strong>{chat.displayTitle}</strong></p>}
      {review?.state === "loading" && <p role="status">Reading recent delegation activity…</p>}
      {review?.state === "error" && <p role="alert">Couldn’t read provider delegation activity.</p>}
      {review?.state === "ready" && <>
        {review.page.agents.length ? <ul aria-label="Recent provider agents">
          {review.page.agents.map(({ label, status }, index) => <li key={index}>
            <span>{label}</span><small>{providerStatus[status]}</small>
          </li>)}
        </ul> : <p role="status">No delegation activity in the recent timeline.</p>}
        {review.page.truncated && <p>Only a recent slice of the timeline was checked.</p>}
      </>}
    </div>
  </div>;
}
