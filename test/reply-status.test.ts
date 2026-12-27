import { describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { replyRpc, replyStatus } from "../lib/reply-status";
import { REPLY_BATCH, chatActivity, reasonFor, isDecision } from "../lib/chat-activity";
import { buildChats } from "../lib/model";
import { thread } from "./fixtures";

const base = { visibility:"visible", deletedAt:null, archivedAt:null, status:"idle", queuedWork:"none", latestAttentionAt:25 };
const records = [
  { ...base,id:"ready" }, { ...base,id:"child",lifecycleOwnerThreadId:"ready" },
  { ...base,id:"mutedByPlugin" },{ ...base,id:"pending" }, { ...base,id:"other" }, { ...base,id:"stale" },
  { ...base,id:"archived",archivedAt:10 }, { ...base,id:"hidden",visibility:"hidden" },
  { ...base,id:"running",status:"active" }, { ...base,id:"queued",queuedWork:"waiting" },
  { ...base,id:"asked",hasPendingInteraction:true }, { ...base,id:"unsolicited" },
];
const ids = records.slice(0,-1).map(row => row.id);
function fixture() {
  const callRpc = vi.fn(async ({input, outputSchema}) => {
    const id = input.threadId;
    return outputSchema.parse({threadId:id === "other" ? "someone" : id,
      status:id === "pending" ? "generating" : id === "mutedByPlugin" ? "dismissed" : "ready",
      suggestion:"Private draft", sourceKey:"sensitive", updatedAt:id === "stale" ? 20 : 30});
  });
  const list = vi.fn(async () => records);
  const sdk = {threads:{list}, plugins:{callRpc}} as unknown as BbPluginApi["sdk"];
  return { callRpc, list, sdk };
}

describe("Composer Predictions metadata only", () => {
  it("returns current matching IDs from get without prompting, reading messages or returning text", async () => {
    const { sdk, callRpc } = fixture();
    const result = await replyStatus(sdk, { ids });
    expect(result).toEqual({available:true,ready:["ready","child"],generating:["pending"]});
    expect(callRpc.mock.calls.map(([request]) => request.input.threadId)).toEqual(ids.slice(0,6));
    for (const [request] of callRpc.mock.calls)
      expect(request).toMatchObject({pluginId:"composer-predictions",method:"get"});
  });
  it("stops after one missing-plugin error and bounds lookups", async () => {
    const { sdk, callRpc } = fixture();
    callRpc.mockRejectedValueOnce(Error("Plugin unavailable"));
    expect(await replyStatus(sdk, { ids })).toEqual({available:false,ready:[],generating:[]});
    expect(callRpc).toHaveBeenCalledTimes(1);
    expect(replyRpc.reply_status.input.safeParse({ids:Array(REPLY_BATCH+1).fill("thread")}).success).toBe(false);
  });
});

describe("Needs you follow-ups", () => {
  it("ranks requests then failures, drafts and suggestions, once per chat", () => {
    const rows = [thread("idea",{indicator:"unread-success",isUnread:true}),
      thread("draft",{updatedAt:2}),thread("child",{updatedAt:1,parentThreadId:"idea",indicator:"draft"}),
      thread("error",{status:"error"}),thread("ask",{hasPendingInteraction:true}),
      thread("sent",{queuedWork:"waiting"}), thread("run",{status:"active"})];
    const signals = chatActivity(buildChats(rows,[]),new Set(),new Set(["draft","ask","error","sent","run"]),new Set(rows.map(t=>t.id)));
    expect(signals.needs.map(d=>[d.thread.id,d.reason])).toEqual([
      ["ask","reply"],["error","failed"],["draft","draft"],["child","draft"],["idea","suggestion"]]);
    expect(signals.activity.map(d=>d.thread.id)).toEqual(["run","sent"]);
    expect(signals.previews.size).toBe(0);
    expect(signals.followUps.size).toBe(3);
    expect(isDecision(reasonFor(rows[0]!))).toBe(false);
    expect(signals.needs.find(d=>d.thread.id==="child")?.parent?.id).toBe("idea");
  });
  it("leaves muted, hidden and archived conversations out, including a muted parent's children", () => {
    const rows = [thread("mute"),thread("child",{parentThreadId:"mute"}),
      thread("hide",{isHidden:true}),thread("archive",{isArchived:true})];
    const all = new Set(rows.map(t=>t.id));
    expect(chatActivity(buildChats(rows,[]),new Set(["mute"]),all,all).needs).toEqual([]);
  });
});
