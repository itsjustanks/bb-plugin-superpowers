import { describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { companionReads, companionRpc } from "../lib/companion-data";

const target = { threadId:"thr_bot", projectId:"proj_studio" };
const visible = { id:target.threadId, projectId:target.projectId, providerId:"codex",
  title:"Mail", status:"idle", visibility:"visible", archivedAt:null, deletedAt:null };
function mock(data:unknown) {
  const callRpc = vi.fn(async ({outputSchema}) => outputSchema.parse(data));
  const list = vi.fn(async () => [visible]);
  const reads = companionReads({threads:{list},plugins:{callRpc}} as unknown as BbPluginApi["sdk"]);
  return {callRpc,list,reads};
}
describe("Read-only companion projections", () => {
  it("returns only exact same-chat summaries for global and current project records", async () => {
    const first={sourceThreadId:target.threadId,scope:"global",projectId:null,name:"Global",
      details:"never output details",summary:"Use weekly totals",updatedAt:20};
    const data = { memories: [first, {...first,name:"Studio",projectId:target.projectId,scope:"project",updatedAt:24},
      {...first,name:"other",scope:"project",projectId:"elsewhere"},
      {...first,name:"other",sourceThreadId:"thr_other"}, {...first,name:"other",sourceThreadId:null}] };
    const {callRpc,reads} = mock(data);
    const result = companionRpc.bot_memories.output.parse(await reads.bot_memories(target));
    expect(result.rows.map(m=>m.name)).toEqual(["Studio","Global"]);
    expect(JSON.stringify(result)).not.toMatch(/details|sourceThreadId|elsewhere|thr_other/);
    expect(callRpc).toHaveBeenCalledWith(expect.objectContaining({pluginId:"memory",method:"listMemories",input:null}));
    expect(callRpc).toHaveBeenCalledOnce();
  });
  it("limits memory labels and returns a count for further records",async()=>{
    const {reads}=mock({memories:Array.from({length:22},(_,i)=>({sourceThreadId:target.threadId,
      scope:"project",projectId:target.projectId,name:String(i),summary:"x".repeat(2000),updatedAt:i}))});
    const value = await reads.bot_memories(target);
    expect(value.total).toBe(22);
    expect(value.rows).toHaveLength(12);
    expect(value.rows[0]!.name).toBe("21");
    expect(value.rows[0]!.summary).toHaveLength(320);
  });
  it("verifies the execution target and projects schedule state without prompts or last errors",async()=>{
    const row = {projectId:target.projectId, name:"Brief", enabled:true,
      execution:{mode:"agent", targetThreadId:target.threadId, prompt:"private prompt"},
      lastRunStatus:"failed", nextRunAt:123, lastError:"private error"};
    const {callRpc,reads}=mock([row, {...row,projectId:"another"}, {...row,execution:{mode:"script"}},
      {...row,execution:{mode:"agent",targetThreadId:"another"}}]);
    expect(await reads.bot_schedules(target)).toEqual({...target,total:1,rows:[
      {name:"Brief",enabled:true,lastRunStatus:"failed",nextRunAt:123}]});
    expect(callRpc).toHaveBeenCalledWith(expect.objectContaining({
      pluginId:"automations",method:"automations_list",input:{targetThreadId:target.threadId}}));
    expect(callRpc).toHaveBeenCalledOnce();
  });
  it.each(["bot_schedules","bot_memories","visit_recap"] as const)("rejects a foreign project before reading %s", async method => {
    const {callRpc,reads}=mock(null);
    await expect(reads[method]({...target,projectId:"other"})).rejects.toThrow();
    expect(callRpc).not.toHaveBeenCalled();
  });
  it("refuses results after archival",async()=>{
    const {list,reads}=mock({memories:[]});
    list.mockResolvedValueOnce([visible]).mockResolvedValueOnce([]);
    await expect(reads.bot_memories(target)).rejects.toThrow();
  });
  it.each(["bot_schedules","bot_memories"] as const)("treats malformed or missing %s responses as unavailable", async method=>{
    const {reads}=mock({private:"bad"});
    await expect(reads[method](target)).rejects.toThrow(/unavailable/);
  });
  it("only uses an existing, unsuppressed same-chat recap",async()=>{
    const recap={threadId:target.threadId,summary:"Tests passed.",suppressed:false,generatedAt:17};
    const {callRpc,reads}=mock({recap});
    expect(await reads.visit_recap(target)).toEqual({...target,summary:"Tests passed.",generatedAt:17});
    expect(callRpc).toHaveBeenCalledWith(expect.objectContaining({
      pluginId:"bb-recap",method:"recap_get",input:{threadId:target.threadId}}));
    for (const r of [{...recap,suppressed:true},{...recap,threadId:"thr_other"},null]) {
      expect(await mock({recap:r}).reads.visit_recap(target)).toMatchObject({summary:null,generatedAt:null});
    }
  });
});

describe("In-chat MCP inventory", () => {
  it("accepts a visible direct child, returns Gateway labels only, and checks the project twice",async()=>{
    const {reads,list,callRpc}=mock({...target,connections:[{connection:"Sales",on:true,token:"private"}]});
    list.mockResolvedValue([{...visible,...{parentThreadId:"main",lifecycleOwnerThreadId:"main"}}]);
    const data=companionRpc.thread_apps.output.parse(await reads.thread_apps(target));
    expect(data).toMatchObject({...target,gateway:true,apps:[{source:"gateway",name:"Sales",on:true}]});
    expect(JSON.stringify(data)).not.toContain("private");
    expect(list).toHaveBeenCalledTimes(2);
    expect(callRpc).toHaveBeenCalledWith(expect.objectContaining({method:"access.thread",input:{threadId:target.threadId}}));
  });
  it("accepts a visible owned child for read-only recaps, never for bot-only reads",async()=>{
    const {reads,list,callRpc}=mock({recap:{threadId:target.threadId,summary:"Child summary",generatedAt:6,suppressed:false}});
    list.mockResolvedValue([{...visible,...{parentThreadId:"main",lifecycleOwnerThreadId:"main"}}]);
    expect((await reads.visit_recap(target)).summary).toBe("Child summary");
    await expect(reads.bot_memories(target)).rejects.toThrow();
    await expect(reads.bot_schedules(target)).rejects.toThrow();
    list.mockResolvedValue([{...visible,visibility:"hidden"}]);
    await expect(reads.visit_recap(target)).rejects.toThrow();
    await expect(reads.thread_apps(target)).rejects.toThrow();
    expect(callRpc).toHaveBeenCalledOnce();
  });
  it("refuses results after the chat changes provider",async()=>{
    const {reads,list}=mock({...target,connections:[]});
    list.mockResolvedValueOnce([visible]).mockResolvedValueOnce([{...visible,providerId:"claude-code"}]);
    await expect(reads.thread_apps(target)).rejects.toThrow(/chat moved/);
  });
});
