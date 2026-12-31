import { expect, it } from "vitest";
import { projectRuns, runPage, size, workSummary } from "../lib/agent-runs";
import { thread } from "./fixtures";

it("prioritizes decisions inside idle branches and keeps aggregate counts across pages and folds",()=>{
  const base=thread("base");
  const {roots}=projectRuns(base.projectId,[
    thread("active",{parentThreadId:"base",status:"active"}),
    thread("idle",{parentThreadId:"base"}),
    thread("q",{parentThreadId:"idle",queuedWork:"waiting"}),
    thread("choice",{lifecycleOwnerThreadId:"idle",hasPendingInteraction:true}),
    thread("broken",{parentThreadId:"idle",status:"error"}),
    base,
  ]);
  const run=roots[0]!;
  const page=runPage(run,new Set(),2);
  expect(page.more).toBe(true);
  expect(page.rows[0]?.node.thread.id).toBe("idle");
  expect(page.rows[1]?.rails).toEqual([1]);
  const closed=runPage(run,new Set(["idle"]),2);
  expect(closed.rows.map(r=>r.node.thread.id)).toEqual(["idle","active"]);
  expect(closed.more).toBe(false);
  expect(size(run.below)).toBe(5);
  expect(workSummary(run.below)).toBe("2 to review · 1 working · 1 waiting");
  expect(run.below.quiet).toBe(1);
});

it("keeps projects, hidden chains, forks, cycles and lifecycle owners separate",()=>{
  const {roots,nodes}=projectRuns("proj_a",[
    thread("lead"),thread("visible",{lifecycleOwnerThreadId:"lead"}),
    thread("foreign",{projectId:"proj_b",parentThreadId:"lead"}),
    thread("hidden",{isHidden:true,parentThreadId:"lead"}),
    thread("under-hidden",{parentThreadId:"hidden"}),
    thread("loop",{parentThreadId:"loop"}),
    thread("fork",{originKind:"fork",parentThreadId:"lead"}),
    thread("prior",{sourceThreadId:"lead"}),
    thread("prior-child",{parentThreadId:"prior"}),
    thread("closed",{parentThreadId:"lead",archivedAt:20}),
  ]);
  expect([...nodes.keys()]).toEqual(["lead","visible"]);
  expect(size(roots[0]!.below)).toBe(1);
  expect(workSummary(roots[0]!.below)).toBe("");
});

it("paginates long chains without recursive rendering",()=>{
  const threads=Array.from({length:5000},(_,i)=>thread(String(i),{parentThreadId:i?String(i-1):null}));
  const {roots}=projectRuns("proj_a",threads.reverse());
  expect(size(roots[0]!.below)).toBe(4999);
  expect(runPage(roots[0]!,new Set(),6).rows.map(r=>r.depth)).toEqual([1,2,3,4,5,6]);
});
