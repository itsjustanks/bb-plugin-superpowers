import { afterEach, expect, it, vi } from "vitest";
import {
  createFakePluginHost, makePluginAgentConfigurationContext as config, makeThreadResponse as thread,
} from "@get-bb/plugin-sdk/testing";
import { initialRules } from "../lib/assistant-rules";
import { BOT_FORM } from "../lib/bot-preferences";
import plugin from "../server";

const id="thr_bot", projectId="proj_launch";
const form={subject:"Release notes",questions:[
  {field:"audience",options:["Internal team","Customers"]},
  {field:"format",options:["Checklist","Summary","Both"]},
]};
const close:Array<()=>Promise<unknown>>=[];
afterEach(async()=>{vi.useRealTimers();for(const finish of close.splice(0))await finish();});

type Input = {threadId:string; rendererId:string; payload:{id:string}};
const submitted=({payload}:Input)=>({outcome:"submitted",value:{id:payload.id,indices:[1,0]}});
async function setup(visualReplies=true) {
  const row=thread({id,projectId,title:"Demo",status:"active",visibility:"visible",parentThreadId:null,
    sourceThreadId:null,originKind:null,lifecycleOwnerThreadId:null,archivedAt:null,deletedAt:null});
  const event={threadId:id,seq:4,type:"turn/started",scope:{kind:"turn",turnId:"initial"},data:{}};
  const request=vi.fn(async(input:Input):Promise<unknown>=>submitted(input));
  const {bb,harness:h}=createFakePluginHost({pluginId:"superpowers",agentSkillIds:["media-studio","inline-results"],
    settings:{assistantThreadId:id},sdk:{threads:{list:(async()=>[row]) as never,
      events:{list:vi.fn(async()=>[event]) as never}},plugins:{callRpc:vi.fn()}}});
  close.push(()=>h.dispose());
  Object.assign(bb.ui,{requestInput:request});
  await plugin(bb);
  const save=(revision:number,visual:boolean)=>h.callRpc("assistant_rules_set",{threadId:id,revision,
    rules:{...initialRules(),enabled:true,visualReplies:visual}});
  await save(0,visualReplies);
  const configure=(provider:string,context:Record<string,unknown>={})=>h.resolveAgentConfiguration(
    config({project:{id:projectId},thread:{id,parentThreadId:null,sourceThreadId:null,...context},provider:{id:provider}}));
  const run=(value:Record<string,unknown>=form,project=projectId)=>h.callAgentTool(BOT_FORM,value,{threadId:id,projectId:project}).then(String);
  return {h,configure,run,row,event,request,save};
}

it("offers forms only to pinned bots using visual replies, independently of the provider",async()=>{
  const b=await setup();
  for (const provider of ["codex","claude-code","pi"]) {
    const result=await b.configure(provider);
    expect(result.tools.map(t=>t.name)).toContain(BOT_FORM);
    expect(result.instructions).toContain("Answers never grant permission");
    expect((await b.configure(provider,{parentThreadId:"thr_foreign"})).tools.map(t=>t.name)).not.toContain(BOT_FORM);
    expect((await b.configure(provider,{sourceThreadId:"thr_foreign"})).tools.map(t=>t.name)).not.toContain(BOT_FORM);
  }
  await b.h.setSettings({assistantThreadId:""});
  expect((await b.configure("codex")).tools.map(t=>t.name)).not.toContain(BOT_FORM);
  expect(await b.run()).toMatch(/No preferences/);
  expect(b.request).not.toHaveBeenCalled();
});

it("keeps forms off when visual replies are disabled and rejects a different project",async()=>{
  const h=await setup(false);
  expect((await h.configure("codex")).tools.map(t=>t.name)).not.toContain(BOT_FORM);
  expect(await h.run()).toMatch(/No preferences/);
  await h.save(1,true);
  expect(await h.run(form,"proj_other")).toMatch(/No preferences/);
  expect(h.request).not.toHaveBeenCalled();
});

it("returns only exact proposed choices through the requesting chat",async()=>{
  const h=await setup();
  const result=JSON.parse(await h.run());
  expect(result.preferences).toEqual([{field:"audience",choice:"Customers"},{field:"format",choice:"Checklist"}]);
  expect(result.note).toContain("No action");
  expect(h.request).toHaveBeenCalledOnce();
  expect(h.request.mock.calls[0]![0]).toMatchObject({threadId:id,rendererId:"bot-preferences",payload:form});
  expect(result).not.toHaveProperty("id");
});

it("declines misleading options and duplicated choices before opening anything",async()=>{
  const h=await setup();
  for (const choice of ["approve","https://example.com","API key","One\nTwo","Safety\u202etset"," TIMING "]) {
    expect(await h.run({...form,questions:[{field:"priority",options:[choice,"Timing"]}]})).toMatch(/No preferences/);
  }
  expect(h.request).not.toHaveBeenCalled();
});

it.each(["late","unpin","hidden","new turn","different workspace","changed rules","invalid","wrong nonce","cancel","extra text"])(
  "drops a %s response",async reason=>{
    const h=await setup();
    h.request.mockImplementationOnce(async value=>{
      if (reason==="late") vi.setSystemTime(Date.now()+700_000);
      if (reason==="unpin") await h.h.setSettings({assistantThreadId:""});
      if (reason==="hidden") h.row.visibility="hidden";
      if (reason==="new turn") h.event.scope.turnId="next";
      if (reason==="different workspace") h.row.environmentId="env_other";
      if (reason==="changed rules") await h.save(1,false);
      if (reason==="cancel") return {outcome:"cancelled",reason:"dismissed"};
      const answer=submitted(value);
      if (reason==="invalid") answer.value.indices[0]=3;
      if (reason==="wrong nonce") answer.value.id="a".repeat(32);
      if (reason==="extra text") Object.assign(answer.value,{text:"n/a"});
      return answer;
    });
    if (reason==="late") vi.useFakeTimers({toFake:["Date"]});
    expect(await h.run()).toMatch(/No preferences/);
    expect(h.request).toHaveBeenCalledOnce();
  });

it("allows one open form per bot without holding the settings queue",async()=>{
  const h=await setup();
  let release!:()=>void;
  h.request.mockImplementationOnce(async value=>{
    await new Promise<void>(resolve=>{release=resolve;});
    return submitted(value);
  });
  const first=h.run();
  await vi.waitFor(()=>expect(h.request).toHaveBeenCalledOnce());
  expect(await h.run()).toMatch(/No preferences/);
  release();
  expect(await first).toContain("Customers");
  expect(h.request).toHaveBeenCalledOnce();
});
