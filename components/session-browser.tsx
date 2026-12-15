import { useRef, useState } from "react";
import { experimental_ProviderIcon as ProviderIcon, experimental_useProviders, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { Icon } from "./ui/icon";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import type { Switch } from "@/lib/provider-sessions";

export function SessionBrowser({ rows, current, links, go, close, restoreFocus, setSeparate }: {
  rows: PluginSidebarThread[];
  current: string;
  links: Switch[];
  go: (id: string, split: boolean) => void;
  close: () => void;
  restoreFocus: () => void;
  setSeparate: (link: Switch, separate: boolean) => Promise<void>;
}) {
  const { providers } = experimental_useProviders();
  const name = (row: PluginSidebarThread) => providers.find(p => p.id === row.providerId)?.displayName ?? row.providerId;
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const toggle = async (link: Switch) => {
    if (lock.current) return;
    setFailure("");
    lock.current = true;
    setBusy(true);
    try {
      await setSeparate(link, !link.separate);
      close();
    } catch {
      setFailure("Couldn’t change the group. Reopen sessions to check its latest state.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="sp-children-dialog gap-0 p-0"
      onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restoreFocus}>
      <DialogHeader className="gap-1 border-b border-border px-4 pb-3 pt-4">
        <DialogTitle>Provider sessions</DialogTitle>
        <DialogDescription>Open either history. Grouping changes your sidebar and leaves BB’s pins and messages intact.</DialogDescription>
      </DialogHeader>
      <nav className="sp-child-links" aria-label="Provider sessions">
        {rows.map((row, index) => {
          const provider = providers.find(p => p.id === row.providerId);
          const link = links.find(l => l.to === row.id);
          const before = link && rows.find(t => t.id === link.from);
          return <div key={row.id} className="sp-session">
            <a href={row.href} className="sp-child-link" aria-current={current === row.id ? "page" : undefined}
              onClick={e => {
                if (e.button !== 0 || e.shiftKey || e.altKey) return;
                e.preventDefault();
                go(row.id, e.ctrlKey || e.metaKey);
              }}>
              <span className="sp-child-mark"><ProviderIcon providerKind="agent"
                provider={provider ?? { id: row.providerId }} className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="sp-child-name">{row.displayTitle}</span>
                <span className="sp-child-detail">
                  <span className="truncate">{name(row)}</span>
                  {rows.length > 1 && <span>{index === 0 ? "Latest" : "Earlier"}</span>}
                  {row.isPinned && <Icon name="Pin" className="size-3" aria-label="Pinned in BB" />}
                </span>
              </span>
              <Icon name={current === row.id ? "Check" : "ChevronRight"} className="size-4 shrink-0 text-muted-foreground" />
            </a>
            {link && before && <button type="button" className="sp-session-choice"
              disabled={busy} onClick={() => void toggle(link)}>
              {link.separate ? "Group with " + name(before) : "Show separately from " + name(before)}
            </button>}
          </div>;
        })}
        {failure && <p role="alert" className="p-3 text-sm">{failure}</p>}
      </nav>
      <div className="sp-browser-foot"><button type="button" onClick={close}>Close</button></div>
    </DialogContent>
  </Dialog>;
}
