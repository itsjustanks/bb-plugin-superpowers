import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { Checkout } from "./project-context";

const statusSchema=z.object({
  outcome:z.literal("available"),
  workspace:z.object({
    checkout:z.object({
      kind:z.enum(["branch","detached","unborn"]),
      branchName:z.string().nullable().optional(),
      headSha:z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i).nullable().optional(),
    }),
    branch:z.object({currentBranch:z.string().nullable()}),
  }),
});

export type GuideCheckout={environmentId:string; branch:string|null; head:string|null; kind:"branch"|"unborn"|"detached"|"directory"};

// Project sources have no current branch. The projects.branches API can
// fetch remote refs. Use only an exact, ready environment and the uncached
// local Git status RPC. Never infer a checkout from the project's other chats.
export async function guideCheckout(sdk:BbPluginApi["sdk"], source:Checkout, signal?:AbortSignal):Promise<GuideCheckout|null>{
  const {projectId,hostId,root,environmentId}=source;
  signal?.throwIfAborted();
  try{
    const matches=environmentId?[await sdk.environments.get({environmentId,signal})]:
      await sdk.environments.list({projectId,hostId,path:root,status:"ready",limit:2,signal});
    const env=matches[0];
    if(matches.length!==1 || !env?.id || (environmentId && env.id!==environmentId) ||
      env.projectId!==projectId || env.hostId!==hostId || env.path!==root || env.status!=="ready" ||
      env.hostLifecycle!=="active" || env.lifecycle.phase!=="active")return null;
    if(env.isGitRepo===false){
      // BB stores the non-Git classification. Invalidate it if a repository
      // or a linked worktree has since appeared at this root.
      if(env.isWorktree || env.branchName || source.branch)return null;
      const marker=root.replace(/[/\\]+$/,"")+(root.includes("\\")?"\\":"/")+".git";
      const {existence}=await sdk.hosts.pathsExist({hostId,paths:[marker],signal});
      return existence[marker]===false?{environmentId:env.id,kind:"directory",branch:null,head:null}:null;
    }
    if(env.isGitRepo!==true)return null;
    const {workspace}=await sdk.plugins.callRpc({
      pluginId:"bb--git",method:"workspaceStatus",input:{environmentId:env.id},outputSchema:statusSchema,signal,
    });
    const {kind,headSha,branchName}=workspace.checkout;
    const branch=workspace.branch.currentBranch;
    if(kind==="detached" ? branch!==null : !branch || branch!==branchName)return null;
    if(kind!=="unborn" && !headSha)return null;
    if(source.branch && source.branch!==branch)return null;
    return {environmentId:env.id,kind,branch,head:headSha??null};
  }catch{
    signal?.throwIfAborted();
    return null;
  }
}
