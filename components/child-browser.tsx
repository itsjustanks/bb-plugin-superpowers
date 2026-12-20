import { usePickerNavigation } from "@/hooks/use-picker-navigation";
import { useEffect, useLayoutEffect, useState, type CSSProperties } from "react";
import {
  experimental_ProviderIcon as ProviderIcon, experimental_useProviders,
  type PluginSidebarThread, useSdk,
} from "@get-bb/plugin-sdk/app";
import { normalizeSearch, titleSearchScore } from "@/lib/search";
import { Input } from "./ui/input";
import { sessionIds, sessionOf } from "@/lib/provider-sessions";
import { ChildArchiveAction, ChildCheckout } from "./child-checkout";
import { laneOf } from "@/lib/status";
import { reasonFor, isDecision } from "@/lib/chat-activity";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";

function activity(row: PluginSidebarThread) {
  const reason = reasonFor(row);
  if (reason === "reply") return "Needs you";
  if (reason === "failed") return "Error";
  if (reason === "queued") return "Queued";
  if (reason === "working") return "Working";
  if (reason === "unread") return row.indicator === "unread-success" ? "Finished" : "Unread";
  if (row.indicator === "draft") return "Draft";
  return row.status === "pending" ? "Not started" : "Idle";
}

function priority(row: PluginSidebarThread) {
  const state = reasonFor(row);
  return state === "reply" ? 0 : state === "failed" ? 1 : state === "working" ? 2 : state === "queued" ? 3 : 4;
}

// Recompute against this pane only. BB's compact drawer handles narrow screens.
function useAnchor(anchor?: HTMLElement | null) {
  const [placement, setPlacement] = useState<CSSProperties>();
  useLayoutEffect(() => {
    if (!anchor) { setPlacement(undefined); return; }
    const measure = () => {
      const { bottom, right } = anchor.getBoundingClientRect();
      const width = Math.min(380, Math.max(306, 20 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)));
      if (!anchor.isConnected || !bottom || innerWidth < 768 || innerHeight - bottom < 245) {
        setPlacement(undefined);
        return;
      }
      setPlacement({
        width, top: bottom + 4, left: Math.min(innerWidth - width - 12, Math.max(12, right - width)),
        maxHeight: Math.min(600, innerHeight - bottom - 20), translate: "none", transform: "none",
      });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(anchor);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [anchor]);
  return placement;
}

/** Only the saved main ID is needed in addition to BB’s live sidebar snapshot. */
export function ChildBrowser({ anchor, rootId, rootTitle, rows, current, close, restoreFocus, go, onReview, onParent, onSessions, parentEnvironment = null, onArchive }: {
  anchor?: HTMLElement | null;
  parentEnvironment?: string | null;
  onArchive?: (id: string) => void;
  onParent?: () => void;
  onSessions?: () => void;
  onReview?: () => void;
  rootId: string;
  rootTitle: string;
  rows: PluginSidebarThread[];
  current: string;
  close: () => void;
  restoreFocus: () => void;
  go: (row: PluginSidebarThread, split: boolean) => void;
}) {
  const sdk = useSdk();
  const placement = useAnchor(anchor);
  const { providers } = experimental_useProviders();
  const [query, setQuery] = useState("");
  const [main, setMain] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    void sdk.threads.getPluginMetadata({ threadId: rootId }).then(meta => {
      if (mounted && typeof meta.mainChatId === "string") setMain(meta.mainChatId);
    }).catch(() => { /* A missing main label must never block navigation. */ });
    return () => { mounted = false; };
  }, [sdk, rootId]);

  const isMain = (row: PluginSidebarThread) => !!main && sessionIds(row).includes(main);
  const find = normalizeSearch(query);
  const ordered = rows.filter(row => {
    if (!find) return true;
    const name = providers.find(p => p.id === row.providerId)?.displayName;
    return titleSearchScore([row.displayTitle, row.providerId, name, activity(row), isMain(row) ? "Main" : ""].join(" "), find) > 0;
  }).sort((a, b) => Number(isMain(b)) - Number(isMain(a)) || priority(a) - priority(b));
  const picker = usePickerNavigation<HTMLElement>("a.sp-child-link", query, setQuery, split => {
    if (ordered[0]) go(ordered[0], split);
  });
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="sp-children-dialog sp-family-dialog gap-0 p-0" data-anchored={!!placement || undefined} style={placement}
      onEscapeKeyDown={picker.clear}
      onCloseAutoFocus={event => event.preventDefault()} onAfterCloseAutoFocus={restoreFocus}>
      <DialogHeader className="sp-duo-child-heading gap-1 border-b border-border px-4 pb-3 pt-4">
        <DialogTitle>Child threads</DialogTitle>
        <DialogDescription className="truncate pr-5">{rootTitle}</DialogDescription>
      </DialogHeader>
      {(onParent || onSessions) && <div className="sp-duo-related">
        {onParent && <button type="button" onClick={onParent}><Icon name="ChevronLeft" className="size-4"/>Parent</button>}
        {onSessions && <button type="button" onClick={onSessions}><Icon name="Clock" className="size-4"/>Provider history</button>}
      </div>}
      {(rows.length >= 6 || query) && <div className="sp-child-find">
        <Input type="search" aria-label="Find a child thread" placeholder="Find a child thread"
          ref={picker.input} value={query} onChange={e => picker.search(e.target.value)} onKeyDown={picker.inputKey}/>
      </div>}
      <nav ref={picker.list} className="sp-child-links" aria-label="Child threads" onKeyDown={picker.listKey}>
        {rows.length > 0 && !ordered.length && <p role="status" className="p-4 text-sm">No matching threads.</p>}
        {!rows.length && <p className="p-4 text-sm">No open child threads.</p>}
        {ordered.map(row => {
          const provider = providers.find(p => p.id === row.providerId);
          const state = activity(row);
          const canReview = onArchive && !isMain(row) && row.parentThreadId === rootId && !sessionOf(row);
          return <ChildCheckout key={row.id} row={row} parentEnvironment={parentEnvironment}>{badge =>
          <div className="sp-child-entry">
          <a href={row.href} aria-current={current === row.id ? "page" : undefined}
            className="sp-child-link" data-lane={isDecision(reasonFor(row)) ? "attention" : laneOf(row) ?? undefined}
            onClick={e => {
              if (e.button !== 0 || e.shiftKey || e.altKey) return;
              e.preventDefault();
              go(row, e.ctrlKey || e.metaKey);
            }}>
            <span className="sp-child-mark">
              <ProviderIcon providerKind="agent" provider={provider ?? { id: row.providerId }} className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="sp-child-name">{row.displayTitle}</span>
              <span className="sp-child-detail">
                {isMain(row) && <span className="sp-main-label">Main</span>}
                <span className="truncate">{provider?.displayName || row.providerId}</span>
                {state === "Working" ? <span className="chat-spinner size-2.5 rounded-full" aria-hidden /> :
                  <span className="chat-lane-dot size-1.5 rounded-full" aria-hidden />}
                <span className="sp-child-state">{state}</span>
                {badge}
              </span>
            </span>
            <Icon name={current === row.id ? "Check" : "ChevronRight"} className="size-4 shrink-0 text-muted-foreground" />
          </a>
          {canReview && <ChildArchiveAction row={row} onClick={() => onArchive(row.id)} />}
          </div>}</ChildCheckout>;
        })}
      </nav>
      <div className="sp-browser-foot">
        {onReview && <button className="sp-duo-review" type="button" onClick={onReview}>
          <Icon name="Archive" className="size-4" />Review for archive
        </button>}
        <button type="button" onClick={close}>Close</button>
      </div>
    </DialogContent>
  </Dialog>;
}
