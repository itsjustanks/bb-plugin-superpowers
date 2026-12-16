import { createHash } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import {
  providerLabel,
  sameLevel,
  type Pair,
  type Replacement,
  type ReplaceRequest,
  type Switches,
} from "./provider-sessions";

type Threads = BbPluginApi["sdk"]["threads"];
type Row = Awaited<ReturnType<Threads["list"]>>[number];
type Position = { previousThreadId: string | null; nextThreadId: string | null };
type Snapshot = { before: Row; after: Row };
const stale = "The provider sessions changed. Review them again.";

export function eligible(link: Pair, state: Switches) {
  return (
    state.links.some((s) => s.from === link.from && s.to === link.to && !s.separate && !s.replaced) &&
    !state.links.some((s) => !s.separate && s.from === link.to)
  );
}

export async function readPair(threads: Threads, { from, to }: Pair): Promise<Snapshot> {
  const rows = await threads.list({ threadIds: [from, to], archived: false, limit: 2 });
  const before = rows.find((t) => t.id === from),
    after = rows.find((t) => t.id === to);
  if (
    !before ||
    !after ||
    !sameLevel(before, after) ||
    !before.environmentId ||
    before.environmentId !== after.environmentId ||
    [before, after].some((t) => t.visibility !== "visible" || t.archivedAt !== null || t.deletedAt !== null)
  ) {
    throw new Error(stale);
  }
  return { before, after };
}

const pinned = (row: Row) => row.pinnedAt != null;
function signature(t: Row) {
  // A running agent changes updatedAt even when the user's choices have not changed.
  return [
    t.id,
    t.createdAt,
    t.providerId,
    t.projectId,
    t.environmentId,
    t.parentThreadId,
    t.title,
    t.pinnedAt,
    t.pinSortKey,
  ];
}
function matches(a: Row, b: Row) {
  return JSON.stringify(signature(a)) === JSON.stringify(signature(b));
}

export function preview({ before, after }: Snapshot): Replacement {
  const title = before.title?.trim();
  // Never promote a prompt-based fallback into a permanent title.
  if (!title) throw new Error("Give the earlier session a title first.");
  const suffix = " · " + providerLabel(before.providerId).slice(0, 64);
  const stem = title
    .slice(0, 200 - suffix.length)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd();
  const earlierTitle = title.endsWith(suffix) ? title : stem + suffix;
  return {
    key: createHash("sha256")
      .update(JSON.stringify([signature(before), signature(after)]))
      .digest("hex"),
    title,
    earlierTitle,
    currentTitle: after.title,
    pinned: pinned(before),
    currentPinned: pinned(after),
  };
}

/** BB starts naming an untitled chat while dispatching its first message.
 * Accept one first name seen on entry. A later edit, pin, or stale choice
 * requires a new, explicit preview. Manual previews always use the full key. */
export function matchesArrival(
  pair: Snapshot,
  request: Extract<ReplaceRequest, { mode: "automatic" }>,
  initial: { key: string; until: number },
) {
  const { after } = pair;
  const now = Date.now();
  if (initial.until <= now || after.providerId !== request.providerId || after.title !== request.arrivalTitle)
    return false;
  if (after.title === null) return preview(pair).key === initial.key;
  if (now - after.createdAt >= 6_000) return false;
  return (
    preview(pair).key === initial.key ||
    preview({ before: pair.before, after: { ...after, title: null } }).key === initial.key
  );
}

// The order API takes the two *global* neighbours, not the neighbours of a
// filtered folder. A pinned child of a pinned parent is not an orderable root.
async function readPins(threads: Threads, retry = true): Promise<Map<string, Row>> {
  const ordered = new Map<string, Row>();
  const seen = new Set<string>();
  const limit = 200;
  for (let offset = 0; ; offset += limit) {
    if (offset >= 10000) throw new Error("Could not verify pin order.");
    const page = await threads.list({ archived: false, limit, offset });
    for (const row of page) {
      // An insertion between offset pages can repeat the boundary row.
      // Discard the entire scan once, never splice together two orders.
      if (seen.has(row.id)) {
        if (retry) return readPins(threads, false);
        throw new Error(stale);
      }
      seen.add(row.id);
      if (pinned(row) && row.archivedAt === null && row.deletedAt === null && row.visibility === "visible") {
        if (row.pinSortKey == null) throw new Error(stale);
        ordered.set(row.id, row);
      }
    }
    if (page.length < limit) break;
  }
  return ordered;
}

async function pinPositions(threads: Threads, { before, after }: Snapshot) {
  const ordered = await readPins(threads);
  for (const row of [before, after]) {
    if (pinned(row) !== ordered.has(row.id) || (pinned(row) && !matches(ordered.get(row.id)!, row)))
      throw new Error(stale);
  }
  if (before.parentThreadId && ordered.has(before.parentThreadId)) return {};
  const ids = [...ordered.values()]
    .filter((t) => !t.parentThreadId || !ordered.has(t.parentThreadId))
    .sort((a, b) => (a.pinSortKey! < b.pinSortKey! ? -1 : a.pinSortKey! > b.pinSortKey! ? 1 : 0))
    .map((t) => t.id);
  function at(list: string[], id: string): Position | undefined {
    const i = list.indexOf(id);
    return i === -1 ? undefined : { previousThreadId: list[i - 1] ?? null, nextThreadId: list[i + 1] ?? null };
  }
  const withoutNew = ids.filter((id) => id !== after.id);
  const source = at(withoutNew, before.id);
  const destination = at(ids, after.id);
  const move =
    source && destination?.previousThreadId !== before.id && destination?.nextThreadId !== before.id
      ? { previousThreadId: before.id, nextThreadId: source.nextThreadId }
      : undefined;
  return { source, destination, move };
}

/** The SDK has no multi-row transaction. Acquire the new pin before releasing
 * the old one and compensate only while the affected metadata still matches. */
export async function replaceSession(threads: Threads, initial: Snapshot, commit: () => Promise<void>) {
  const pair = { from: initial.before.id, to: initial.after.id };
  const plan = preview(initial);
  const order = plan.pinned || plan.currentPinned ? await pinPositions(threads, initial) : {};
  const undo: Array<() => Promise<void>> = [];
  const expected = { ...initial };
  async function check() {
    const now = await readPair(threads, pair);
    if (!matches(now.before, expected.before) || !matches(now.after, expected.after)) throw new Error(stale);
  }
  type Side = keyof Snapshot;
  async function change(
    side: Side,
    field: "title" | "pin",
    write: (threadId: string) => Promise<Awaited<ReturnType<Threads["update"]>> | Row[]>,
    restore: (threadId: string) => Promise<unknown>,
    valid: (r: Row) => boolean,
  ) {
    const previous = expected[side],
      id = previous.id;
    const merge = (base: Row, result: Row) =>
      field === "title"
        ? { ...base, title: result.title }
        : { ...base, pinnedAt: result.pinnedAt, pinSortKey: result.pinSortKey };
    await check();
    const ack = await write(id);
    const acknowledged = (row: Row) => {
      if (!valid(row)) return false;
      if (Array.isArray(ack))
        return ack.some((t) => t.id === id && t.pinnedAt === row.pinnedAt && t.pinSortKey === row.pinSortKey);
      return ack.id === id && (field === "title" ? ack.title === row.title : ack.pinnedAt === row.pinnedAt);
    };
    // Register before the first read-back. If that read fails, a fresh read
    // must match the exact field acknowledged by BB before we can undo it.
    let readBack = false;
    undo.push(async () => {
      const live = (await readPair(threads, pair))[side];
      if (readBack ? !matches(live, merge(live, expected[side])) : !acknowledged(live)) throw new Error(stale);
      await restore(id);
      expected[side] = merge(expected[side], (await readPair(threads, pair))[side]);
    });
    const saved = (await readPair(threads, pair))[side];
    if (!acknowledged(saved)) throw new Error(stale);
    expected[side] = merge(previous, saved);
    readBack = true;
    if (!matches(expected[side], saved)) throw new Error(stale);
  }
  const move = (threadId: string, position: Position) => threads.reorderPinned({ threadId, ...position });
  async function setPin(side: Side, value: boolean, position?: Position) {
    if (pinned(expected[side]) === value) return;
    await change(
      side,
      "pin",
      (id) => (value ? threads.pin({ threadId: id }) : threads.unpin({ threadId: id })),
      async (id) => {
        if (value) await threads.unpin({ threadId: id });
        else {
          await threads.pin({ threadId: id });
          if (position) await move(id, position);
        }
      },
      (t) => pinned(t) === value,
    );
  }
  async function rename(side: Side, title: string) {
    const old = expected[side].title;
    if (old === title) return;
    await change(
      side,
      "title",
      (threadId) => threads.update({ threadId, title }),
      (threadId) => threads.update({ threadId, title: old }),
      (t) => t.title === title,
    );
  }
  try {
    await rename("after", plan.title);
    await setPin("after", plan.pinned, order.destination);
    const destination = order.move;
    if (destination) {
      await change(
        "after",
        "pin",
        (id) => move(id, destination),
        async (id) => {
          if (order.destination) await move(id, order.destination);
        },
        pinned,
      );
      // The host may return an unchanged list. Verify adjacency before
      // releasing the old pin, including when other pins moved meanwhile.
      if ((await pinPositions(threads, expected)).move) throw new Error(stale);
    }
    await rename("before", plan.earlierTitle);
    await setPin("before", false, order.source);
    await check();
    await commit();
  } catch (error) {
    for (const restore of undo.reverse()) {
      try {
        await restore();
      } catch {
        /* Never overwrite a later human edit. */
      }
    }
    throw error;
  }
}
