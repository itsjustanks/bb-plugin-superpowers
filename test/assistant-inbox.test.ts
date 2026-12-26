import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createFakePluginHost, makePluginAgentConfigurationContext as config, makeThreadResponse as thread,
} from "@get-bb/plugin-sdk/testing";
import plugin from "../server";
import { initialRules } from "../lib/assistant-rules";
import { CONTROL_PATH, INBOX_PATH, INBOX_TOOL, MAX_EVENTS, type InboxAction, type InboxView } from "../lib/assistant-events";
import { SKEW } from "../lib/webhook";

const primary = "thr_alpha";
const second = "thr_beta";
const project = "proj_demo";
const sample = JSON.stringify({ type: "ticket.opened", reference: "case_421" });
type Delivery = { endpoint: string; signingKey: string };
const finish: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const dispose of finish.splice(0).reverse()) await dispose(); });

function sign(key: Delivery, message: string, id: string, timestamp: number) {
  const time = String(Math.floor(timestamp / 1000));
  const sig = createHmac("sha256", Buffer.from(key.signingKey.slice(6), "base64"))
    .update(id + "." + time + "." + message).digest("base64");
  return { "webhook-id": id, "webhook-timestamp": time, "webhook-signature": "v1," + sig };
}

async function boot(reuse?: { dir: string; rows: [string, unknown][] }, pins=[primary,second].join(",")) {
  const dir = reuse?.dir ?? mkdtempSync(join(tmpdir(), "assistant-events-"));
  if (!reuse) finish.push(() => rmSync(dir, {force: true, recursive: true}));
  const rows = [primary,second].map(id => thread({id, projectId:project, providerId:"codex",
    visibility:"visible", parentThreadId:null, lifecycleOwnerThreadId:null, sourceThreadId:null, originKind:null}));
  const { bb, harness: h } = createFakePluginHost({
    pluginId:"superpowers", agentSkillIds:["media-studio"], settings:{assistantThreadId:pins},
    sdk:{ threads: { list: (async () => rows) as never } },
  });
  finish.push(async () => { await h.dispose(); });
  if (reuse) for (const [k,v] of reuse.rows) await bb.storage.kv.set(k,v as never);
  await plugin({ ...bb, storage:{...bb.storage,experimental_directory:() => dir} });
  const saved = async () => {
    const rows: [string,unknown][] = [];
    for (const name of await bb.storage.kv.list("")) rows.push([name, await bb.storage.kv.get(name)]);
    return {dir,rows};
  };
  const rules = (id=primary,enabled=true,revision=0) =>
    h.callRpc("assistant_rules_set",{threadId:id, revision, rules:{ ...initialRules(),enabled }});
  const request = (id:string,owner:boolean) => h.fetchHttp("POST",CONTROL_PATH,{
    experimental_caller:owner ? {kind:"owner", serverHostId:null} : {kind:"other"},
    body:JSON.stringify({action:"view",threadId:id}), headers:{"Content-Type":"application/json"},
  });
  const view = async (id=primary) => (await request(id,true)).json() as Promise<InboxView>;
  const control = (action: InboxAction, { threadId, endpoint, revision }: InboxView, owner = true) =>
    h.fetchHttp("POST",CONTROL_PATH,{
      experimental_caller:owner ? {kind:"owner", serverHostId:null} : {kind:"machine", hostId:"host_demo"},
      body:JSON.stringify({action,threadId,endpoint,revision}), headers:{"Content-Type":"application/json"},
    });
  const create = async (id=primary) => {
    await rules(id);
    const res = await control("create",await view(id));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    return await res.json() as Delivery;
  };
  const send = (key: Delivery, id = "msg_1", body=sample, signed=body, time=Date.now()) =>
    h.fetchHttp("POST",INBOX_PATH+"?inbox="+key.endpoint, {
      headers:{"content-type":"application/json", ...sign(key,signed,id,time)}, body,
    }).then(r => r.status);
  const tools = (id:string) => h.resolveAgentConfiguration(config({
    thread:{id,parentThreadId:null,sourceThreadId:null}, project:{id:project},
  }));
  const read = (id = primary,projectId = project) => h.callAgentTool(INBOX_TOOL,{},{threadId:id,projectId});
  return {dir, rows, h, saved, rules, view, control, create, send, tools, read, request, kv: bb.storage.kv};
}

describe("Assistant webhook inbox", () => {
  it("only accepts owner provisioning on an eligible pinned assistant with saved rules", async () => {
    const b = await boot();
    expect(b.h.registrations.httpRoutes.filter(r => r.path.includes("assistant-events")).map(r => [r.path,r.auth]))
      .toEqual([[CONTROL_PATH,"local"],[INBOX_PATH,"none"]]);
    expect((await b.control("create",await b.view())).status).toBe(403);
    await b.rules();
    expect((await b.control("create",await b.view(),false)).status).toBe(403);
    expect((await b.request(primary,false)).status).toBe(403);
    expect(b.h.registrations.rpcMethods).not.toContain("assistant_inbox");
    await b.h.setSettings({assistantThreadId:second});
    expect((await b.control("create",await b.view())).status).toBe(403);
    expect(await b.view()).toMatchObject({enabled:false,endpoint:null});
    expect((await b.tools(primary)).tools).toEqual([]);
  });
  it("pauses access on malformed pins without deleting events or credentials, including on restart",async () => {
    const b = await boot(), key = await b.create(), other = await b.create(second);
    await b.send(key);
    const bad = primary + ",bad pin";
    await b.h.setSettings({assistantThreadId:bad});
    expect(await b.send(key,"msg_2")).toBe(401);
    const c = await boot(await b.saved(),bad);
    expect(await c.send(other)).toBe(401);
    expect(await c.h.callRpc("assistant_inboxes",null)).toEqual([]);
    await c.h.setSettings({assistantThreadId:primary+","+second});
    expect((await c.view()).events).toHaveLength(1);
    expect(await c.send(key,"msg_3")).toBe(204);
    expect(await c.send(other)).toBe(204);
  });
  it("never claims to revoke a key when the delete fails",async () => {
    const b = await boot(), key = await b.create();
    vi.spyOn(b.kv,"delete").mockRejectedValueOnce(new Error("unavailable"));
    expect((await b.control("revoke",await b.view())).status).toBe(503);
    expect((await b.view()).endpoint).toBe(key.endpoint);
    expect((await b.control("revoke",await b.view())).status).toBe(200);
    expect(await (await boot(await b.saved())).send(key)).toBe(401);
  });
  it("a rules save still succeeds if cleanup is offline and the previous key cannot be revived",async () => {
    const b = await boot(), key = await b.create();
    vi.spyOn(b.kv,"delete").mockRejectedValueOnce(new Error("unavailable"));
    expect(await b.rules(primary,false,1)).toMatchObject({revision:2,rules:{enabled:false}});
    expect(await b.send(key)).toBe(401);
    await b.rules(primary,true,2);
    expect(await b.send(key)).toBe(401);
    expect((await b.view()).endpoint).toBeNull();
  });
  it("reorders shortcuts in one write without revoking either inbox, and refuses stale or changed membership", async () => {
    const b = await boot(), a = await b.create(), other = await b.create(second);
    const expected = [primary, second];
    const order = [second, primary];
    for (const invalid of [[second, second], [primary, "thr_unknown"], [second]]) {
      await expect(b.h.callRpc("assistant_order", { expected, order: invalid })).rejects.toThrow();
    }
    expect(await b.h.callRpc("assistant_order", { expected, order })).toEqual(order);
    await expect(b.h.callRpc("assistant_order", { expected, order })).rejects.toThrow();
    expect((await b.view()).endpoint).toBe(a.endpoint);
    expect((await b.view(second)).endpoint).toBe(other.endpoint);
    expect(await b.send(a)).toBe(204);
    expect(await b.send(other)).toBe(204);
  });
  it("routes two separately keyed assistants without passing secrets, credentials, or prompts to the model",async () => {
    const b = await boot();
    const a = await b.create(), other = await b.create(second);
    expect(a.signingKey).toMatch(/^whsec_/);
    expect(a.signingKey).not.toBe(other.signingKey);
    expect(await b.send({...a,endpoint:other.endpoint})).toBe(401);
    expect(await b.send(a)).toBe(204);
    expect((await b.view()).events).toMatchObject([JSON.parse(sample)]);
    expect((await b.view(second)).events).toEqual([]);
    expect(await b.h.callRpc("assistant_inboxes",null)).toEqual([{threadId:primary,count:1},{threadId:second,count:0}]);
    const setup = await b.tools(primary);
    expect(setup.tools).toHaveLength(1);
    expect(setup.instructions).toContain(INBOX_TOOL);
    expect(setup.instructions).not.toContain("case_421");
    expect(String(await b.read())).toContain("case_421");
    expect(String(await b.read(second))).not.toContain("case_421");
    expect(String(await b.read(primary,"proj_other"))).not.toContain("case_421");
    expect(JSON.stringify([await b.saved(),await b.view(),await b.read(),setup])).not.toContain(a.signingKey);
    expect(JSON.stringify(await b.read())).not.toContain(a.endpoint);
    expect(statSync(join(b.dir,".assistant-event-key")).mode & 0o777).toBe(0o600);
  });
  it("authenticates the full body and refuses stale, future, malformed and oversized requests",async () => {
    const b = await boot(), key = await b.create();
    expect(await b.send(key,"msg_1",sample + " ",sample)).toBe(401);
    for (const when of [Date.now()-SKEW-2000, Date.now()+SKEW+2000])
      expect(await b.send(key,"msg_1",sample,sample,when)).toBe(401);
    expect(await b.send(key,"invalid id")).toBe(401);
    expect(await b.send(key,"msg_1","0".repeat(2049))).toBe(400);
    for (const event of [{prompt:"hi"},{reference:"https://example.org"},{type:"free text"},{reference:"thr_sample"}])
      expect(await b.send(key,"msg_1",JSON.stringify({...JSON.parse(sample),...event}))).toBe(422);
    expect(await b.send(key,"msg_1","invalid")).toBe(422);
    expect((await b.view()).events).toHaveLength(0);
  });
  it("deduplicates simultaneous deliveries and retains replay protection across clear and restart",async () => {
    const b = await boot(), key = await b.create();
    const before = await b.view();
    expect(await Promise.all([b.send(key),b.send(key)])).toEqual([204,204]);
    const after = await b.view();
    expect(after.events).toHaveLength(1);
    expect((await b.control("clear",before)).status).toBe(409);
    expect((await b.control("clear",after)).status).toBe(200);
    const next = await boot(await b.saved());
    expect(await next.send(key)).toBe(204);
    expect((await next.view()).events).toHaveLength(0);
    expect(await next.send(key,"msg_2")).toBe(204);
    expect((await next.view()).events).toHaveLength(1);
  });
  it("rotates without dropping pending items, rejects stale controls and revokes on request",async () => {
    const b = await boot(), first = await b.create();
    await b.send(first);
    const old = await b.view();
    const next = await (await b.control("rotate",old)).json() as Delivery;
    expect(next.signingKey).not.toBe(first.signingKey);
    expect(next.endpoint).not.toBe(first.endpoint);
    expect(await b.send(first,"other")).toBe(401);
    expect((await b.control("revoke",old)).status).toBe(409);
    expect((await b.view()).events).toHaveLength(1);
    expect(await b.send(next,"other")).toBe(204);
    expect((await b.control("revoke",await b.view())).status).toBe(200);
    expect((await b.tools(primary)).tools).toHaveLength(0);
    expect(await b.send(next)).toBe(401);
    expect(await b.view()).toMatchObject({enabled:true,events:[],endpoint:null});
  });
  it("never silently evicts a pending event",async () => {
    const b = await boot(), key = await b.create();
    for (let i=0;i<MAX_EVENTS;i++) expect(await b.send(key,"msg_"+i)).toBe(204);
    expect(await b.send(key,"msg_0")).toBe(204);
    expect(await b.send(key,"full")).toBe(429);
    expect((await b.view()).events).toHaveLength(MAX_EVENTS);
  });
  it("disconnects on removal and when rules are disabled, re-pinning never restores an old URL",async () => {
    const b = await boot(), key = await b.create(), other = await b.create(second);
    await b.h.callRpc("assistant_shortcut",{threadId:primary,add:false,expected:[primary,second]});
    expect(await b.send(key)).toBe(401);
    expect(await b.send(other)).toBe(204);
    await b.h.setSettings({assistantThreadId:primary+","+second});
    expect((await b.view()).endpoint).toBeNull();
    await b.rules(second,false,1);
    expect(await b.send(other)).toBe(401);
    expect((await b.view(second)).events).toEqual([]);
  });
  it("will not read or write to a hidden or archived thread",async () => {
    const b = await boot(), key = await b.create();
    await b.send(key);
    b.rows[0]!.archivedAt=Date.now();
    expect(await b.send(key,"msg_2")).toBe(401);
    expect(String(await b.read())).not.toContain("case_421");
    expect((await b.view()).events).toHaveLength(0);
  });
  it.skipIf(process.platform === "win32")("rejects unsafe key permissions without echoing the key",async () => {
    const b = await boot(), key = await b.create();
    chmodSync(join(b.dir,".assistant-event-key"),0o644);
    expect(await b.send(key)).toBe(503);
    expect((await b.view()).events).toHaveLength(0);
  });
});
