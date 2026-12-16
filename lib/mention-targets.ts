import { experimental_readPromptMentionClipboard as readPill } from "@get-bb/plugin-sdk/app";
import { threadIdPattern } from "./provider-sessions";

const option = '[class~="@container/mention-menu"] button[type="button"][title]';
const pill = '.prompt-mention-pill[data-prompt-mention="true"]';
const message = 'a.prompt-mention-pill[href*="/threads/"][href*="#msg="]';
const targets = [option, pill, message].join(",");
const link = /^\/(?:projects\/[^/?#]+\/)?threads\/(thr_[\w-]{1,128})#msg=\d+$/;

// BB 0.52 gives only its exclusive composer the suggestion hook. Its stock
// thread row uses the suggestion key ["thread", id] on the component two
// levels above the button. Read that key only, never props, text or handlers.
// If either the renderer or key format changes, leave the option alone.
function suggestionId(button: HTMLElement) {
  const owner = button.closest("[data-bb-plugin]");
  if (owner && owner.getAttribute("data-bb-plugin") !== "bb--composer") return;
  const field = Object.keys(button).find((name) => name.startsWith("__reactFiber$"));
  if (!field) return;
  type Row = { return?: { return?: { key?: unknown } } };
  const node = Object.getOwnPropertyDescriptor(button, field)?.value as Row | undefined;
  const key = node?.return?.return?.key;
  if (typeof key === "string") return /^\["thread","(thr_[\w-]{1,128})"\]$/.exec(key)?.[1];
}

export function mentionId(element: HTMLElement): string | undefined {
  if (element.matches(option)) return suggestionId(element);
  if (element.matches(pill)) {
    const mention = readPill(element)?.mention;
    if (mention?.kind === "thread" && threadIdPattern.test(mention.threadId)) return mention.threadId;
    return;
  }
  // BB renders references to an individual message as a link without a pill resource.
  if (element.matches(message)) return link.exec(element.getAttribute("href") ?? "")?.[1];
}

export type MentionTargets = Map<string, HTMLElement[]>;

// Scan once, then inspect only newly mounted subtrees or changed mention
// attributes. Defer history until it appears, then retain each badge until
// BB unmounts the row. Hiding it on scroll can rewrap text under the reader.
export function observeMentions(notify: (value: MentionTargets) => void) {
  const tracked = new Map<HTMLElement, string>();
  const visible = new Set<HTMLElement>();
  let stopped = false;
  function report() {
    const groups: MentionTargets = new Map();
    for (const el of visible) {
      const id = tracked.get(el);
      if (!id) continue;
      const group = groups.get(id);
      if (group) group.push(el);
      else groups.set(id, [el]);
    }
    notify(groups);
  }
  const viewport =
    typeof IntersectionObserver === "undefined"
      ? undefined
      : new IntersectionObserver(
          (entries) => {
            if (stopped) return;
            let changed = false;
            for (const { target, isIntersecting } of entries) {
              if (
                !isIntersecting ||
                !(target instanceof HTMLElement) ||
                !tracked.has(target) ||
                visible.has(target)
              )
                continue;
              viewport?.unobserve(target);
              visible.add(target);
              changed = true;
            }
            if (changed) report();
          },
          { rootMargin: "128px" },
        );

  function refresh(elements: Set<HTMLElement>) {
    let changed = false;
    for (const el of elements) {
      const id = el.isConnected ? mentionId(el) : undefined;
      if (tracked.get(el) === id) continue;
      if (!id) {
        viewport?.unobserve(el);
        tracked.delete(el);
        if (visible.delete(el)) changed = true;
      } else {
        tracked.set(el, id);
        if (viewport && !visible.has(el) && !el.matches(option) && !el.closest("[data-promptbox]"))
          viewport.observe(el);
        else visible.add(el);
        if (visible.has(el)) changed = true;
      }
    }
    if (changed) report();
  }
  const changes = new MutationObserver((records) => {
    const elements = new Set<HTMLElement>();
    let removed = false;
    for (const record of records) {
      if (record.type === "attributes") {
        const { target } = record;
        if (target instanceof HTMLElement && (tracked.has(target) || target.matches(targets))) elements.add(target);
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches(targets)) elements.add(node);
        if (node.childElementCount)
          for (const child of node.querySelectorAll<HTMLElement>(targets)) elements.add(child);
      }
      if (record.removedNodes.length) removed = true;
    }
    if (removed) for (const el of tracked.keys()) if (!el.isConnected) elements.add(el);
    refresh(elements);
  });
  changes.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: [
      "data-prompt-mention-resource",
      "data-prompt-mention-serialized-text",
      "data-prompt-mention",
      "href",
    ],
  });
  refresh(new Set(document.querySelectorAll<HTMLElement>(targets)));
  return () => {
    stopped = true;
    changes.disconnect();
    viewport?.disconnect();
    visible.clear();
    tracked.clear();
  };
}
