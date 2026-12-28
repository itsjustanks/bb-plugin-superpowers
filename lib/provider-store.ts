import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { EMPTY_SWITCHES, MAX_SWITCHES, SWITCH_CHANNEL, sameLevel, threadIdPattern, type Pair, type ReplaceRequest, type Switches } from "./provider-sessions";
import { eligible, matchesArrival, preview, readPair, replaceSession } from "./provider-replacement";
import { PROJECT_LEADS_CHANNEL } from "./project-leads";
import { switchesSchema } from "./rpc";

const KEY = "provider-switches";
const requestType = "client/turn/requested";

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

/** BB starts a provider continuation with a text block AND a typed thread
 * mention. Ordinary references, forks and follow-up turns are not switches. */
export function openingReference(payload: unknown) {
  const data = object(payload);
  if (data?.source !== "spawn" || data.initiator !== "user" || object(data.target)?.kind !== "thread-start" ||
      data.senderThreadId || !Array.isArray(data.input)) return;
  const first = object(data.input[0]);
  if (first?.type !== "text" || typeof first.text !== "string" || !Array.isArray(first.mentions)) return;
  const mention = object(first.mentions[0]);
  const ref = object(mention?.resource);
  const id = ref?.threadId;
  if (!mention || !ref || ref.kind !== "thread" || typeof id !== "string" || !threadIdPattern.test(id) ||
      typeof ref.projectId !== "string" || !ref.projectId) return;
  const prefix = "Continue from ";
  const header = prefix + "@thread:" + id;
  if (first.text !== header && !first.text.startsWith(header + "\n")) return;
  if (mention.start !== prefix.length || mention.end !== header.length) return;
  return { id, projectId: ref.projectId };
}

/** Only IDs and choices persist. A handoff reference alone may group a pair
 * in the sidebar. It is never authority to edit a native thread. */
export function createSwitchStore(bb: BbPluginApi, enabled: () => Promise<boolean>, automatic: () => Promise<boolean>,
  inheritLead?: (state:Switches,from:string,to:string,createdAt:number)=>Promise<void>) {
  async function get(): Promise<Switches> {
    const value = await bb.storage.kv.get<unknown>(KEY);
    return value == null ? EMPTY_SWITCHES : switchesSchema.parse(value);
  }

  let queue = Promise.resolve();
  const fresh = new Map<string, {key: string; until: number}>();
  function change(apply: (value: Switches) => Switches["links"] | undefined, request?: ReplaceRequest) {
    const task = queue.then(async () => {
      const old = await get();
      const links = apply(old);
      if (!links) return old;
      const next = switchesSchema.parse({ revision: old.revision + 1, links });
      const commit = () => bb.storage.kv.set(KEY, next);
      if (request) {
        const pair = await snapshot(request,old);
        if (request.mode === "automatic") {
          const pending = fresh.get(request.to);
          if (!pending || !matchesArrival(pair,request,pending) || !await automatic()) {
            throw new Error("Open Provider sessions to review this switch.");
          }
        } else if (preview(pair).key !== request.key) {
          throw new Error("The title or pin changed. Review the sessions again.");
        }
        await replaceSession(bb.sdk.threads,pair,commit);
        fresh.delete(request.to);
        if (inheritLead && pair.before.parentThreadId===null) {
          try { await inheritLead(next,request.from,request.to,pair.before.createdAt); }
          catch { /* The verified switch still stands. Use the visible session dates. */ }
        }
      } else await commit();
      // A notification failure cannot undo an already committed choice.
      try { bb.realtime.publish(SWITCH_CHANNEL, next); } catch { /* refreshed on reconnect */ }
      if (request || old.links.length===MAX_SWITCHES ||
          old.links.some((link,i)=>link.replaced && link.separate!==links[i]?.separate)) {
        try { bb.rpc.experimental_invalidate([PROJECT_LEADS_CHANNEL]); } catch { /* refreshed on reconnect */ }
      }
      return next;
    });
    queue = task.then(() => {}, () => {});
    return task;
  }
  async function snapshot(pair: Pair, state: Switches) {
    if (!eligible(pair,state) || !await enabled()) throw new Error("Review the latest grouped sessions.");
    return readPair(bb.sdk.threads,pair);
  }
  async function discover(threadId: string, initiallyBlank: boolean): Promise<"pending" | "other" | "linked"> {
    if (!await enabled() || !threadIdPattern.test(threadId)) return "other";
    const [entry] = await bb.sdk.threads.events.list({
      threadId, limit: 1, order: "asc", types: [requestType],
    });
    if (!entry) return "pending";
    if (entry.type !== requestType) return "other";
    const ref = openingReference(entry.data);
    if (!ref || ref.id === threadId) return "other";
    const pair = await bb.sdk.threads.list({ threadIds: [ref.id, threadId], limit: 2, archived: false });
    const a = pair.find(t => t.id === ref.id), b = pair.find(t => t.id === threadId);
    if (!a || !b || ref.projectId !== b.projectId || !sameLevel(a, b) || !a.environmentId ||
        a.environmentId !== b.environmentId || [a,b].some(t => t.visibility !== "visible" ||
        t.archivedAt !== null || t.deletedAt !== null)) return "other";
    if (!await enabled()) return "other";
    const state = await change(old => {
      if (old.links.some(l => l.to === threadId || l.from === ref.id && !l.separate)) return;
      // Only an unedited, just-created destination can match a successful
      // submission observed by a live picker. No replay on plugin reload.
      const age = Date.now() - b.createdAt;
      if (initiallyBlank && a.title?.trim() && b.pinnedAt === null && age >= 0 && age < 60_000) {
        if (fresh.size >= 64) fresh.delete(fresh.keys().next().value!);
        fresh.set(b.id,{key:preview({before:a,after:b}).key,until:b.createdAt+60_000});
      }
      return [...old.links, { from: ref.id, to: threadId, separate: false }].slice(-MAX_SWITCHES);
    });
    return state.links.some(l => l.to === threadId && l.from === ref.id && !l.separate) ? "linked" : "other";
  }

  // Only first turns in threads created while this plugin is loaded. Never
  // rescan history on boot, tab activation or every streaming update.
  const candidates = new Map<string, { busy: boolean; again: boolean; attempts: number; initiallyBlank: boolean }>();
  const inspect = async (id: string) => {
    const item = candidates.get(id);
    if (!item) return;
    if (item.busy) { item.again = true; return; }
    item.busy = true;
    try {
      do {
        item.again = false;
        item.attempts++;
        if (await discover(id,item.initiallyBlank) !== "pending") { candidates.delete(id); return; }
      } while (item.again && item.attempts < 3);
    } catch {
      // Best effort. Never interfere with a provider start or expose its input.
    } finally {
      item.busy = false;
      if (item.attempts >= 3) candidates.delete(id);
    }
  };
  if (bb.events && bb.sdk) {
    bb.events.on("thread.created", ({ thread: t }) => {
      if (t.originPluginId || t.sourceThreadId || t.originKind || t.lifecycleOwnerThreadId ||
          t.visibility !== "visible") return;
      candidates.set(t.id, { busy: false, again: false, attempts: 0, initiallyBlank: t.title === null && t.pinnedAt === null });
      if (candidates.size > 256) candidates.delete(candidates.keys().next().value!);
      if (t.status === "active") void inspect(t.id);
    });
    bb.events.on("thread.active", ({ thread }) => inspect(thread.id));
    bb.events.on("experimental_thread.events", ({thread}) => {
      if (thread.status !== "pending") return inspect(thread.id);
    });
  }
  return {
    get,
    preview: async (pair: Pair) => preview(await snapshot(pair,await get())),
    replace: (request: ReplaceRequest) => change(old => {
      if (!eligible(request,old)) throw new Error("Review the latest grouped sessions.");
      return old.links.map(l => l.from === request.from && l.to === request.to ? {...l,replaced:true} : l);
    },request),
    // Public checks only read the index. Only the new-thread lifecycle above
    // can inspect an opening request and create a link.
    check: async ({ threadId }: {threadId: string}) => ({
      linked: (await get()).links.some(link => !link.separate && link.to === threadId),
    }),
    protected: async ({ threadId }: {threadId: string}) => {
      const state = await get();
      const peers = new Set<string>();
      for (const link of state.links) {
        if (link.separate) continue;
        if (link.from === threadId) peers.add(link.to);
        if (link.to === threadId) peers.add(link.from);
      }
      if (!peers.size) return false;
      // A real native archive breaks a visual pair until it is restored.
      // An empty result, a hidden peer or an unavailable API proves nothing.
      try {
        const archived = await bb.sdk.threads.list({
          threadIds: [...peers], archived: true, limit: peers.size,
        });
        for (const row of archived) {
          if (row.visibility === "visible" && row.deletedAt === null &&
              typeof row.archivedAt === "number" && row.archivedAt > 0) peers.delete(row.id);
        }
        return peers.size > 0 || (await get()).revision !== state.revision;
      } catch {
        return true;
      }
    },
    set: ({from, to, separate}: Switches["links"][number]) => change(old => {
      const match = old.links.find(l => l.from === from && l.to === to);
      if (!match) throw new Error("The provider session changed. Reopen the thread.");
      if (match.separate === separate) return;
      fresh.delete(to);
      if (!separate && old.links.some(l => l !== match && l.from === from && !l.separate))
        throw new Error("The earlier chat already has a continuation.");
      return old.links.map(l => l === match ? { ...l, separate } : l);
    }),
  };
}
