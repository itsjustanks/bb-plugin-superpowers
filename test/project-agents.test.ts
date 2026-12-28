import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { expect, it, vi } from "vitest";
import { recentDelegations } from "../lib/project-agents";
import { agentsResult } from "../lib/project-info";

const threadId = "thr_sample";
const projectId = "proj_sample";
const delegation = (seq:number, overrides = {}) => ({
  id: "call-" + seq, sourceSeqStart: seq, sourceSeqEnd: seq, threadId,
  kind: "work", workKind: "delegation", background: false, backgroundScript: null,
  output: "Synthetic result", description: "Synthetic prompt", subagentType: "Synthetic role",
  toolArgs: { prompt: "Synthetic argument" }, status: "completed", childRows: null, ...overrides,
});

function fixture(response:unknown) {
  const timeline = vi.fn().mockResolvedValue(response);
  return { timeline, sdk: { threads: { timeline } } as unknown as BbPluginApi["sdk"] };
}

it("reads a single deferred page and projects only native delegation metadata", async () => {
  const nested = delegation(4,{ status: "interrupted" });
  const { timeline, sdk } = fixture({
    timelinePage: { olderCursor: null },
    rows: [
      delegation(1),
      { kind: "turn", threadId, children: [
        delegation(2,{ kind: "conversation", text: "Synthetic conversation" }),
        delegation(3,{ workKind: "tool", toolName: "Agent" }),
        delegation(5,{ background:true, backgroundScript:{status:"pending"}, childRows: [nested] }),
        delegation(6,{ status:"error", background:true }),
        delegation(7,{ threadId:"thr_different" }),
      ] },
      nested,
    ],
  });
  const { signal } = new AbortController();
  const result = await recentDelegations(sdk,projectId,threadId,signal);
  expect(timeline).toHaveBeenCalledExactlyOnceWith({
    threadId, signal, segmentLimit:6, includeNestedRows:true, deferContent:true,
  });
  expect(agentsResult.parse(result)).toEqual({
    projectId, threadId, truncated:false, agents:[
      { label:"Background agent launch", status:"error" },
      { label:"Background agent", status:"pending" },
      { label:"Provider agent", status:"interrupted" },
      { label:"Provider agent", status:"completed" },
    ],
  });
  expect(JSON.stringify(result)).not.toContain("Synthetic");
});

it("caps the summary and reports known older history", async () => {
  const { signal } = new AbortController();
  const capped = fixture({
    timelinePage:{ olderCursor:null },
    rows:Array.from({length:25}, (_,seq) => delegation(seq,{ status:seq ? "completed" : "error" })),
  });
  const page = await recentDelegations(capped.sdk,projectId,threadId,signal);
  expect(page.truncated).toBe(true);
  expect(page.agents).toHaveLength(24);
  expect(page.agents.every(row => row.status === "completed")).toBe(true);

  const older = fixture({ timelinePage:{ olderCursor:{ anchorId:"older", anchorSeq:2 } }, rows:[] });
  await expect(recentDelegations(older.sdk,projectId,threadId,signal))
    .resolves.toMatchObject({ agents:[], truncated:true });
  expect(older.timeline).toHaveBeenCalledTimes(1);
});

it("checks cancellation before reading and after the SDK resolves", async () => {
  const controller = new AbortController();
  const { timeline, sdk } = fixture(undefined);
  timeline.mockImplementationOnce(async () => {
    controller.abort();
    return { timelinePage:{ olderCursor:null }, rows:[delegation(1)] };
  });
  await expect(recentDelegations(sdk,projectId,threadId,controller.signal)).rejects.toHaveProperty("name","AbortError");
  await expect(recentDelegations(sdk,projectId,threadId,controller.signal)).rejects.toHaveProperty("name","AbortError");
  expect(timeline).toHaveBeenCalledTimes(1);
});
