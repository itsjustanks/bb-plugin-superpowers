import type { MouseEventHandler, ReactNode } from "react";
import { experimental_useRpcKeyedQuery, UrlLink, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { childCheckout, childEnvironment, gitContract, gitStatus, type CheckoutSummary } from "@/lib/child-checkout";
import { branchPullRequest, checkoutBranch, checkoutChanges, prContract } from "@/lib/child-pull-request";
import { Icon } from "./ui/icon";

type Props = {
  row: PluginSidebarThread;
  parentEnvironment: string | null;
  children: (badge: ReactNode) => ReactNode;
};

export function ChildCheckout({ row, parentEnvironment, children }: Props) {
  const id = childEnvironment(row);
  if (id && id !== parentEnvironment) {
    return <Comparison key={id} row={row} parentEnvironment={parentEnvironment} id={id}>{children}</Comparison>;
  }
  return children(<Badge summary={childCheckout(row, parentEnvironment)} />);
}

function Comparison({ row, parentEnvironment, id, children }: Props & { id: string }) {
  // The keyed API batches visible rows, shares each watch and drops it on collapse.
  const query = experimental_useRpcKeyedQuery({
    pluginId: "bb--git", method: "status", contract: gitContract, keys: [id],
  });
  const parsed = gitStatus.safeParse(query.data?.[id]);
  const status = query.error ? { outcome: "unavailable" }
    : parsed.success ? parsed.data : query.isLoading ? undefined : { outcome: "unavailable" };
  const branch = checkoutBranch(status, row.environment?.branchName);
  return <>
    {children(<Badge summary={childCheckout(row, parentEnvironment, status)} />)}
    {branch && <BranchDetails key={branch} branch={branch} id={id} changes={checkoutChanges(query.data?.[id])} />}
  </>;
}

// Keep the disclosure and link outside the host's navigation button.
function BranchDetails({ id, branch, changes }: {
  id: string; branch: string; changes: ReturnType<typeof checkoutChanges>;
}) {
  const query = experimental_useRpcKeyedQuery({
    pluginId: "bb--github-pr-status", method: "pullRequests", contract: prContract, keys: [id],
  });
  const value = query.error ? undefined : query.data?.[id];
  const pr = branchPullRequest(value, branch);
  if (!pr && !changes?.active) return null;
  const absent = !!value && typeof value === "object" && "outcome" in value && value.outcome === "absent";
  return <details className="sp-child-pr" key={pr?.number} data-attention={pr?.attention || undefined}
    onToggle={({ currentTarget: details }) => {
      // A short phone may have room for the summary alone above the fixed
      // footer. Only scroll the picker, keeping the summary in reach.
      const list = details.closest(".sp-child-links");
      if (!list || !details.open) return;
      const bounds = list.getBoundingClientRect();
      const row = details.getBoundingClientRect();
      const delta = Math.min(row.bottom - bounds.bottom, row.top - bounds.top);
      if (delta > 0) list.scrollTop += Math.ceil(delta);
    }}>
    <summary title={pr?.title ?? branch}>
      {pr ? <><span>#{pr.number} · {pr.state}</span> <span>{pr.summary}</span></> : <span>{changes?.summary}</span>}
    </summary>
    <div>
      {pr && (pr.href ? <UrlLink href={pr.href}>{pr.title || "View pull request"} ↗</UrlLink> : <span>{pr.title}</span>)}
      <bdi>{branch}{pr && " → " + pr.base}</bdi>
      {changes && <>
        {pr && <span>{changes.summary}</span>}
        {changes.ahead && <span>{changes.ahead}</span>}
        {!!changes.uncommitted && <span>{changes.uncommitted} uncommitted {changes.uncommitted === 1 ? "file" : "files"}</span>}
      </>}
      {pr ? <>
        <span>{pr.checks}</span>
        <span>{pr.review}{pr.merge && " · " + pr.merge}</span>
      </> : <span>{absent ? "No pull request" : query.isLoading ? "Checking GitHub…" : "PR status unavailable"}</span>}
      <span>Deployment unverified</span>
    </div>
  </details>;
}

function Badge({ summary }: { summary: CheckoutSummary | null }) {
  if (!summary) return null;
  const { detail, label, tone, branch } = summary;
  return <span className="sp-checkout" data-tone={tone} data-shared={label === "Shared" || undefined}
    title={detail} aria-label={detail}>
    <span className="sp-checkout-state">{(label.startsWith("Merged") || label.startsWith("Unmerged")) &&
      <span>Local · </span>}{label}</span>
    {branch && label !== "Shared" && <bdi>{branch}</bdi>}
  </span>;
}

export function ChildArchiveAction({ row, onClick }: {
  row: PluginSidebarThread;
  onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  return <button type="button" className="sp-child-archive-action" aria-haspopup="dialog"
    aria-label={"Review archive · " + row.displayTitle} title="Review for archive" onClick={onClick}>
    <Icon name="Archive" className="size-3.5" aria-hidden />
  </button>;
}
