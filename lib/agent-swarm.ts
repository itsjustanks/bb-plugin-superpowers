// Keep the brief in the requested draft only. The host owns model routing,
// permissions and costs. There are no plugin background runs or stored goals.
export type SwarmLimit = 2 | 3 | 4;
export const planHeading = "Agent swarm · Plan only";
export const delegateHeading = "Agent swarm · Plan and delegate";

export function hasSwarmBrief(text: string) {
  return text.split("\n").some(line => [planHeading, delegateHeading].includes(line.trim()));
}

export function swarmRequest(goal: string, limit: SwarmLimit | null) {
  const plan = "Keep this chat as orchestrator. Break the goal into independent tracks with owners, " +
    "inputs, files, acceptance checks and an integration order. Keep small or coupled work here.";
  const request = limit === null
    ? "Plan only. Do not start workers, change files or execute the plan. " + plan +
      " Suggest lower-cost specialists and an independent reviewer. Wait for my decision."
    : "I authorize up to " + limit + " BB child threads total for this goal, including review. " +
      "Use the swarm skill if available. " + plan + "\n" +
      "Read bb guide threads. Reuse appropriate workers. Verify models on this host. " +
      "Follow explicit choices and host rules. Prefer lower-cost specialists for routine execution and " +
      "standard service. Specify the parent, project, environment, provider, model, effort and automatic parent notifications. " +
      "Give concurrent writers separate BB-managed worktrees with short briefs. No further delegation or permission changes.\n" +
      "Reserve one slot for independent review, preferably with a different provider. " +
      "Run bounded agent loops. Check each result against its acceptance criteria. Route concrete gaps back to the same worker, then recheck. Stop on success, no progress, a blocker or the agreed budget. " +
      "Integrate and verify the combined result here. Report actual models, evidence and gaps. " +
      "Preserve pending and unmerged work. This request grants no release or deployment permission.";
  return [goal.trim(), limit === null ? planHeading : delegateHeading, request].filter(Boolean).join("\n\n");
}
