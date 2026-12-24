import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { visibleThreads } from "./assistant-context";
import { BROWSER_PATH, safeId, safeSelector, type BrowserChoice, type BrowserHealth,
  type BrowserFrame, type BrowserSession, type BrowserTarget } from "./browser-routes";
import { boundedBody } from "./webhook";

type Sdk = BbPluginApi["sdk"];
const id = z.string().regex(safeId);
const number = z.number().int().nonnegative().safe();
const target = z.object({ threadId: id, projectId: id, environmentId: id.nullable() });
const session = z.object({ id: z.string().uuid(), hostId: id, createdAt: number,
  expiresAt: number, backend: z.enum(["desktop", "local"]) });
const record = session.extend({ threadId: id, state: z.enum(["ready","stopped","closed"]) });
const command = z.discriminatedUnion("action", [
  target.extend({ action: z.literal("health") }).strict(),
  target.extend({ action: z.literal("watch"), session: session.strict(), after: number }).strict(),
  target.extend({ action: z.literal("stop"), session: session.strict() }).strict(),
]);
const bridgeState = z.object({
  enabled: z.boolean(),
  hosts: z.array(z.object({
    id: z.string(), bridge: z.object({
      installed: z.boolean(), supported: z.boolean(),
      connections: z.array(z.object({ browser: z.string(), selector: z.string().optional() })).max(64),
    }).nullable(),
  })).max(256),
});
const preview = z.object({ session: record, frame: z.object({
  sequence: number, mimeType: z.literal("image/jpeg"),
  data: z.string().min(4).max(700000).regex(/^\/9j\/[A-Za-z0-9+/]*={0,2}$/),
}).nullable() });

async function verify(sdk: Sdk, input: BrowserTarget) {
  const row = (await visibleThreads(sdk, [input.threadId], "chat")).get(input.threadId);
  if (!row || row.projectId !== input.projectId || row.environmentId !== input.environmentId)
    throw Error("Chat changed");
  return row;
}

// Keep a disconnected optional plugin from delaying all the other routes.
async function optional<T>(query: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([query(), new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), 5500);
    })]);
  } catch { return null; } finally { clearTimeout(timer); }
}

async function sessions(sdk: Sdk, threadId: string) {
  const rows = await sdk.plugins.callRpc({ pluginId:"browser-automation", method:"list",
    input:{threadId}, outputSchema:z.array(record).max(64) });
  return rows.filter(row => row.threadId === threadId && row.state === "ready" && row.expiresAt > Date.now())
    .map(row => session.parse(row));
}

function label(value: string) {
  return value.replace(/[\p{C}]/gu, "").trim().slice(0,72);
}

async function nativeBrowsers(sdk: Sdk, threadId: string) {
  const [hosts, active] = await Promise.all([
    optional(() => sdk.hosts.list()),
    optional(() => sessions(sdk,threadId)),
  ]);
  const eligible = (hosts ?? []).filter(h => h.status === "connected" && safeId.test(h.id) &&
    (!h.ownerThreadId || h.ownerThreadId === threadId));
  // Start the independent desktop lookup without waiting for Browser Bridge.
  // Ask for instances only. This does not attach to or enumerate their tabs.
  const groups = active ? await Promise.all(eligible.slice(0,12).map(async host => {
    const result = await optional(() => sdk.experimental_desktopBrowsers.listInstances({hostId:host.id}));
    return (result?.instances ?? []).filter(i => i.hostId === host.id &&
      safeId.test(i.instanceId) && safeId.test(i.generation)).map(i => ({
        route:{kind:"desktop" as const,hostId:host.id,instanceId:i.instanceId,generation:i.generation},
        label:label(i.label) || "BB Desktop",machine:label(host.name),
      }));
  })) : [];
  return {eligible,active,desktop:groups.flat(),known:hosts !== null};
}

// User-initiated inventory only. No tabs, plugin paths, page titles, profile
// data, skill bodies or connection errors are sent to the browser.
export async function browserHealth(sdk: Sdk, input: BrowserTarget): Promise<BrowserHealth> {
  const chat = await verify(sdk,input);
  const { threadId, projectId, environmentId } = input;
  const [{eligible, active, desktop, known}, bridge, skills] = await Promise.all([
    nativeBrowsers(sdk,threadId),
    optional(() => sdk.plugins.callRpc({pluginId:"desktop-browser-agent", method:"browserState",
      input:null, outputSchema:bridgeState})),
    optional(() => sdk.skills.list({projectId,environmentId})),
  ]);
  const machine = eligible.find(h => h.id === chat.environmentHostId);
  const choices: BrowserChoice[] = [];
  if (active && machine) choices.push({ route:{kind:"local",hostId:machine.id},
    label:"Headless browser", machine:label(machine.name) });
  if (bridge?.enabled) for (const host of eligible) {
    const state = bridge.hosts.find(h => h.id === host.id)?.bridge;
    if (!state?.supported || !state.installed) continue;
    for (const {browser,selector} of state.connections) {
      if (!selector || !safeSelector.test(selector) || selector.split("@")[0] !== browser ||
          state.connections.filter(c => c.selector === selector).length !== 1) continue;
      const multiple = state.connections.filter(c => c.browser === browser).length > 1;
      choices.push({route:{kind:"bridge", hostId:host.id, selector},
        label:multiple ? selector : browser, machine:label(host.name)});
    }
  }
  choices.push(...desktop);
  if (skills?.skills.some(s => s.name === "ego-browser" && (s.providers.length === 0 || s.providers.includes(chat.providerId))))
    choices.push({route:{kind:"ego",skill:"ego-browser"},label:"Ego",machine:"Installed skill"});
  const current = await verify(sdk,input);
  if (current.environmentHostId !== chat.environmentHostId || current.providerId !== chat.providerId)
    throw Error("Chat moved");
  return {choices:choices.slice(0,64), chatMachine:machine ? label(machine.name) : null,
    bridge:!bridge || !known ? "unknown" : !bridge.enabled ? "disabled" :
      choices.some(c => c.route.kind === "bridge") ? "connected" : "offline",
    automation:!!active, sessions:active ?? []};
}

// Keep agent-facing status separate from the owner's choice of a profile.
// A catalog entry or a connected machine is not a successful page probe.
export async function browserStatus(sdk:Sdk, threadId:string, projectId:string, signal?:AbortSignal) {
  const unavailable = {exitCode:1,stderr:"Browser status unavailable in this chat."};
  try {
    if (signal?.aborted) return unavailable;
    const row = (await visibleThreads(sdk,[threadId],"chat")).get(threadId);
    if (row?.projectId !== projectId) return unavailable;
    const data = await browserHealth(sdk,{threadId,projectId,environmentId:row.environmentId});
    const count = (kind:BrowserChoice["route"]["kind"]) => data.choices.filter(c=>c.route.kind === kind).length;
    if (signal?.aborted) return unavailable;
    return {exitCode:0,stdout:JSON.stringify({
      headlessOnChatMachine:count("local") ? "available to try" : "unavailable",
      desktopInstances:count("desktop"),bridge:data.bridge,connectedProfiles:count("bridge"),
      egoSkill:count("ego") ? "installed, access unverified" : "not detected",
      activeSessions:data.sessions.length,
      note:"Inventory only. No page opened. Use Chat tools → Browser to choose a route.",
    })};
  } catch { return unavailable; }
}

const matches = (a:BrowserSession, b:BrowserSession) =>
  a.id === b.id && a.createdAt === b.createdAt && a.hostId === b.hostId && a.backend === b.backend;

type SessionAction = Exclude<z.infer<typeof command>, {action:"health"}>;
export async function browserActivity(sdk:Sdk, request:SessionAction, signal:AbortSignal): Promise<BrowserFrame> {
  const {threadId,session:expected,action} = request;
  if (signal.aborted) throw Error("Closed");
  const input = {threadId,sessionId:expected.id};
  await verify(sdk,request);
  if (action === "stop") {
    const rows = await sessions(sdk,threadId);
    if (!rows.some(row => matches(row, expected))) return {state:"ended"};
    await verify(sdk,request);
    // Closing the viewer after this confirmed request reached us must not
    // silently cancel it. There is no retry on an uncertain response.
    const stopped = await sdk.plugins.callRpc({pluginId:"browser-automation",method:"stop",input,outputSchema:record});
    if (stopped.threadId !== threadId || !matches(stopped,expected) || stopped.state === "ready")
      throw Error("Unconfirmed");
    return {state:"ended"};
  }
  if (expected.backend !== "local") {
    const rows = await sessions(sdk,threadId);
    return {state:rows.some(row => matches(row,expected)) ? "ready" : "ended"};
  }
  const response = await sdk.plugins.callRpc({pluginId:"browser-automation",method:"preview",
    input:{...input,afterSequence:request.after,size:"thumbnail"}, outputSchema:preview});
  const {session:row,frame} = response;
  if (row.threadId !== threadId || !matches(row,expected)) throw Error("Session changed");
  await verify(sdk,request);
  if (row.state !== "ready" || row.expiresAt <= Date.now()) return {state:"ended"};
  return frame && frame.sequence > request.after ?
    {state:"ready",frame:{sequence:frame.sequence,data:frame.data}} : {state:"ready"};
}

export function registerBrowserDesk(bb:BbPluginApi) {
  if (!bb.http?.route || !bb.http.experimental_caller) return;
  bb.http.route("POST", BROWSER_PATH, async c => {
    const error = (status:number) => new Response(null,{status});
    if (bb.http.experimental_caller(c).kind !== "owner") return error(403);
    const req = c.req.raw;
    if (req.headers.get("x-superpowers") !== "browser") return error(400);
    try {
      const bytes = await boundedBody(req);
      const parsed = bytes && command.safeParse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));
      if (!parsed?.success || req.signal.aborted) return error(400);
      const result = parsed.data.action === "health" ? await browserHealth(bb.sdk,parsed.data) :
        await browserActivity(bb.sdk,parsed.data,req.signal);
      return Response.json(result,{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    } catch { return error(503); }
  },{auth:"local"});
}
