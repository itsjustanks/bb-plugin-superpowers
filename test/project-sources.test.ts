import { createFakePluginHost, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { MCP_GATEWAY, PROJECT_SOURCES } from "../lib/project-sources";
import { registerProjectSources } from "../lib/project-sources-server";

const projectId = "proj_test";
const threadId = "thr_test";
const context = { action: "context", projectId, threadId };
const inspect = { ...context, action: "chat-mcp" };
const disposers: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose();
});

function setup(kind = "standard", offers?: (id:string)=>boolean) {
  const privateMarker = "synthetic-private-marker";
  const project = vi.fn(async () => ({ id: projectId, kind }));
  const chat = vi.fn(async () => makeThreadResponse({ id: threadId, projectId }));
  const inventory = vi.fn(async () => ({
    plugins: [
      { id: "bb-guide", enabled: true, status: "running" },
      { id: "custom-instructions", enabled: true, status: "running", description: privateMarker },
      { id: "memory", enabled: false, status: "disabled" },
      { id: privateMarker, enabled: true, status: "running" },
    ],
  }));
  const settings = vi.fn(async () => ({ values: { introduction: true } }));
  const user = { connection: "shared-docs", homeProjectId: null, enabled: true, override: null, on: true,
    url: "https://example.invalid/" + privateMarker, secret: privateMarker };
  const scoped = { ...user, connection: "work-docs", homeProjectId: projectId, override: "off", on: false };
  const snapshot = {
    projectId, threadId,
    connections: [user, scoped, { ...user, connection: "foreign", homeProjectId: "proj_other" },
      { ...user, connection: "sk_synthetic_secret" }],
  };
  const gateway = vi.fn(async () => snapshot);
  const { bb, harness } = createFakePluginHost({
    pluginId: "superpowers",
    sdk: { projects: { get: project }, threads: { get: chat },
      plugins: { list: inventory, getSettings: settings, callRpc: gateway } } as never,
  });
  disposers.push(harness.lifecycle.dispose);
  registerProjectSources(bb, offers, undefined, () => true);
  const post = (body: unknown, owner = true) => harness.behavior.fetchHttp("POST", PROJECT_SOURCES, {
    experimental_caller: owner ? { kind: "owner", serverHostId: null } : { kind: "other" },
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { post, project, chat, inventory, settings, gateway, snapshot, privateMarker };
}

it("checks owner and project/chat identity before inspecting settings", async () => {
  const { post, project, chat, inventory, gateway } = setup();
  expect((await post(context, false)).status).toBe(403);
  expect((await post({ ...context, instructions: true })).status).toBe(400);
  expect((await post({ ...inspect, threadId: null })).status).toBe(400);
  expect(project).not.toHaveBeenCalled();

  expect((await post({ ...context, projectId: "proj_other" })).status).toBe(404);
  expect(chat).not.toHaveBeenCalled();
  chat.mockResolvedValueOnce(makeThreadResponse({ id: threadId, projectId: "proj_other" }));
  expect((await post(context)).status).toBe(404);
  chat.mockResolvedValueOnce(makeThreadResponse({ id: threadId, projectId, visibility: "hidden" }));
  expect((await post(inspect)).status).toBe(404);
  expect(inventory).not.toHaveBeenCalled();
  expect(gateway).not.toHaveBeenCalled();
});

it("returns presence and configuration flags without reading custom instructions or memory records", async () => {
  const { post, settings, gateway, privateMarker } = setup();
  const result = await post(context);
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  const body = await result.text();
  expect(JSON.parse(body)).toEqual({ projectId, threadId, chat: "top-level", guide: "active",
    customInstructions: "active", memory: "off" });
  expect(body).not.toContain(privateMarker);
  expect(settings).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ pluginId: "bb-guide" }));
  expect(gateway).not.toHaveBeenCalled();
  settings.mockRejectedValueOnce(Error(privateMarker));
  const unknown = await post({ ...context, threadId: null });
  expect(await unknown.json()).toMatchObject({ chat: null, guide: "unknown" });
});

it("reports policy, definition and inheritance in standard and Personal chats without scanning or probing", async () => {
  for (const kind of ["standard", "personal"]) {
    const { post, gateway, privateMarker } = setup(kind);
    const response = await post(inspect);
    const body = await response.text();
    expect(body).not.toContain(privateMarker);
    expect(JSON.parse(body)).toEqual({ projectId, threadId, available: true, partial: true, rows: [
      { name: "shared-docs", definition: "user", enabled: true, override: null, on: true },
      { name: "work-docs", definition: "project", enabled: true, override: "off", on: false },
    ] });
    expect(gateway).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      pluginId: MCP_GATEWAY, method: "access.thread", input: { threadId },
    }));
  }
});

it("rejects a moved checkout and never exposes a mismatched Gateway receipt", async () => {
  const { post, chat, snapshot } = setup();
  chat.mockResolvedValueOnce(makeThreadResponse({ id: threadId, projectId, environmentId: "env_original" }));
  chat.mockResolvedValueOnce(makeThreadResponse({ id: threadId, projectId, environmentId: "env_other" }));
  expect((await post(inspect)).status).toBe(409);
  snapshot.threadId = "thr_other";
  expect(await (await post(inspect)).json()).toEqual({ projectId, threadId, available: false, partial: false, rows: [] });
});
it("marks omitted foreign access as partial without revealing its definition",async()=>{
  const {post,snapshot}=setup();
  snapshot.connections=snapshot.connections.filter(c=>c.connection==="foreign");
  const body=await (await post(inspect)).json();
  expect(body).toMatchObject({available:true,partial:true,rows:[]});
});

it.each([true, false])("reports only the live agreement flag for the verified scope (%s)", async value => {
  const lookup=vi.fn(()=>value);
  const {post}=setup("standard",lookup);
  await post(context,false);
  await post({...context,projectId:"proj_other"});
  await post(inspect);
  expect(lookup).not.toHaveBeenCalled();
  expect(await (await post(context)).json()).toMatchObject({offersAgreements:value});
  expect(lookup.mock.calls).toEqual([[projectId]]);
});

it("reports the reminder for an eligible Claude workspace without inferring a read",async()=>{
  const {chat,post}=setup();
  chat.mockResolvedValue(makeThreadResponse({id:threadId,projectId,environmentId:"env_workspace",providerId:"claude-code"}));
  expect(await (await post(context)).json()).toMatchObject({claudeGuide:true});
  chat.mockResolvedValue(makeThreadResponse({id:threadId,projectId,environmentId:null,providerId:"claude-code"}));
  expect(await (await post(context)).json()).not.toHaveProperty("claudeGuide");
});
