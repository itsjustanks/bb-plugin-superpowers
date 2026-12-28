import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { readStored, writeStored, parseStringArray } from "@/lib/storage";

const EXPANDED = "superpowers/expanded-chats";
const FOLDED = "superpowers/closed-branches";

function useStoredIds(key: string) {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set(readStored(key, parseStringArray, [])));
  const toggle = (id: string) => {
    const next = new Set(ids);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    writeStored(key, JSON.stringify([...next]));
    setIds(next);
  };
  return [ids, toggle] as const;
}

const anchors = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>("[data-chat-anchor]")];
const idOf = (el: HTMLElement) => el.dataset.chatId ?? el.dataset.sidebarThreadId;

/** Bring a short preview into the host's scroll area on explicit expansion only.
 * Keeping the origin visible takes priority on a short or zoomed viewport. */
export function revealChildren(container: HTMLElement, scroller: HTMLElement, id: string, inset: number) {
  const rows = anchors(container);
  const index = rows.findIndex(r => idOf(r) === id);
  const origin = rows[index];
  if (!origin) return;
  const depth = Number(origin.dataset.chatDepth ?? 0);
  let last = origin;
  for (const next of rows.slice(index + 1, index + 4)) {
    if (Number(next.dataset.chatDepth ?? 0) <= depth) break;
    last = next;
  }
  if (last === origin) return;
  const bounds = scroller.getBoundingClientRect();
  const heading = origin.closest("ul")?.previousElementSibling;
  const header = heading instanceof HTMLElement && getComputedStyle(heading).position === "sticky" ? heading.offsetHeight : 0;
  const room = origin.getBoundingClientRect().top - bounds.top - inset - header - 4;
  const need = last.getBoundingClientRect().bottom - bounds.bottom + 6;
  const shift = Math.min(room, need);
  if (shift > 0) scroller.scrollTop += Math.ceil(shift);
}

export function useChatTree(scroller: HTMLElement, inset: number) {
  const treeRef = useRef<HTMLDivElement>(null);
  const [expanded, toggleRoot] = useStoredIds(EXPANDED);
  const [folded, toggleNested] = useStoredIds(FOLDED);
  const opening = useRef<string | null>(null);
  const toggleChat = (id: string) => {
    opening.current = expanded.has(id) ? null : id;
    toggleRoot(id);
  };
  const toggleBranch = (id: string) => {
    opening.current = folded.has(id) ? id : null;
    toggleNested(id);
  };
  useLayoutEffect(() => {
    const id = opening.current;
    opening.current = null;
    if (id && treeRef.current && scroller) revealChildren(treeRef.current, scroller, id, inset);
  }, [expanded, folded, scroller, inset]);

  function onTreeKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const row = event.target;
    if (!(row instanceof HTMLElement) || !row.matches("[data-chat-anchor], [data-channel-name]") ||
        event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-chat-anchor], [data-channel-name]")];
    const index = rows.indexOf(row);
    if (index < 0) return;
    event.preventDefault();
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      rows[index + (event.key === "ArrowUp" ? -1 : 1)]?.focus();
      return;
    }
    const channel = row.closest("[data-sp-channel]");
    if (channel && row.hasAttribute("data-channel-name")) {
      const disclosure = channel.querySelector<HTMLButtonElement>(".sp-channel-toggle, [data-channel-name][aria-expanded]");
      if (!disclosure) return;
      const right = event.key === "ArrowRight";
      if ((disclosure.getAttribute("aria-expanded") === "true") !== right) disclosure.click();
      else if (right) channel.querySelector<HTMLElement>("[data-chat-anchor]")?.focus();
      return;
    }
    const button = row.closest("[data-chat-row], .sp-child-row")?.querySelector<HTMLButtonElement>(".sp-disclosure");
    const right = event.key === "ArrowRight";
    if (button && (button.getAttribute("aria-expanded") === "true") !== right) button.click();
    else if (right && button && rows[index + 1]?.dataset.chatParent === idOf(row)) rows[index + 1]?.focus();
    else if (!right && row.dataset.chatParent) rows.find(el => idOf(el) === row.dataset.chatParent)?.focus();
    else if (!right) channel?.querySelector<HTMLElement>("[data-channel-name]")?.focus();
  }
  return { treeRef, expanded, folded, toggleChat, toggleBranch, onTreeKeyDown };
}
