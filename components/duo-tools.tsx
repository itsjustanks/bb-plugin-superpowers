import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  experimental_PanelTabIcon as PanelTabIcon,
  experimental_useAppPanel as useAppPanel,
  experimental_useConversationOutline as useOutline,
  experimental_usePanelTabs as usePanelTabs,
  experimental_useTimelineViewport as useViewport,
  useBbNavigate, useComposer,
} from "@get-bb/plugin-sdk/app";
import { useTouchLayout } from "@/hooks/use-touch-layout";
import { usePickerNavigation } from "@/hooks/use-picker-navigation";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { useChatTools } from "./device-settings";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";

import { ActionGrid, ExtraAction, type Tool as View } from "./chat-actions";
import { BrowserWatch } from "./browser-desk";
import type { BrowserSession, SessionTarget } from "@/lib/browser-routes";
import type { DraftOwner } from "@/lib/composer-action";

const batch = 30;

// Keep measurements scoped to the owning app composer. BB can request
// "narrow" and change the real layout with a container query, leaving the
// collapsed attribute in place even when the editor spans the full width.
function watchPlacement(shell: HTMLElement, desktop: boolean, place: (node: HTMLElement | null) => void) {
  let measured: HTMLElement | null = null;
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refresh);
  function refresh() {
    const form = shell.querySelectorAll<HTMLElement>(
      ':scope > [data-follow-up-composer-anchor] [data-bb-plugin="bb--composer"] form[data-promptbox]',
    );
    const box = form.length === 1 ? form[0] : null;
    const rows = box?.querySelectorAll<HTMLElement>("[data-promptbox-action-row]");
    const row = rows?.length === 1 ? rows[0] : null;
    if (!box || !row || shell.dataset.appComposerRole !== "primary" ||
        box.closest("[data-app-composer]") !== shell || box.matches("[data-promptbox-voice-active]") ||
        box.closest("[hidden]")) {
      resize?.disconnect();
      measured = null;
      place(null);
      return;
    }
    const model = row.querySelector<HTMLElement>(":scope > [data-promptbox-expanded-only][data-promptbox-standard-actions]");
    if (model !== measured) {
      resize?.disconnect();
      if (model) resize?.observe(model);
      measured = model;
    }
    // Keep desktop split panes and the draft field untouched when BB has
    // no room alongside the model and effort controls.
    if (desktop) {
      const room = Math.max(300, 18 * (parseFloat(getComputedStyle(shell).fontSize) || 16));
      place(model && !box.hasAttribute("data-promptbox-compact") && model.clientWidth >= room ? model : null);
      return;
    }
    if (box.hasAttribute("data-promptbox-compact") || (box.hasAttribute("data-promptbox-collapsed") &&
        (!model || getComputedStyle(model).display === "none"))) {
      place(row);
      return;
    }
    // Reserve the model name and effort. Reuse the editor's trailing gutter
    // only when BB has no collapse, attachment or shortcut controls there.
    if (model && model.clientWidth && model.clientWidth < Math.max(240, 15 * parseFloat(getComputedStyle(shell).fontSize))) {
      const field = box.querySelector<HTMLElement>("[data-promptbox-input-region]");
      if (field?.querySelector(":scope > [data-promptbox-editor-scroll]") &&
          !field.querySelector(":scope > :not([data-promptbox-editor-scroll], [data-sp-tools-root], [data-promptbox-expanded-only]:empty)")) {
        place(field);
        return;
      }
    }
    place(model);
  }
  refresh();
  // Ignore draft text and rich text decoration updates. The observer also
  // covers replacement of the renderer or a transition into recording.
  const observer = new MutationObserver(records => {
    if (records.some(r => !(r.target instanceof Element &&
        r.target.closest("[data-promptbox-editor-scroll], [data-sp-tools-root]")))) refresh();
  });
  observer.observe(shell, { childList: true, subtree: true,
    attributeFilter: ["hidden", "data-app-composer-role", "data-promptbox-compact",
      "data-promptbox-collapsed", "data-promptbox-voice-active"] });
  return () => { observer.disconnect(); resize?.disconnect(); };
}

export function DuoTools() {
  const touch = useTouchLayout();
  const enabled = useChatTools(touch);
  return enabled ? <BoundTools desktop={!touch} /> : null;
}

function BoundTools({ desktop }: { desktop: boolean }) {
  const composer = useComposer();
  const { scope, key } = composer;
  if (scope.kind !== "thread") return null;
  const owner = { ...scope, key };
  return <Tools key={JSON.stringify([key, scope.threadId, scope.projectId, scope.environmentId])}
    owner={owner} desktop={desktop} />;
}

function Tools({ owner, desktop }: { owner: DraftOwner; desktop: boolean }) {
  const marker = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const monitorClose = useRef<HTMLButtonElement>(null);
  const buttons = useRef<HTMLSpanElement>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [monitor, watch] = useState<SessionTarget>();
  const { "data-bb-portaled-overlay": _overlay, ...scope } = usePortalScopeProps();

  useLayoutEffect(() => {
    const shell = marker.current?.closest<HTMLElement>("[data-app-composer]");
    if (!shell || typeof MutationObserver === "undefined") return;
    return watchPlacement(shell, desktop, next => {
      setTarget(next);
      if (!next) setView(null);
    });
  }, [desktop]);

  const restore = () => {
    const root = buttons.current;
    if (!trigger.current || !root || document.activeElement !== document.body || document.hidden) return;
    // A keyboard user opening a session goes straight to its monitor.
    // On dismissal, wait for the portal to unmount before restoring focus.
    if (monitorClose.current) {
      monitorClose.current.focus({ preventScroll: true });
      return;
    }
    if (root.closest('[inert], [aria-hidden="true"]')) return;
    // The keyboard can close while browsing and BB can collapse the composer.
    const prior = trigger.current;
    const button = prior.isConnected && prior.getClientRects().length ? prior :
      [...root.querySelectorAll("button")].find(b => b.getClientRects().length);
    button?.focus({ preventScroll: true });
  };
  const close = () => {
    setView(null);
    window.requestAnimationFrame(restore);
  };
  function shortcut() {
    return <button type="button" data-tool="tools" title="Chat tools" aria-label="Chat tools" aria-haspopup="dialog"
      // BB checks for an expanded menu before collapsing a blurred editor.
      // A dialog has its own focus and doesn't need aria-expanded. Touch
      // leaves the caret alone until the sheet takes focus.
      onPointerDown={e => { if (e.button === 0) e.preventDefault(); }}
      onClick={e => {
        trigger.current = e.detail === 0 ? e.currentTarget : null;
        setView(desktop ? "messages" : "tools");
      }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/>
        <rect x="3" y="14" width="7" height="7" rx="2"/><path d="M14 17.5h7m-3.5-3.5v7"/>
      </svg>
    </button>;
  }
  return <>
    <span hidden ref={marker} />
    {target && createPortal(
      <span {...scope} data-sp-tools-root="" style={{ flex: "none", order: 99 }}>
        <span ref={buttons} className="sp-duo-tools" data-desktop={desktop || undefined}>
          {shortcut()}
        </span>
      </span>, target)}
    {target && monitor && !view && createPortal(<div {...scope}>
      <BrowserWatch key={monitor.session.id} target={monitor} closeRef={monitorClose}
        close={() => {watch(undefined);window.requestAnimationFrame(restore);}} />
    </div>,document.body)}
    {target && view && <ToolsDialog owner={owner} view={view} change={setView} desktop={desktop}
      watch={session => {
        const {projectId,threadId,environmentId} = owner;
        watch({projectId,threadId,environmentId,session});
        close();
      }}
      dismiss={close} leave={() => { trigger.current = null; setView(null); }} restore={restore} />}
  </>;
}

function ToolsDialog({ owner, view, change, dismiss, leave, restore, desktop, watch }: {
  watch:(session:BrowserSession)=>void;
  desktop: boolean;
  owner: DraftOwner; view: View; change: (next: View) => void;
  dismiss: () => void; leave: () => void; restore: () => void;
}) {
  const tabs = usePanelTabs();
  const dialog = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [voice, updateVoice] = useState("");
  const from = useRef<View>("tools");
  const extra = view !== "tools" && view !== "messages" && view !== "tabs";
  const choose = (next: View) => {
    if (view === next) return;
    from.current = view;
    setQuery("");
    change(next);
  };
  useLayoutEffect(() => {
    const root = dialog.current;
    if (!root) return;
    const focus = extra ? '[data-return-tools]' : view === "tools" ?
      '[data-action="' + from.current + '"]' : view === "messages" && desktop ?
      'input[type="search"]' : '[aria-pressed="true"]';
    root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }, [desktop, extra, view]);
  return <Dialog open onOpenChange={open => { if (!open) dismiss(); }}>
    <DialogContent ref={dialog} hideCloseButton className="sp-children-dialog sp-duo-dialog gap-0 p-0"
      data-desktop={desktop || undefined}
      onOpenAutoFocus={event => {
        const start = dialog.current?.querySelector<HTMLElement>(desktop && view === "messages"
          ? 'input[type="search"]' : '[aria-pressed="true"]');
        if (start) { event.preventDefault(); start.focus({preventScroll:true}); }
      }}
      onEscapeKeyDown={e => {
        if (e.isComposing) { e.preventDefault(); return; }
        // Let the focused task review close first, keeping Chat tools open.
        if (e.target instanceof Element && e.target.closest(".sp-step-title[data-review], .sp-output-edit")) {
          e.preventDefault(); return;
        }
        if (query) { e.preventDefault(); setQuery(""); }
        else if (extra) { e.preventDefault(); choose("tools"); }
      }} onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restore}>
      <button type="button" className="sp-duo-dismiss" aria-label="Close chat tools" onClick={dismiss}>
        <Icon name="X" className="size-4" />
      </button>
      <DialogHeader className="sp-duo-title">
        <DialogTitle>Chat tools</DialogTitle>
        <DialogDescription className="sr-only">Find messages and files, switch panel tabs or add to this draft.</DialogDescription>
      </DialogHeader>
      <div className="sp-duo-segments" role="group" aria-label="Chat tools">
        <button type="button" aria-pressed={view === "tools" || extra} onClick={() => choose("tools")}>Tools</button>
        <button type="button" aria-pressed={view === "messages"} onClick={() => choose("messages")}>Messages</button>
        <button type="button" aria-pressed={view === "tabs"} onClick={() => choose("tabs")}>
          <span className="sp-panel-name">Panel tabs</span><span className="sp-panel-short" aria-hidden>Tabs</span>
          {tabs.tabs.length > 0 && <span className="sp-panel-count">{tabs.tabs.length}</span>}
        </button>
      </div>
      {view === "tabs" ? <Tabs state={tabs} leave={leave} /> :
        view === "messages" ? <Messages threadId={owner.threadId} query={query} search={setQuery} leave={leave} /> :
        view === "tools" ? <ActionGrid choose={choose} /> :
        <ExtraAction key={view} owner={owner} action={view} query={query} search={setQuery} change={choose}
          leave={leave} voice={voice} updateVoice={updateVoice} watch={watch} />}
    </DialogContent>
  </Dialog>;
}

function Tabs({ state, leave }: { state: ReturnType<typeof usePanelTabs>; leave: () => void }) {
  const panel = useAppPanel();
  const [notice, setNotice] = useState("");
  return <>
    <nav className="sp-duo-items" aria-label="Open panel tabs">
      {!state.tabs.length && <p role="status">No tabs yet. Use the right panel in the chat header to open one.</p>}
      {state.tabs.map(tab => {
        const selected = state.selectedKey === tab.key;
        return <button type="button" key={tab.key} aria-current={selected || undefined} onClick={() => {
          if (panel.selectTab(tab.key)) leave();
          else setNotice("This tab is no longer available.");
        }}>
          <span className="sp-duo-icon" aria-hidden="true"><PanelTabIcon tabKey={tab.key} /></span>
          <span className="sp-duo-label"><span>{tab.title}</span>{tab.status && <small>{tab.status}</small>}</span>
          {selected && <Icon name="Check" className="size-4 shrink-0" />}
        </button>;
      })}
      {notice && <p role="status">{notice}</p>}
    </nav>
    {state.open && <button type="button" className="sp-duo-hide" onClick={() => {
      // close() collapses the panel and keeps terminals and Side Chats alive.
      if (panel.close()) leave();
      else setNotice("This panel is no longer available.");
    }}>Hide right panel</button>}
  </>;
}

function Messages({ threadId, query, search, leave }: {
  threadId: string; query: string; search: (value: string) => void; leave: () => void;
}) {
  // Only mounted by an explicit tap. Use BB's brief outline entries, never
  // load conversation bodies, subscribe in the background or save previews.
  const prompts = useOutline(threadId, "user");
  const replies = useOutline(threadId, "assistant");
  const viewport = useViewport();
  const navigate = useBbNavigate();
  const [limit, setLimit] = useState(batch);
  const needle = query.trim().toLocaleLowerCase();
  // Both arrays are already in timeline order. Walk from their tails,
  // stopping at one extra match instead of sorting a long chat on each delta.
  const rows: (typeof prompts.items)[number][] = [];
  let u = prompts.items.length, a = replies.items.length;
  while ((u || a) && rows.length <= limit) {
    const next = !a || (u > 0 && prompts.items[u - 1]!.messageSeq > replies.items[a - 1]!.messageSeq)
      ? prompts.items[--u]! : replies.items[--a]!;
    if (!needle || next.preview.toLocaleLowerCase().includes(needle)) rows.push(next);
  }
  const loaded = prompts.status === "ready" && replies.status === "ready";
  const failed = prompts.status === "error" || replies.status === "error";
  const go = (seq: number) => {
    leave();
    navigate.toThread(threadId, { messageSeq: seq });
  };
  const picker = usePickerNavigation<HTMLElement>("button", query, value => {
    setLimit(batch); search(value);
  }, () => { if (rows[0]) go(rows[0].messageSeq); });
  return <>
    <div className="sp-child-find">
      <Input type="search" aria-label="Find a message preview" placeholder="Find in message previews"
        ref={picker.input} value={query} onChange={e => picker.search(e.target.value)} onKeyDown={picker.inputKey} />
    </div>
    <nav ref={picker.list} onKeyDown={picker.listKey} className="sp-duo-items" aria-label="Messages, newest first">
      {failed && <p role="status">Some message previews are unavailable.</p>}
      {!loaded && !failed && <p role="status">Loading message previews…</p>}
      {loaded && !rows.length && <p role="status">{needle ? "No matching previews." : "No messages yet."}</p>}
      {rows.slice(0, limit).map(item => {
        const here = !!viewport?.visibleMessageIds.includes(item.id);
        const role = item.role === "assistant" ? "Assistant" : item.senderThreadId ? "Thread" : "You";
        const summary = item.attachmentSummary;
        const title = item.preview || (summary && summary.imageCount + summary.fileCount > 0 ? "Attachment" : "Message");
        return <button type="button" key={item.id} onClick={() => go(item.messageSeq)}>
          <span className="sp-duo-label"><small>{role}{here && <strong>In view</strong>}</small>
            <span>{title}</span></span>
          <Icon name="ChevronRight" className="size-4 shrink-0" />
        </button>;
      })}
      {rows.length > limit && <button type="button" onClick={() => setLimit(limit + batch)}>{needle ? "Show older matches" : "Show older messages"}</button>}
    </nav>
  </>;
}
