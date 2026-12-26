import { afterEach, expect, it, vi } from "vitest";
import { createFakePluginHost, makePluginAgentConfigurationContext as config, makeThreadResponse as thread } from "@get-bb/plugin-sdk/testing";
import { initialRules } from "../lib/assistant-rules";
import { MAIL_CONTROL, MAIL_TOOL, type MailState } from "../lib/agent-mail-contract";
import plugin from "../server";

const a = "thr_alpha", b = "thr_beta", projectId = "proj_test";
const key = "private_fixture_value";
const email = "inbox@example.test";
const mailbox = (mail = email) => ({
  inbox_id:mail, email:mail, pod_id:"example-pod", created_at:"2026-10-04T00:00:00Z", status:"active",
});
const message = (id = email) => ({
  inbox_id:id, from:"Studio", subject:"Schedule", preview:"<script>untrusted</script>", labels:["received"],
  timestamp:"2026-10-04T01:00:00Z", html:"never expose", bcc:["never expose"], attachments:[{content:"never expose"}],
});
const dispose: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of dispose.splice(0)) await close();
  vi.unstubAllGlobals();
});
async function start(apiKey=key, saved: [string,unknown][] = []) {
  const rows = [a,b].map(id => thread({id,projectId,title:"Demo",visibility:"visible",
    parentThreadId:null,sourceThreadId:null,originKind:null,lifecycleOwnerThreadId:null,archivedAt:null,deletedAt:null}));
  const {bb,harness:h} = createFakePluginHost({ pluginId:"superpowers", agentSkillIds:["media-studio"],
    settings:{agentMailApiKey:apiKey,assistantThreadId:a+","+b},sdk:{threads:{list: (async()=>rows) as never}} });
  dispose.push(async()=>{await h.dispose();});
  for (const [id,value] of saved) await bb.storage.kv.set(id,value as never);
  await plugin(bb);
  const rules = (threadId=a,enabled=true,revision=0) => h.callRpc("assistant_rules_set",{
    threadId,revision,rules:{...initialRules(),enabled},
  });
  if (!saved.length) {await rules(); await rules(b);}
  const fetcher = vi.fn(async(url:string, _init:RequestInit) => Response.json(
    url.includes("/messages?") ? {messages:[message()]} : mailbox()));
  vi.stubGlobal("fetch",fetcher);
  const call = (body:unknown,owner=true,signal?:AbortSignal) => h.fetchHttp("POST",MAIL_CONTROL,{
    experimental_caller:owner ? {kind:"owner",serverHostId:null}:{kind:"machine",hostId:"host_x"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal,
  });
  const view = async(threadId=a) => (await call({threadId,action:"view"})).json() as Promise<MailState>;
  const connect = (threadId=a,address=email,action="link")=>call({threadId,action,address,revision:1,connection:null});
  const manage = ({threadId,revision,connection}:MailState, action="check") => call({threadId,revision,connection,action});
  const tool = (threadId=a,project=projectId) => h.callAgentTool(MAIL_TOOL,{}, {threadId,projectId:project}).then(String);
  const settings = (id=a,parentThreadId:string|null=null) => h.resolveAgentConfiguration(
    config({thread:{id,parentThreadId,sourceThreadId:null}, project:{id:projectId}}));
  const snapshot = async()=>Promise.all((await bb.storage.kv.list("")).map(async id=>[id,await bb.storage.kv.get(id)] as [string,unknown]));
  return {bb,h,rows,fetcher,call,view,connect,manage,tool,settings,rules,snapshot};
}
it("makes no startup requests, requires a BB secret and gives no owner route to machines",async()=>{
  const s=await start("");
  expect(await s.view()).toMatchObject({address:null,configured:false});
  expect((await s.call({threadId:a,action:"view"},false)).status).toBe(403);
  expect((await s.connect()).status).toBe(412);
  expect(await s.tool()).toContain("unavailable");
  expect((await s.settings()).tools).toEqual([]);
  expect(s.fetcher).not.toHaveBeenCalled();
});
it("links an existing primary address once, never puts the credential or address in context and restores safely",async()=>{
  const s=await start();
  const result=await s.connect();
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  const view=await s.view();
  expect(view.address).toBe(email);
  expect(s.fetcher).toHaveBeenCalledExactlyOnceWith("https://api.agentmail.to/v0/inboxes/inbox%40example.test",
    expect.objectContaining({redirect:"error",method:"GET",headers:expect.objectContaining({Authorization:"Bearer "+key})}));
  expect((await s.connect(b)).status).toBe(409);
  const config=await s.settings();
  expect(config.instructions).toContain(MAIL_TOOL);
  expect(config.instructions).not.toContain(email);
  expect((await s.settings(a,b)).tools).toEqual([]);
  expect(await s.tool(b)).toContain("unavailable");
  expect(await s.tool(a,"proj_other")).toContain("unavailable");
  expect(s.fetcher).toHaveBeenCalledOnce();
  const saved=await s.snapshot();
  expect(JSON.stringify([view,config,saved])).not.toContain(key);
  const restored=await start(key,saved);
  expect(await restored.view()).toEqual(view);
  expect(restored.fetcher).not.toHaveBeenCalled();
  const data=await restored.tool();
  expect(JSON.parse(data)).toMatchObject({untrustedEmail:true,address:email,messages:[{subject:"Schedule"}]});
  expect(data).not.toContain("never expose");
  expect(data).not.toContain(key);
  expect(JSON.stringify(await restored.snapshot())).not.toContain("Schedule");
});
it("provisions only through the explicit create command on a fixed provider, with no sending or deletion",async()=>{
  const s=await start();
  expect((await s.connect(a,email,"create")).ok).toBe(false);
  expect((await s.connect(a,"https://example.test")).status).toBe(400);
  expect((await s.call({action:"send",threadId:a})).status).toBe(400);
  expect(s.fetcher).not.toHaveBeenCalled();
  const requested="bot-42@agentmail.to";
  s.fetcher.mockResolvedValueOnce(Response.json(mailbox(requested)));
  const result=await s.connect(a,requested,"create");
  expect(result.ok).toBe(true);
  const [url,options]=s.fetcher.mock.calls[0]!;
  expect(url).toBe("https://api.agentmail.to/v0/inboxes");
  expect(options.method).toBe("POST");
  expect(JSON.parse(String(options.body))).toEqual({username:"bot-42",client_id:expect.any(String)});
  const state=await s.view();
  expect(state.address).toBe(requested);
  expect((await s.manage(state,"disconnect")).ok).toBe(true);
  expect((await s.manage(state,"disconnect")).status).toBe(409);
  expect((await s.view()).address).toBeNull();
  expect(await s.tool()).toContain("unavailable");
  expect(s.fetcher).toHaveBeenCalledOnce();
});
it("filters spam and sent mail, bounds previews and treats text as untrusted",async()=>{
  const s=await start();
  await s.connect();
  s.fetcher.mockResolvedValueOnce(Response.json(mailbox())).mockResolvedValueOnce(Response.json({messages:[
    {...message(),subject:"a\u202e   b",preview:"x".repeat(300)},...["spam","SENT","blocked","trash"].map(label=>({...message(),labels:[label]})),
  ]}));
  const r=await s.manage(await s.view());
  expect(r.ok).toBe(true);
  const data=await r.json();
  expect(data.messages).toEqual([{from:"Studio",subject:"a b",preview:"x".repeat(180),time:message().timestamp}]);
  expect(s.fetcher.mock.calls[2]![0]).toContain("include_unauthenticated=false");
});
it.each(["pod","recreated","renamed","deactivated","message","oversized","http","bad address"] as const)(
  "fails closed without leaking provider data on %s",async(reason)=>{
    const s=await start();
    await s.connect();
    const box=mailbox();
    if(reason==="pod")box.pod_id="different";
    if(reason==="recreated")box.created_at="later";
    if(reason==="renamed")box.email="other@example.test";
    if(reason==="deactivated")box.status="deactivated";
    if(reason==="bad address")box.inbox_id="wrong@other.test";
    if(reason==="http")s.fetcher.mockResolvedValueOnce(Response.json({error:key},{status:401}));
    else if(reason==="oversized")s.fetcher.mockResolvedValueOnce(Response.json({...box,body:key.repeat(16_000)}));
    else s.fetcher.mockResolvedValueOnce(Response.json(box));
    if(reason==="message")s.fetcher.mockResolvedValueOnce(Response.json({messages:[message("other@example.test")]}));
    expect(await s.tool()).toContain("unavailable");
    expect(s.fetcher).toHaveBeenCalledTimes(reason==="message"?3:2);
  });
it.each(["pin","rules","key","parent","disconnect"] as const)("drops an in-flight result after changing %s",async how=>{
  const s=await start();
  await s.connect();
  const view=await s.view();
  s.fetcher.mockResolvedValueOnce(Response.json(mailbox())).mockImplementationOnce(async()=>{
    if(how==="pin") await s.h.setSettings({assistantThreadId:b});
    if(how==="key") await s.h.setSettings({agentMailApiKey:"different"});
    if(how==="rules") await s.rules(a,false,1);
    if(how==="parent") s.rows[0]!.parentThreadId=b;
    if(how==="disconnect") await s.manage(view,"disconnect");
    return Response.json({messages:[message()]});
  });
  expect(await s.tool()).toContain("unavailable");
});
it("locks both the address and bot during setup and never retries a lost creation response",async()=>{
  const s=await start();
  let reject!: (cause: Error) => void;
  s.fetcher.mockReturnValueOnce(new Promise<Response>((_,fail)=>{reject=fail;}));
  const creating=s.connect(a,"bot-qa@agentmail.to","create");
  await vi.waitFor(()=>expect(s.fetcher).toHaveBeenCalledOnce());
  expect((await s.connect(b,"bot-qa@agentmail.to")).status).toBe(409);
  expect((await s.connect(a)).status).toBe(409);
  reject(Error(key));
  expect((await creating).status).toBe(503);
  const state=await s.view();
  expect(state).toMatchObject({address:"bot-qa@agentmail.to",pending:true});
  expect((await s.connect(a,"new-name@agentmail.to","create")).status).toBe(409);
  expect(s.fetcher).toHaveBeenCalledOnce();
  const resumed=await start(key,await s.snapshot());
  expect(await resumed.tool()).toContain("unavailable");
  expect((await resumed.settings()).tools).toEqual([]);
  resumed.fetcher.mockResolvedValueOnce(Response.json({...mailbox(state.address!),client_id:"not-mine"}));
  expect((await resumed.manage(state,"recover")).status).toBe(503);
  expect((await resumed.view()).pending).toBe(true);
  resumed.fetcher.mockResolvedValueOnce(Response.json({...mailbox(state.address!),client_id:state.connection}));
  expect((await resumed.manage(state,"recover")).status).toBe(200);
  expect((await resumed.view()).pending).toBe(false);
  expect(resumed.fetcher.mock.calls.map(([,request])=>request.method)).toEqual(["GET","GET"]);
});
it("completes an accepted creation even if the settings sheet is closed mid-request", async()=>{
  const s=await start();
  const controller=new AbortController();
  const address="bot-pending@agentmail.to";
  s.fetcher.mockImplementationOnce(async(_,options)=>{
    controller.abort();
    expect(options.signal?.aborted).toBe(false);
    return Response.json({...mailbox(address),client_id:JSON.parse(String(options.body)).client_id});
  });
  await s.call({action:"create",threadId:a,connection:null,revision:1,address},true,controller.signal);
  expect(s.fetcher).toHaveBeenCalledOnce();
  expect((await s.view())).toMatchObject({pending:false,address});
});
it("rejects the old link if a pin is removed while local storage is writing",async()=>{
  const s=await start();
  const store=s.bb.storage.kv;
  const set=store.set.bind(store);
  const writing=vi.spyOn(store,"set").mockImplementation(async(id, value)=>{
    await set(id,value);
    if(id==="bot-mail:"+a)await s.h.setSettings({assistantThreadId:b});
  });
  expect((await s.connect()).status).toBe(409);
  writing.mockRestore();
  expect(await store.get("bot-mail:"+a)).toBeUndefined();
  await s.h.setSettings({assistantThreadId:a+","+b});
  expect((await s.view()).address).toBeNull();
});
it("accepts a functional idle account and checks beyond the first five sent messages",async()=>{
  const s=await start();
  await s.connect();
  s.fetcher.mockResolvedValueOnce(Response.json({...mailbox(),status:"inactive"}))
    .mockResolvedValueOnce(Response.json({messages:[
      ...Array.from({length:5},()=>({...message(),labels:["sent"]})),
      ...Array.from({length:10},()=>message()),
    ]}));
  expect(JSON.parse(await s.tool()).messages).toHaveLength(5);
});
