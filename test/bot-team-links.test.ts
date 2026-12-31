import {afterEach, expect, it, vi} from "vitest";
import {createFakePluginHost, makeThreadResponse} from "@get-bb/plugin-sdk/testing";
import {TEAM_LINKS} from "../lib/assistant-contract";
import {initialRules} from "../lib/assistant-rules";
import {registerTeamLinks} from "../lib/bot-team-links";

const dispose: Array<()=>Promise<unknown>>=[];
afterEach(async()=>{for (const f of dispose.splice(0)) await f();});

function setup(){
  const make=(id:string)=>({threadId:id,revision:1,rules:{...initialRules(),enabled:true,
    notes:"private note",purpose:"private purpose",links:["lead","secret","retired","worker"]}});
  const value=make("ops");
  const active=new Map([["ops",value],["unpinned",make("unpinned")]]);
  const pins=vi.fn(async()=>["ops"]);
  const row=(id:string)=>makeThreadResponse({id,projectId:"proj_team",visibility:"visible",
    title:"private title",parentThreadId:null,sourceThreadId:null,originKind:null,lifecycleOwnerThreadId:null});
  const ops=row("ops");
  const list=vi.fn(async()=>[ops,row("lead"),{...row("secret"),visibility:"hidden"},
    {...row("retired"),archivedAt:11},{...row("worker"),lifecycleOwnerThreadId:"lead"}]);
  const {bb,harness}=createFakePluginHost({pluginId:"superpowers",sdk:{threads:{list}} as never});
  dispose.push(harness.lifecycle.dispose);
  registerTeamLinks(bb,pins,active);
  const get=(owner=true)=>harness.behavior.fetchHttp("GET",TEAM_LINKS,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"other"},
  });
  return {get,pins,list,value,active,ops};
}

it("limits the chart to visible linked IDs and never reads settings for a non-owner",async()=>{
  const h=setup();
  expect((await h.get(false)).status).toBe(403);
  expect(h.pins).not.toHaveBeenCalled();
  const response=await h.get();
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual([{threadId:"ops",links:["lead"]}]);
  expect(h.list).toHaveBeenCalledOnce();
});

it("skips disabled chat checks and rejects an invisible, forked or child bot",async()=>{
  const h=setup();
  h.value.rules.checkThreads=false;
  expect(await (await h.get()).json()).toEqual([]);
  expect(h.list).not.toHaveBeenCalled();
  h.value.rules.checkThreads=true;
  h.ops.parentThreadId="parent";
  expect(await (await h.get()).json()).toEqual([]);
  h.ops.parentThreadId=null;
  h.ops.sourceThreadId="previous";
  expect(await (await h.get()).json()).toEqual([]);
  h.ops.sourceThreadId=null;
  h.ops.visibility="hidden";
  expect(await (await h.get()).json()).toEqual([]);
});

it("drops results on concurrent unpin or rule changes and handles failed visibility checks",async()=>{
  const h=setup();
  h.pins.mockResolvedValueOnce(["ops"]).mockResolvedValueOnce([]);
  expect(await (await h.get()).json()).toEqual([]);
  h.list.mockRejectedValueOnce(new Error("private"));
  expect((await h.get()).status).toBe(503);
  h.pins.mockImplementationOnce(async()=>["ops"]).mockImplementationOnce(async()=>{
    h.active.delete("ops");
    return ["ops"];
  });
  expect(await (await h.get()).json()).toEqual([]);
});
