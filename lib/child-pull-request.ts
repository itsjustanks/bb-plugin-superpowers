import { z } from "zod";
import { isCommitId, type gitStatus } from "./child-checkout";

// The keyed query shares BB's own cache. Keep other fields intact for the
// GitHub plugin, then validate just the selected branch's result locally.
export const prContract = {
  pullRequests: {
    input: z.object({ keys: z.array(z.string()) }),
    output: z.record(z.string(), z.unknown()),
  },
};

const count = z.number().int().nonnegative();
const diff = z.object({ fileCount: count, insertions: count, deletions: count, lineStatsComplete: z.boolean() });
// Optional display data stays out of the Git contract used to permit archives.
const changes = z.object({
  outcome: z.literal("available"),
  workspace: z.object({
    allChanges: diff,
    workingTree: z.object({ fileCount: count }),
    mergeBase: z.object({ aheadCount: count, mergeBaseBranch: z.string() }).nullable(),
  }),
});

export function checkoutChanges(value: unknown) {
  const parsed = changes.safeParse(value);
  if (!parsed.success) return;
  const { allChanges: files, workingTree, mergeBase } = parsed.data.workspace;
  const counts = files.fileCount + (files.fileCount === 1 ? " file" : " files");
  const lines = files.lineStatsComplete ? " · +" + files.insertions + " −" + files.deletions : "";
  const ahead = mergeBase ? mergeBase.aheadCount + (mergeBase.aheadCount === 1 ? " commit" : " commits") +
    " ahead of " + mergeBase.mergeBaseBranch : undefined;
  return {
    summary: counts + " changed" + lines, ahead, uncommitted: workingTree.fileCount,
    active: !!(files.fileCount || workingTree.fileCount || mergeBase?.aheadCount),
  };
}

const mergeLabels = {
  mergeable: "Mergeable", conflicts: "Conflicts", blocked: "Merge blocked", draft: "Draft", unknown: "Merge status unknown",
};
const result = z.object({
  outcome: z.literal("available"),
  pullRequest: z.object({
    number: count.positive(),
    title: z.string(),
    url: z.string(),
    headRefName: z.string().min(1),
    baseRefName: z.string().min(1),
    state: z.enum(["open", "draft", "merged", "closed"]),
    checks: z.object({
      state: z.enum(["passing", "pending", "failing", "no_checks", "unknown"]),
      passedCount: count, pendingCount: count, failedCount: count, totalCount: count,
    }),
    review: z.object({ state: z.enum(["approved", "changes_requested", "review_required", "review_requested", "none"]) }),
    mergeability: z.object({ state: z.enum(["mergeable", "conflicts", "blocked", "draft", "unknown"]) }),
    inMergeQueue: z.boolean().nullable(),
  }),
});

const reviewLabel = {
  approved: "Approved", changes_requested: "Changes requested", review_required: "Review required",
  review_requested: "Review requested", none: "No review reported",
};
const checkLabel = {
  passing: "CI passed", failing: "CI failed", pending: "CI running", no_checks: "No checks", unknown: "CI unknown",
};

// The PR belongs to an environment's current branch, not to a thread or
// necessarily the latest local commit. Never turn this into archive proof.
export function checkoutBranch(git: z.infer<typeof gitStatus> | undefined, expected?: string | null) {
  const ws = git?.outcome === "available" && git.workspace;
  if (!ws || ws.checkout.kind !== "branch") return;
  const branch = ws.checkout.branchName;
  if (branch && ws.branch.currentBranch === branch && (!expected || branch === expected) &&
      isCommitId(ws.checkout.headSha)) return branch;
}

export function branchPullRequest(value: unknown, branch: string) {
  const parsed = result.safeParse(value);
  if (!parsed.success) return;
  const pr = parsed.data.pullRequest;
  if (pr.headRefName !== branch) return;
  let href: string | undefined;
  try {
    const url = new URL(pr.url);
    if (url.protocol === "https:" && !url.username && !url.password &&
        /^\/[\w.-]+\/[\w.-]+\/pull\/\d+\/?$/.test(url.pathname) &&
        url.pathname.replace(/\/$/, "").endsWith("/" + pr.number)) href = url.origin + url.pathname;
  } catch { /* The status can still be read without an external link. */ }
  const checks = pr.checks;
  const ci = checks.failedCount ? "failing" : checks.pendingCount ? "pending" :
    checks.state === "passing" && (!checks.totalCount || checks.passedCount !== checks.totalCount)
      ? "unknown" : checks.state;
  const review = pr.review.state;
  const open = pr.state === "open" || pr.state === "draft";
  const conflicts = open && pr.mergeability.state === "conflicts";
  const state = pr.state === "open" && pr.inMergeQueue ? "Queued" :
    { draft: "Draft", open: "Open", merged: "Merged", closed: "Closed" }[pr.state];
  const summary = ci === "failing" ? checkLabel[ci] : conflicts ? "Conflicts" :
    open && review === "changes_requested" ? reviewLabel[review] : checkLabel[ci];
  return {
    number: pr.number, title: pr.title, base: pr.baseRefName, href, state, summary,
    attention: ci === "failing" || conflicts || (open && review === "changes_requested"),
    checks: checkLabel[ci] + (checks.totalCount ? " · " + checks.passedCount + "/" + checks.totalCount + " passed" : ""),
    review: reviewLabel[review], merge: open ? mergeLabels[pr.mergeability.state] : undefined,
  };
}
