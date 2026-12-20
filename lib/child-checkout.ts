import { z } from "zod";
import type { useSdk } from "@get-bb/plugin-sdk/app";
import type { Child } from "./child-archive";

// BB Git supplies the comparison on the environment's own machine. Project
// only the evidence used by Superpowers, without inspecting files or commits.
const comparison = z.object({
  mergeBaseBranch: z.string(),
  baseRef: z.string().nullable(),
  aheadCount: z.number().int().nonnegative(),
  squashMergeCheckComplete: z.boolean(),
  hasCommittedUnmergedChanges: z.boolean(),
});
export const gitStatus = z.object({
  outcome: z.string(),
  workspace: z.object({
    checkout: z.object({
      kind: z.string(),
      branchName: z.string().nullable().optional(),
      headSha: z.string().nullable().optional(),
    }),
    branch: z.object({ currentBranch: z.string().nullable(), defaultBranch: z.string() }),
    workingTree: z.object({
      hasUncommittedChanges: z.boolean(),
      fileCount: z.number().int().nonnegative(),
      state: z.string(),
    }),
    mergeBase: comparison.nullable(),
  }).optional(),
});

export const gitContract = {
  status: {
    input: z.object({ keys: z.array(z.string()) }),
    // The keyed cache is shared with BB Git itself. Narrow *after* the cache,
    // so mounting our list first cannot strip fields another reader needs.
    output: z.record(z.string(), z.unknown()),
  },
};

type Sdk = ReturnType<typeof useSdk>;
type Source = Pick<Child, "environment" | "experimental_workEnvironmentIds">;
type Status = z.infer<typeof gitStatus>;
type Tone = "neutral" | "merged" | "changes" | "unknown";
export type CheckoutSummary = {
  label: string;
  tone: Tone;
  detail: string;
  branch?: string;
};

const unknown = (detail: string, branch?: string): CheckoutSummary =>
  ({ label: "Unknown", detail, tone: "unknown", branch });

export function childEnvironment(row: Source) {
  const ids = new Set(row.experimental_workEnvironmentIds);
  if (row.environment?.id) ids.add(row.environment.id);
  return ids.size === 1 ? [...ids][0] : undefined;
}

export function childCheckout(row: Source, parentEnvironment: string | null, status?: Status): CheckoutSummary | null {
  const id = childEnvironment(row);
  const branch = row.environment?.branchName || undefined;
  if (!id) return row.experimental_workEnvironmentIds.length
    ? { label: "Multiple", detail: "Multiple checkouts. Review each separately.", tone: "neutral" }
    : null;
  if (id === parentEnvironment) return {
    label: "Shared", tone: "neutral", detail: "Shares the parent’s checkout. No separate child merge.", branch,
  };
  const kind = row.environment?.isWorktree ? "Worktree" : "Checkout";
  if (!status) return { label: "Checking", tone: "neutral", detail: kind + " · Checking Git status", branch };
  if (status.outcome === "not_applicable") return {
    label: "No Git", tone: "neutral", detail: "No Git comparison for this checkout.", branch,
  };
  const w = status.workspace;
  if (status.outcome !== "available" || !w) return unknown(kind + " · Git unavailable", branch);
  const name = w.checkout.branchName;
  if (w.checkout.kind !== "branch" || !name || w.branch.currentBranch !== name ||
      (branch && name !== branch) || !isCommitId(w.checkout.headSha))
    return unknown(kind + " · No verified branch tip", branch);
  const dirty = hasEdits(w.workingTree);
  const base = w.mergeBase;
  const target = base?.mergeBaseBranch;
  const summary = (label: string, tone: Tone, detail: string): CheckoutSummary => ({
    label: dirty ? label + " · edits" : label,
    tone: dirty ? "changes" : tone,
    branch: name,
    detail: kind + " · " + name + (target ? " → " + target : "") + ". " + detail +
      " Based on local Git refs." + (dirty ? " Uncommitted or untracked files." : ""),
  });
  if (sameBranch(name, target ?? w.branch.defaultBranch)) return summary("Base", "neutral", "On the comparison branch.");
  if (!base || !target || !isCommitId(base.baseRef) || !base.squashMergeCheckComplete ||
    base.hasCommittedUnmergedChanges !== (base.aheadCount > 0))
    return summary("Unknown", "unknown", "Merge check incomplete.");
  if (base.aheadCount > 0) return summary("Unmerged", "changes",
    base.aheadCount + (base.aheadCount === 1 ? " commit" : " commits") + " ahead in BB Git.");
  return summary("Merged", "merged", base.baseRef === w.checkout.headSha
    ? "The base includes this commit." : "BB Git found equivalent changes on the base.");
}

function sameBranch(name: string, ref: string) {
  return ref === name || ref === "refs/heads/" + name || ref === "origin/" + name ||
    ref === "refs/remotes/origin/" + name;
}

export function isCommitId(value: string | null | undefined): value is string {
  return !!value && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(value);
}

function hasEdits(tree: NonNullable<Status["workspace"]>["workingTree"]) {
  return tree.hasUncommittedChanges || tree.fileCount !== 0 ||
    (tree.state !== "clean" && tree.state !== "committed_unmerged");
}

export type WorktreeProof = {
  id: string;
  parentId: string;
  host: string;
  branch: string;
  head: string;
  target: string;
  base: string;
  retention: "held" | "in-use" | "may-retire";
};

// Separate worktrees are never candidates for bulk archive. A single review
// requires a fresh check and the owner's acknowledgement of local-only files.
// This plugin invokes only BB's normal thread archive, never environment cleanup.
export async function checkWorktree(
  sdk: Sdk, row: Child, id: string, parentId: string | null,
): Promise<{ proof: WorktreeProof } | { reason: string }> {
  if (row.environment?.id !== id || !row.environment.isWorktree || row.environment.providerId !== "git-worktree")
    return { reason: "Separate checkout · review in BB" };
  if (!parentId || parentId === id) return { reason: "No parent checkout to compare" };
  const [env, parent] = await Promise.all([
    sdk.environments.get({ environmentId: id }),
    sdk.environments.get({ environmentId: parentId }),
  ]);
  if (env.id !== id || env.projectId !== row.projectId || env.status !== "ready" || env.managed !== true ||
      env.environmentProviderId !== "git-worktree" || !env.isWorktree || !env.isGitRepo ||
      !env.branchName || env.branchName !== row.environment.branchName || env.additionalPaths.length > 0)
    return { reason: "Couldn’t verify the worktree" };
  const target = env.mergeBaseBranch || env.baseBranch || env.defaultBranch;
  if (!target || sameBranch(env.branchName, target)) return { reason: "No separate merge target" };
  if (parent.id !== parentId || parent.projectId !== row.projectId || !env.hostId ||
      parent.hostId !== env.hostId || !parent.isGitRepo || parent.status !== "ready" ||
      !parent.branchName || !sameBranch(parent.branchName, target))
    return { reason: "Can’t match the parent branch" };
  // Two rows suffice to prove another live user. Never name another chat.
  const others = await sdk.threads.list({ environmentId: id, limit: 2, archived: false, includeHidden: true });
  const inUse = others.some(t => t.id !== row.id && t.environmentId === id);
  const status = await sdk.plugins.callRpc({
    pluginId: "bb--git", method: "workspaceStatus",
    input: { environmentId: id, mergeBaseBranch: target }, outputSchema: gitStatus,
  });
  const w = status.workspace;
  if (status.outcome !== "available" || !w || w.checkout.branchName !== env.branchName ||
      !isCommitId(w.checkout.headSha) || !w.mergeBase || w.mergeBase.mergeBaseBranch !== target || !isCommitId(w.mergeBase.baseRef))
    return { reason: "Couldn’t verify the branch" };
  if (hasEdits(w.workingTree)) return { reason: "Uncommitted or untracked files" };
  const result = childCheckout(row, null, status);
  if (result?.tone !== "merged" || w.workingTree.state !== "clean")
    return { reason: result?.label === "Unmerged" ? "Unmerged changes" : "Merge unverified" };
  return { proof: { id, parentId, host: env.hostId, branch: env.branchName,
    head: w.checkout.headSha, target, base: w.mergeBase.baseRef,
    retention: env.heldBy ? "held" : inUse ? "in-use" : "may-retire" } };
}

export function sameProof(a?: WorktreeProof, b?: WorktreeProof) {
  if (!a || !b) return a === b;
  return a.id === b.id && a.parentId === b.parentId && a.host === b.host &&
    a.head === b.head && a.branch === b.branch &&
    a.target === b.target && a.base === b.base && a.retention === b.retention;
}
