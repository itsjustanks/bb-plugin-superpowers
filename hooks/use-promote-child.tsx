import { useEffect, useRef, useState, type PointerEvent as ReactPointer } from "react";
import { createPortal } from "react-dom";
import { useSdk, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { useT } from "@/components/chat-context";
import { Icon } from "@/components/ui/icon";
import { sessionOf } from "@/lib/provider-sessions";

const holdMs = 300;
const slop = 7;
const changing = new Set<string>();

type Lift = { left: number; top: number; width: number; x: number; y: number; over: boolean };

function placement(row: HTMLElement, x: number, y: number) {
  const right = (row.closest(".superpowers") ?? row).getBoundingClientRect().right;
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const width = Math.min(Math.max(206, rem * 13), window.innerWidth - 20);
  const left = Math.max(10, Math.min(right + 10, window.innerWidth - width - 10));
  // On phones the drawer can fill the screen. Keep the initial touch clear
  // of the target so releasing a long press alone can never detach a chat.
  const fitsBeside = left >= right;
  const offset = fitsBeside && x < left - 12 ? -40 : y > window.innerHeight / 2 ? -158 : 48;
  const top = Math.max(10, Math.min(y + offset, window.innerHeight - Math.max(122, rem * 6)));
  return { left, top, width, x, y, over: false };
}

// Block only the release click belonging to this drag. Keyboard activation
// and a click elsewhere, including on another pane, keep working.
function ignoreDropClick(x: number, y: number) {
  const done = () => {
    window.removeEventListener("click", guard, true);
    window.removeEventListener("pointerdown", done, true);
    window.clearTimeout(timeout);
  };
  function guard(e: MouseEvent) {
    if (e.detail === 0 || Math.hypot(e.clientX - x, e.clientY - y) > 10) return;
    e.preventDefault();
    e.stopPropagation();
    done();
  }
  const timeout = window.setTimeout(done, 400);
  window.addEventListener("click", guard, true);
  window.addEventListener("pointerdown", done, true);
}

export function usePromoteChild(thread: PluginSidebarThread, parentId: string, renaming: boolean) {
  const sdk = useSdk();
  const t = useT();
  const [lift, show] = useState<Lift | null>(null);
  const drop = useRef<HTMLDivElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  const allowed = !renaming && thread.parentThreadId === parentId && !thread.lifecycleOwnerThreadId &&
    !thread.isHidden && !thread.isArchived && !sessionOf(thread);
  const id = thread.id;
  const projectId = thread.projectId;
  useEffect(() => () => cancel.current?.(), [id, projectId, parentId, allowed]);

  async function changeParent(undo = false) {
    if (!allowed || changing.has(id)) return;
    changing.add(id);
    try {
      if (undo) {
        const parent = await sdk.threads.get({ threadId: parentId });
        if (parent.id !== parentId || parent.projectId !== projectId || parent.visibility !== "visible" ||
            parent.archivedAt !== null || parent.deletedAt !== null) throw new Error();
      }
      const current = await sdk.threads.get({ threadId: id });
      if (current.id !== id || current.projectId !== projectId || current.visibility !== "visible" ||
          current.archivedAt !== null || current.deletedAt !== null || current.lifecycleOwnerThreadId ||
          current.parentThreadId !== (undo ? null : parentId)) throw new Error();
      const parentThreadId = undo ? parentId : null;
      const result = await sdk.threads.update({ threadId: id, parentThreadId });
      if (result.id !== id || result.parentThreadId !== parentThreadId) throw new Error();
      if (!undo) toast.success(t("toast.detached"), {
        action: { label: t("toast.undo"), onClick: () => void changeParent(true) },
      });
    } catch {
      toast.error(t(undo ? "toast.restoreParentFailed" : "toast.detachFailed"));
    } finally {
      changing.delete(id);
    }
  }

  function start(e: ReactPointer<HTMLElement>, handle = false) {
    if (!allowed || changing.has(id) || cancel.current || e.button !== 0 || e.isPrimary === false ||
        e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    const { pointerId, clientX: x, clientY: y, currentTarget: row } = e;
    let active: Lift | null = null;
    let moved = false;
    function begin() {
      if (!row.isConnected || document.hidden) return finish();
      active = placement(row, x, y);
      show(active);
    }
    // The dedicated grip belongs only to us. A fast drag on the title
    // still belongs to BB (split pane or mention), unless held first.
    const timer = handle ? undefined : window.setTimeout(begin, holdMs);
    function finish() {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", finish, true);
      window.removeEventListener("touchmove", touchMove, true);
      window.removeEventListener("pointerdown", finish, true);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", finish);
      window.removeEventListener("resize", finish);
      window.removeEventListener("scroll", scroll, true);
      document.removeEventListener("visibilitychange", finish);
      row.removeEventListener("contextmenu", context, true);
      cancel.current = null;
      if (active) show(null);
    }
    function touchMove(event: TouchEvent) {
      // Before the hold the sidebar must scroll normally. After the lift,
      // preserve the drag even if the phone target has to sit above the row.
      if (event.touches.length !== 1) return finish();
      if (active && event.cancelable) event.preventDefault();
    }
    function context(event: MouseEvent) {
      if ((active && moved) || handle) {
        event.preventDefault();
        event.stopPropagation();
      } else finish();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") finish();
    }
    function scroll(event: Event) {
      // A streaming chat can auto-scroll while its sidebar stays still.
      const scroller = event.target;
      if (scroller === window || (scroller instanceof Node && scroller.contains(row))) finish();
    }
    function over(p: PointerEvent) {
      const r = drop.current?.getBoundingClientRect();
      return moved && !!r && p.clientX >= r.left && p.clientX <= r.right &&
        p.clientY >= r.top && p.clientY <= r.bottom;
    }
    function move(p: PointerEvent) {
      if (pointerId !== p.pointerId) return;
      const distance = Math.hypot(p.clientX - x, p.clientY - y);
      if (handle && !active && distance > slop) begin();
      if (!active) {
        if (!handle && distance > slop) finish();
        return;
      }
      // A quick drag belongs to BB. Once lifted, don't let this pointer
      // engage BB's split/mention target. Leave pointerup alone for cleanup.
      p.stopPropagation();
      if (p.cancelable) p.preventDefault();
      if (distance >= 20) moved = true;
      show({ ...active, x: p.clientX, y: p.clientY, over: over(p) });
    }
    function release(p: PointerEvent) {
      if (pointerId !== p.pointerId) return;
      const commit = active && row.isConnected && p.button === 0 &&
        !p.altKey && !p.ctrlKey && !p.metaKey && !p.shiftKey && over(p);
      if (active && (moved || handle)) ignoreDropClick(p.clientX, p.clientY);
      finish();
      if (commit) void changeParent();
    }
    cancel.current = finish;
    window.addEventListener("pointermove", move, { capture: true, passive: false });
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", finish, true);
    if (e.pointerType === "touch") window.addEventListener("touchmove", touchMove, { capture: true, passive: false });
    window.addEventListener("pointerdown", finish, true);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", finish);
    window.addEventListener("resize", finish);
    window.addEventListener("scroll", scroll, true);
    document.addEventListener("visibilitychange", finish);
    row.addEventListener("contextmenu", context, true);
  }

  const overlay = lift && createPortal(
    <>
      <div className="sp-promote-drop" ref={drop} role="status" data-over={lift.over || undefined}
        style={{ left: lift.left, top: lift.top, width: lift.width }}>
        <Icon name="Unlink" className="size-4" />
        <strong>{t(lift.over ? "row.dropChild" : "row.liftChild")}</strong>
        <bdi>{thread.displayTitle}</bdi>
      </div>
      {!lift.over && <div aria-hidden className="sp-promote-ghost"
        style={{ left: Math.max(8, Math.min(lift.x + 10, window.innerWidth - 198)), top: Math.max(8, lift.y - 50) }}>
        {thread.displayTitle}
      </div>}
    </>,
    document.body
  );
  return { allowed, start, promote: () => changeParent(), overlay };
}
