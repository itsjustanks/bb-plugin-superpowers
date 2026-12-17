import type { MouseEventHandler } from "react";
import { experimental_useRpcKeyedQuery, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { childCheckout, childEnvironment, gitContract, gitStatus, type CheckoutSummary } from "@/lib/child-checkout";
import { Icon } from "./ui/icon";

type Props = { row: PluginSidebarThread; parentEnvironment: string | null };

export function ChildCheckout({ row, parentEnvironment }: Props) {
  const id = childEnvironment(row);
  if (id && id !== parentEnvironment) {
    return <Comparison key={id} row={row} parentEnvironment={parentEnvironment} id={id} />;
  }
  return <Badge summary={childCheckout(row, parentEnvironment)} />;
}

function Comparison({ row, parentEnvironment, id }: Props & { id: string }) {
  // The keyed API batches visible rows, shares each watch and drops it on collapse.
  const query = experimental_useRpcKeyedQuery({
    pluginId: "bb--git", method: "status", contract: gitContract, keys: [id],
  });
  const parsed = gitStatus.safeParse(query.data?.[id]);
  const status = query.error ? { outcome: "unavailable" }
    : parsed.success ? parsed.data : query.isLoading ? undefined : { outcome: "unavailable" };
  return <Badge summary={childCheckout(row, parentEnvironment, status)} />;
}

function Badge({ summary }: { summary: CheckoutSummary | null }) {
  if (!summary) return null;
  const { detail, label, tone, branch } = summary;
  return <span className="sp-checkout" data-tone={tone} data-shared={label === "Shared" || undefined}
    title={detail} aria-label={detail}>
    <span className="sp-checkout-state">{label}</span>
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
