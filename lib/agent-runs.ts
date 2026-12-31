import type { PluginSidebarThread as Thread } from "@get-bb/plugin-sdk/app";
import { activityKind, activityOrder, liveStatus, parentOf, projectTree, type ActivityRow } from "./thread-activity";

export type WorkCounts = Record<ActivityRow["kind"], number>;
export const counts = (): WorkCounts => ({attention:0, running:0, waiting:0, quiet:0});
export const size = (n:WorkCounts) => n.running + n.attention + n.waiting + n.quiet;

export function workSummary(n:WorkCounts) {
  return [n.attention && n.attention+" to review",
    n.running && n.running+" working", n.waiting && n.waiting+" waiting"].filter(Boolean).join(" · ");
}

export type RunNode = ActivityRow & { children: RunNode[]; below: WorkCounts };

// Build only from rows already authorised for the surface. In particular a
// project fleet cannot import the composer's cross-project relationships.
export function runIndex(rows:readonly ActivityRow[]) {
  const nodes=new Map<string,RunNode>();
  for (const row of rows) {
    if (row.thread.originKind==="fork" || row.thread.sourceThreadId) continue;
    nodes.set(row.thread.id,{...row,children:[],below:counts()});
  }
  const roots:RunNode[]=[];
  for (const node of nodes.values()) {
    const parent=node.parent && nodes.get(node.parent.id);
    if(parent) parent.children.push(node);
    else roots.push(node);
  }
  // Iterative postorder so a deep chain can't exhaust the JS stack.
  const ordered=[...roots];
  for(const node of ordered) for(const child of node.children) ordered.push(child);
  const priority=(node:RunNode)=>node.kind==="attention" || node.below.attention ? 0 :
    node.kind==="running" || node.below.running ? 1 : node.kind==="waiting" || node.below.waiting ? 2 : 3;
  const compare=(a:RunNode,b:RunNode)=>priority(a)-priority(b) || activityOrder(a,b);
  for(let i=ordered.length-1;i>=0;i--) {
    const node=ordered[i]!;
    node.children.sort(compare);
    for(const child of node.children) {
      node.below[child.kind]++;
      for(const key of ["running","attention","waiting","quiet"] as const) node.below[key]+=child.below[key];
    }
  }
  return {roots:roots.filter(r=>r.children.length).sort(compare), nodes};
}

export function projectRuns(projectId:string, threads:readonly Thread[]) {
  const {visible,hasRoot}=projectTree(projectId,threads);
  const rows:ActivityRow[]=[];
  for(const thread of visible.values()) {
    if(!hasRoot(thread.id)) continue;
    const status=liveStatus(thread);
    rows.push({thread,status,kind:activityKind(status),parent:visible.get(parentOf(thread)??"")});
  }
  return runIndex(rows);
}

// Walk at most one page past the fold. Expanding one branch doesn't reset
// the user's choices in the others.
export function runPage(root:RunNode, folded:ReadonlySet<string>, limit:number) {
  const page:{node:RunNode;depth:number;last:boolean;rails:number[]}[]=[];
  const stack=[{owner:root,index:0}];
  while(stack.length && page.length<=limit) {
    const frame=stack[stack.length-1]!;
    const node=frame.owner.children[frame.index++];
    if(!node) { stack.pop(); continue; }
    const rails:number[]=[];
    // Columns deeper than four share the final indent and name the parent.
    for(let i=0;i<Math.min(stack.length-1,3);i++) {
      if(stack[i]!.index<stack[i]!.owner.children.length) rails.push(i+1);
    }
    page.push({node,depth:stack.length,last:frame.index===frame.owner.children.length,rails});
    if(node.children.length && !folded.has(node.thread.id)) stack.push({owner:node,index:0});
  }
  return {rows:page.slice(0,limit),more:page.length>limit};
}
