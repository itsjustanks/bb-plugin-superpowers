// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { archiveNotice, archiveReviewed, reviewChild } from "../lib/child-archive";
import { childCheckout, gitContract, gitStatus } from "../lib/child-checkout";
import { branchPullRequest, checkoutBranch, checkoutChanges } from "../lib/child-pull-request";
import { thread, project } from "./fixtures";
import type { ExperimentalThreadContextCardProps } from "@get-bb/plugin-sdk/app";

afterEach(cleanup);
const parent = thread("root");
const branch = "work/editor";
const env = { id: "editor", name: "Editor", providerId: "git-worktree", branchName: branch,
  path: null, isWorktree: true, workspaceDisplayKind: null };
const row = thread("first", { environment: env, title: "Toolbar", parentThreadId: parent.id });
const sibling = thread("second", { environment: { ...env, id: "base" }, title: "Toolbar", parentThreadId: parent.id });
const head = "a".repeat(40);
function pull() {
  return { outcome: "available", pullRequest: {
    number: 17, state: "open", headRefName: branch, baseRefName: "main",
    title: "Compact toolbar", url: "https://github.com/example/example/pull/17",
    checks: { state: "passing", totalCount: 2, passedCount: 2, pendingCount: 0, failedCount: 0 },
    review: { state: "review_required", reviewRequestCount: 1 },
    mergeability: { state: "blocked" }, inMergeQueue: false,
  } };
}

describe("Pull request evidence", () => {
  it("reports BB’s combined file count and omits incomplete line totals", () => {
    const allChanges = { fileCount: 3, insertions: 6, deletions: 2, lineStatsComplete: true };
    const git = { outcome: "available", workspace: { ...comparison().workspace, allChanges } };
    expect(checkoutChanges(git)).toMatchObject({ summary: "3 files changed · +6 −2", active: true });
    allChanges.lineStatsComplete = false;
    allChanges.fileCount = 1;
    expect(checkoutChanges(git)?.summary).toBe("1 file changed");
    expect(checkoutChanges({ ...git, outcome: "unavailable" })).toBeUndefined();
    git.workspace.checkout.headSha = "";
    expect(checkoutBranch(git)).toBeUndefined();
  });
  it("ignores stale or missing GitHub data and checkout mismatches", () => {
    const git = comparison();
    expect(checkoutBranch(git, branch)).toBe(branch);
    expect(checkoutBranch(git, "different")).toBeUndefined();
    git.workspace.checkout.kind = "detached";
    expect(checkoutBranch(git, branch)).toBeUndefined();
    expect(branchPullRequest(pull(), "different")).toBeUndefined();
    for (const bad of [undefined, {}, { outcome: "absent" }, { outcome: "unavailable" }])
      expect(branchPullRequest(bad, branch)).toBeUndefined();
  });

  it("keeps CI, review and merge states distinct and rejects suspicious links", () => {
    const data = pull(), pr = data.pullRequest;
    const current = () => branchPullRequest(data, branch)!;
    expect(current()).toMatchObject({ summary: "CI passed", review: "Review required", state: "Open" });
    pr.review.state = "changes_requested";
    expect(current().summary).toBe("Changes requested");
    pr.checks.failedCount++;
    expect(current().summary).toBe("CI failed");
    pr.state = "merged";
    expect(current().state).toBe("Merged");
    expect(current().attention).toBe(true);
    pr.checks.failedCount = 0;
    pr.checks.pendingCount++;
    expect(current().summary).toBe("CI running");
    pr.checks.pendingCount = 0;
    pr.checks.passedCount = 0;
    expect(current().summary).toBe("CI unknown");
    for (const url of ["javascript:test", "https://user@github.com/org/project/pull/17",
      "https://github.com/org/project/pull/18", "https://github.com/org/project/issues/17"]) {
      pr.url = url;
      expect(current().href).toBeUndefined();
    }
  });
});
function comparison() {
  return {
    outcome: "available",
    workspace: {
      checkout: { kind: "branch", branchName: branch, headSha: head },
      branch: { currentBranch: branch, defaultBranch: "main" },
      workingTree: { state: "clean", fileCount: 0, hasUncommittedChanges: false },
      mergeBase: { mergeBaseBranch: "origin/main", baseRef: head as string | null,
        aheadCount: 0, hasCommittedUnmergedChanges: false, squashMergeCheckComplete: true },
    },
  };
}

function setup() {
  const child = { ...row, visibility: "visible", deletedAt: null, pinnedAt: null, failedTurn: null,
    queuedMessageCount: 0, environmentId: env.id, workEnvironmentIds: [] as string[],
    runtime: { displayStatus: "idle", failure: null }, activity: { activeWorkflowCount: 0,
      activeBackgroundAgentCount: 0, activeBackgroundCommandCount: 0, activePlanModeCount: 0 } };
  const environment = { ...env, projectId: row.projectId, managed: true, hostId: "host", heldBy: null as string | null,
    environmentProviderId: "git-worktree", isGitRepo: true, status: "ready", additionalPaths: [] as string[],
    mergeBaseBranch: "origin/main" };
  const root = { ...environment, id: "base", branchName: "main" };
  const users = [child];
  const git = comparison();
  const archive = vi.fn(async ({threadId}: { threadId: string }) => ({ ok: true, archivedThreadIds: [threadId] }));
  const read = vi.fn(async ({ threadId }: { threadId: string }) => threadId === parent.id
    ? { ...parent, visibility: "visible", deletedAt: null, environmentId: root.id } : child);
  const cascade = vi.fn(async () => ({ threads: [{ threadId: row.id, cascadeThreadIds: [] }] }));
  const callRpc = vi.fn(async ({ method }: { method: string }) => {
    if (method === "state") return { policy: { deleteAfterDays: 7, deleteStorageOnArchive: true } };
    if (method === "automations_list") return [];
    if (method === "switch_protected") return false;
    if (method === "workspaceStatus") return git;
    throw Error("Unexpected method " + method);
  });
  const sdk = {
    environments: { get: async ({ environmentId }: {environmentId: string}) =>
      environmentId === root.id ? root : environment },
    plugins: { callRpc }, terminals: { list: async () => ({ sessions: [] }) },
    threads: { get: read, getPluginMetadata: async () => ({}),
      list: async ({ environmentId }: { environmentId?: string }) => environmentId ? users : [child], archive,
      experimental_listCascade: cascade, experimental_backgroundTasks: { list: async () => ({ backgroundTasks: [] }) },
      experimental_headState: async () => ({}) },
  } as never;
  return { sdk, read, archive, child, users, environment, root, git, callRpc, cascade };
}

describe("Checkout evidence", () => {
  it("differentiates a shared checkout, no workspace and multiple checkouts", () => {
    expect(childCheckout(sibling, "base")?.label).toBe("Shared");
    expect(childCheckout(parent, null)).toBeNull();
    expect(childCheckout({ ...row, experimental_workEnvironmentIds: ["other"] }, "base")?.label).toBe("Multiple");
    expect(childCheckout(row, "base", { outcome: "not_applicable" })?.label).toBe("No Git");
    expect(childCheckout(row, "base", { outcome: "error" })?.tone).toBe("unknown");
  });

  it("compares the branch to its actual local target, including BB squash detection", () => {
    const git = comparison();
    const summary = () => childCheckout(row, "base", git);
    expect(summary()).toMatchObject({ label: "Merged", tone: "merged", detail: expect.stringContaining("origin/main") });
    git.workspace.mergeBase.baseRef = "b".repeat(40);
    expect(summary()?.detail).toContain("equivalent");
    git.workspace.mergeBase.hasCommittedUnmergedChanges = true;
    expect(summary()?.tone).toBe("unknown");
    git.workspace.mergeBase.aheadCount = 1;
    git.workspace.workingTree.state = "committed_unmerged";
    expect(summary()).toMatchObject({ label: "Unmerged", detail: expect.stringContaining("1 commit") });
    git.workspace.workingTree.state = "untracked";
    expect(summary()).toMatchObject({ label: "Unmerged · edits", tone: "changes" });
  });

  it("projects only the inputs needed to review a checkout", () => {
    const git = comparison();
    Object.assign(git.workspace.workingTree, { files: ["private file"] });
    Object.assign(git.workspace.mergeBase, { commits: ["private subject"] });
    expect(JSON.stringify(gitStatus.parse(git))).not.toContain("private");
    expect(gitContract.status.output.parse({ editor: git })).toEqual({ editor: git });
  });

  it.each(["unresolved", "squash pending", "detached", "base", "dirty", "untracked", "bad sha", "missing head"])(
    "doesn’t give a green badge when %s", mode => {
      const git = comparison();
      const { checkout, workingTree, mergeBase } = git.workspace;
      if (mode === "unresolved") mergeBase.baseRef = null;
      if (mode === "squash pending") mergeBase.squashMergeCheckComplete = false;
      if (mode === "detached") checkout.kind = "detached";
      if (mode === "base") mergeBase.mergeBaseBranch = checkout.branchName;
      if (mode === "dirty") workingTree.hasUncommittedChanges = true;
      if (mode === "untracked") workingTree.fileCount = 1;
      if (mode === "bad sha") mergeBase.baseRef = "unknown";
      if (mode === "missing head") checkout.headSha = "";
      expect(childCheckout(row, "base", git)?.tone).not.toBe("merged");
    });
});

describe("Individual worktree review", () => {
  it("reports a hold and other live users, and requires a new review when those protections go away", async () => {
    const h = setup();
    h.environment.heldBy = "user";
    const held = await reviewChild(h.sdk, parent, row, true);
    expect(held.worktree?.retention).toBe("held");
    h.environment.heldBy = null;
    h.users.push({ ...h.child, id: "other" });
    const used = await reviewChild(h.sdk, parent, row, true);
    expect(used.worktree?.retention).toBe("in-use");
    h.users.pop();
    for (const review of [held, used]) {
      const result = await archiveReviewed(h.sdk, parent, [review], () => [row]);
      expect(result.kept.get(row.id)).toBe("Changed since review");
    }
    expect(h.archive).not.toHaveBeenCalled();
  });
  it("takes the warning from BB retention settings, with a safe fallback", async () => {
    const h = setup();
    expect(await archiveNotice(h.sdk)).toMatch(/stored thread files.*7 archived days/);
    h.callRpc.mockRejectedValueOnce(Error("offline"));
    expect(await archiveNotice(h.sdk)).toMatch(/may be deleted/);
  });
  it("never offers a worktree via bulk review and runs a fresh Git check last on single archive", async () => {
    const h = setup();
    expect((await reviewChild(h.sdk, parent, row)).reason).toMatch(/individually/);
    const review = await reviewChild(h.sdk, parent, row, true);
    expect(review.worktree).toMatchObject({ target: "origin/main", head, branch });
    expect(h.archive).not.toHaveBeenCalled();
    expect((await archiveReviewed(h.sdk, parent, [review, review], () => [row])).done).toEqual([]);
    expect((await archiveReviewed(h.sdk, parent, [review], () => [row])).done).toEqual([row.id]);
    expect(h.callRpc.mock.calls.filter(([p]) => p.method === "workspaceStatus")).toHaveLength(2);
    expect(h.callRpc).toHaveBeenLastCalledWith(expect.objectContaining({ pluginId: "bb--git",
      method: "workspaceStatus", input: { environmentId: env.id, mergeBaseBranch: "origin/main" } }));
    expect(h.cascade.mock.invocationCallOrder.at(-1)!).toBeLessThan(h.callRpc.mock.invocationCallOrder.at(-1)!);
    expect(h.archive.mock.calls).toEqual([[{ threadId: row.id }]]);
  });
  it.each(["ahead", "new head", "edits", "changed base", "wrong target", "missing ref", "extra checkout",
    "switched", "unmanaged", "different host", "parent changed", "moved", "pending", "unverified"])(
    "keeps the thread open after %s", async mode => {
      const h = setup();
      const item = await reviewChild(h.sdk, parent, row, true);
      expect(item.worktree).toBeTruthy();
      const { checkout, mergeBase, workingTree } = h.git.workspace;
      if (mode === "ahead") Object.assign(mergeBase, { aheadCount: 1, hasCommittedUnmergedChanges: true });
      if (mode === "new head") checkout.headSha = "c".repeat(40);
      if (mode === "edits") workingTree.fileCount++;
      if (mode === "changed base") mergeBase.baseRef = "c".repeat(40);
      if (mode === "wrong target") mergeBase.mergeBaseBranch = "release";
      if (mode === "missing ref") mergeBase.baseRef = null;
      if (mode === "extra checkout") h.child.workEnvironmentIds.push("another");
      if (mode === "switched") h.environment.branchName = "other";
      if (mode === "unmanaged") h.environment.managed = false;
      if (mode === "different host") h.environment.hostId = "another";
      if (mode === "parent changed") h.root.branchName = "release";
      if (mode === "moved") h.child.environmentId = "base";
      if (mode === "pending") mergeBase.squashMergeCheckComplete = false;
      if (mode === "unverified") h.git.outcome = "error";
      expect((await archiveReviewed(h.sdk, parent, [item], () => [row])).kept.has(row.id)).toBe(true);
      expect(h.archive).not.toHaveBeenCalled();
    });
});

function Native({ second = false }: { second?: boolean }) {
  return <section data-thread-context-card-section="">
    <div data-thread-context-card-body=""><div data-bb-plugin-root="" data-bb-plugin="bb--core">
      <section aria-label="Child threads"><button>Child threads</button><div id={second ? "secondary" : "primary"}>
        <ul data-testid="stock"><li><div data-thread-context-card-row-frame="">
          <button data-thread-context-card-row="">Native</button>
        </div></li></ul>
      </div></section>
    </div></div>
  </section>;
}

async function card({ duplicate = false, enabled = true, draft = false, pr = "available", files = 0 } = {}) {
  const loaded = await loadPluginApp(app);
  const slot = loaded.threadContextItems.find(item => item.id === "child-work");
  if (slot?.card?.kind !== "section") throw Error("Missing section");
  const Section = slot.card.component;
  const h = setup();
  const allChanges = { fileCount: files, insertions: 5, deletions: 1, lineStatsComplete: true };
  const status = vi.fn(() => ({ [env.id]: { ...h.git, workspace: { ...h.git.workspace, allChanges } } }));
  const pullRequests = vi.fn(() => ({ [env.id]: pr === "available" ? pull() : { outcome: pr } }));
  function Pane(props: ExperimentalThreadContextCardProps) {
    return <>
      <div data-testid="other-pane"><Native second /></div>
      <div data-testid="pane">
        <Native />{duplicate && <Native second />}
        <section data-thread-context-card-section="">
          <div data-thread-context-card-body=""><div data-bb-plugin="superpowers">
            <Section {...props} />
          </div></div>
        </section>
      </div>
    </>;
  }
  const view = renderSlot({ component: Pane }, {
    threadId: parent.id, projectId: parent.projectId, environment: { id: "base" },
  }, {
    settings: { childArchiveBar: enabled },
    sidebarThreads: { status: "ready", threads: [parent, row, sibling,
      thread("hidden", { parentThreadId: parent.id, isHidden: true }),
      thread("fork", { parentThreadId: parent.id, originKind: "fork" }),
      thread("other", { parentThreadId: "another" })],
      projects: [project(parent.projectId, "Example")], sections: [] },
    sidebarDraftThreadIds: draft ? [row.id] : [],
    rpc: { status, pullRequests }, sdk: h.sdk,
  });
  return { ...h, view, status, pullRequests, pane: within(screen.getByTestId("pane")) };
}

describe("BB child context list", () => {
  it.each([["absent", "No pull request"], ["unavailable", "PR status unavailable"]])(
    "retains local changes without claiming GitHub evidence for %s", async (pr, label) => {
      const h = await card({ pr, files: 2 });
      const summary = await h.pane.findByText("2 files changed · +5 −1");
      fireEvent.click(summary);
      expect(h.pane.getByText(label)).toBeTruthy();
      expect(h.pane.queryByText(/CI passed|Live|Approved/)).toBeNull();
      expect(h.view.inspection.navigateCalls).toHaveLength(0);
      expect(h.archive).not.toHaveBeenCalled();
    });
  it("keeps the extra disclosure off a clean checkout without a pull request", async () => {
    const h = await card({ pr: "absent" });
    await waitFor(() => expect(h.pullRequests).toHaveBeenCalled());
    expect(h.view.container.querySelector(".sp-child-pr")).toBeNull();
  });

  it("opens separate PR evidence without navigating, archiving or treating a merge as a deployment", async () => {
    const h = await card();
    const summary = await h.pane.findByText("#17 · Open");
    expect(h.pullRequests).toHaveBeenCalledWith({ keys: ["editor"] });
    expect(summary.closest("button,a")).toBeNull();
    fireEvent.click(summary);
    expect(h.pane.getByText("Review required · Merge blocked")).toBeTruthy();
    expect(h.pane.getByText("Deployment unverified")).toBeTruthy();
    expect(h.pane.getByText(/Compact toolbar/).closest("a")?.getAttribute("href")).toBe(pull().pullRequest.url);
    expect(h.view.inspection.navigateCalls).toHaveLength(0);
    expect(h.archive).not.toHaveBeenCalled();
  });
  it("retains one native heading and four-row limit, resolves only separate checkouts and navigates by ID", async () => {
    const h = await card();
    await h.pane.findByText("Merged");
    expect(h.pane.getByText("Child threads")).toBeTruthy();
    expect(h.pane.getByText("Shared")).toBeTruthy();
    expect(h.pane.getByTestId("stock").hidden).toBe(true);
    expect(within(screen.getByTestId("other-pane")).getByTestId("stock").hidden).toBe(false);
    expect(h.pane.getAllByTestId("bb-thread-context-card-row")).toHaveLength(2);
    expect(h.pane.getByText("Shared").closest("ul")?.dataset.limit).toBe("4");
    expect(h.status).toHaveBeenCalledWith({ keys: ["editor"] });
    expect(h.read).not.toHaveBeenCalled();
    fireEvent.click(h.pane.getByText("Shared"));
    expect(h.view.inspection.navigateCalls).toMatchObject([{ method: "toThread", threadId: sibling.id }]);
    expect(h.archive).not.toHaveBeenCalled();
  });

  it("never archives on hover or click, and only submits the reviewed child with an explicit local-files check", async () => {
    const h = await card();
    const item = (await h.pane.findByText("Merged")).closest("li")!;
    const button = within(item).getByRole("button", { name: "Review archive · Toolbar" });
    fireEvent.mouseOver(button);
    expect(h.read).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByText(/Merged \(local\)/);
    expect(screen.getByText(/7 archived days/)).toBeTruthy();
    expect(screen.getByText(/last open chat/)).toBeTruthy();
    expect(h.view.inspection.navigateCalls).toHaveLength(0);
    fireEvent.click(screen.getByRole("checkbox", { name: /Toolbar/ }));
    const submit = screen.getByRole("button", { name: "Archive 1" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /ignored files/ }));
    expect(h.archive).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(h.archive.mock.calls).toEqual([[{ threadId: row.id }]]));
  });

  it("blocks an unconfirmed archive for the rest of this dialog", async () => {
    const h = await card();
    h.archive.mockRejectedValueOnce(Error("Disconnected"));
    const item = (await h.pane.findByText("Merged")).closest("li")!;
    fireEvent.click(within(item).getByRole("button", { name: /Review archive/ }));
    await screen.findByText(/Merged \(local\)/);
    fireEvent.click(screen.getByRole("checkbox", { name: /Toolbar/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /ignored files/ }));
    fireEvent.click(screen.getByRole("button", { name: "Archive 1" }));
    await screen.findByText("Verify in BB before retrying");
    expect((screen.getByRole("checkbox", { name: /Toolbar/ }) as HTMLInputElement).disabled).toBe(true);
    expect(h.archive).toHaveBeenCalledOnce();
  });

  it("keeps local drafts open even if the status glyph is idle", async () => {
    const h = await card({ draft: true });
    fireEvent.click(h.pane.getAllByRole("button", { name: /Review archive/ })[0]!);
    expect((await screen.findByRole("checkbox", { name: /Unsent draft/ }) as HTMLInputElement).disabled).toBe(true);
    expect(h.archive).not.toHaveBeenCalled();
  });

  it.each([{ duplicate: true }, { enabled: false }])("keeps stock lists on ambiguity or opt-out %j", async options => {
    const h = await card(options);
    expect(h.pane.getAllByTestId("stock").every(list => !list.hidden)).toBe(true);
    expect(h.status).not.toHaveBeenCalled();
    expect(h.pane.queryByText("Shared")).toBeNull();
  });
});
