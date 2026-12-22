import type { useSdk } from "@get-bb/plugin-sdk/app";

type Plugins = ReturnType<typeof useSdk>["plugins"];
const listing = { marketplace: "bb-community", entryId: "genui" } as const;
export const genUiRepo = "https://github.com/ComicBit/bb-plugin-genui";

// Only a trusted click in settings starts the lookup. Never take an install
// target from a reply, a user shortcut or a marketplace search result.
export async function reviewGenUi(plugins: Plugins, signal: AbortSignal) {
  const plan = await plugins.catalog.installPlan({ ...listing, signal });
  if (plan.kind !== "marketplace" || !plan.official || plan.marketplace !== listing.marketplace ||
      plan.entryId !== listing.entryId || plan.pluginId !== listing.entryId ||
      plan.author.github !== "ComicBit" || !plan.compatible || plan.incompatibleReason) return null;
  const source = plan.resolvedSource;
  if (source.kind !== "git" || (source.url !== genUiRepo && source.url !== genUiRepo + ".git") ||
      source.subdir !== undefined || source.ref !== undefined || source.tagPrefix !== undefined ||
      source.unresolvedReason !== undefined || !source.resolvedCommit || !source.resolvedTag ||
      !/^[0-9a-f]{40}$/.test(source.resolvedCommit) || !/^v\d+\.\d+\.\d+$/.test(source.resolvedTag)) return null;
  return { source: { ...source }, commit: source.resolvedCommit, tag: source.resolvedTag };
}
export type GenUiReview = NonNullable<Awaited<ReturnType<typeof reviewGenUi>>>;

export async function installGenUi(plugins: Plugins, review: GenUiReview, signal: AbortSignal) {
  // A second tab may have installed or disabled it while the review was open.
  const jobs = await plugins.installJobs.list({ signal });
  if (signal.aborted) return;
  if (jobs.some(job => job.target.kind === "catalog" && job.target.entryId === listing.entryId &&
      (job.state === "queued" || job.state === "running" || job.state === "cancelling"))) {
    throw new Error("Check the existing GenUI installation in Plugins.");
  }
  const current = await plugins.list({ signal });
  if (signal.aborted || current.plugins.some(p => p.id === listing.entryId)) return;
  // BB compares the full source again and pins the reviewed commit at install.
  await plugins.catalog.install({ ...listing, confirmedSource: review.source });
}
