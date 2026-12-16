import { useLayoutEffect, useRef, useState } from "react";
import {
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders,
  useRpc,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "./ui/icon";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { providerLabel, type Replacement, type Switch } from "@/lib/provider-sessions";
import type { rpcContract } from "@/lib/rpc";

export function SessionBrowser({
  rows,
  current,
  links,
  go,
  close,
  restoreFocus,
  setSeparate,
}: {
  rows: PluginSidebarThread[];
  current: string;
  links: Switch[];
  go: (id: string, split: boolean) => void;
  close: () => void;
  restoreFocus: () => void;
  setSeparate: (link: Switch, separate: boolean) => Promise<void>;
}) {
  const { providers } = experimental_useProviders();
  const name = (row: PluginSidebarThread) =>
    providers.find((p) => p.id === row.providerId)?.displayName ?? providerLabel(row.providerId);
  const api = useRpc<typeof rpcContract>();
  const [review, setReview] = useState<{ link: Switch; plan: Replacement; from: string; to: string } | null>(
    null,
  );
  const title = useRef<HTMLSpanElement>(null);
  const back = useRef<string | null>(null);
  const list = useRef<HTMLElement>(null);
  const canReplace = (link: Switch) =>
    !link.separate && !link.replaced && !links.some((next) => !next.separate && next.from === link.to);
  useLayoutEffect(() => {
    if (review) title.current?.focus();
    else if (back.current) {
      list.current?.querySelector<HTMLButtonElement>('[data-replace-id="' + back.current + '"]')?.focus();
      back.current = null;
    }
  }, [review]);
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

  const preview = async (link: Switch, before: PluginSidebarThread, after: PluginSidebarThread) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailure("");
    try {
      const plan = await api.call("switch_preview", { from: link.from, to: link.to });
      back.current = link.to;
      setReview({ link, plan, from: name(before), to: name(after) });
    } catch {
      setFailure(
        "Couldn’t prepare this switch. Check that both chats are available and the earlier one has a name.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const replace = async () => {
    if (lock.current || !review) return;
    lock.current = true;
    setBusy(true);
    try {
      const { from, to } = review.link;
      await api.call("switch_replace", { mode: "confirmed", from, to, key: review.plan.key });
      close();
    } catch {
      setFailure("Couldn’t finish replacing this chat. Check both names and pins before trying again.");
      setReview(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !(lock.current && review)) close();
      }}
    >
      <DialogContent
        className="sp-children-dialog gap-0 p-0"
        onCloseAutoFocus={(e) => e.preventDefault()}
        onAfterCloseAutoFocus={restoreFocus}
      >
        <DialogHeader className="gap-1 border-b border-border px-4 pb-3 pt-4">
          <DialogTitle>
            <span tabIndex={-1} ref={title}>
              {review ? "Replace " + review.from + " with " + review.to + "?" : "Provider sessions"}
            </span>
          </DialogTitle>
          <DialogDescription>
            {review
              ? "Both histories stay available. This changes their names and pins in BB."
              : links.some(canReplace)
                ? "Open either history or move the name and pin to the latest chat."
                : "Open a history or change how these chats appear in the sidebar."}
          </DialogDescription>
        </DialogHeader>
        {review ? (
          <>
            <div className="sp-child-links sp-replace-plan">
              <div>
                <span>{review.to} · Current</span>
                {review.plan.currentTitle && review.plan.title !== review.plan.currentTitle && (
                  <del>{review.plan.currentTitle}</del>
                )}
                <strong>{review.plan.title}</strong>
                <p>
                  {review.plan.pinned
                    ? "Takes the earlier chat’s pinned position."
                    : review.plan.currentPinned
                      ? "Will be unpinned to match the earlier chat."
                      : "Stays unpinned."}
                </p>
              </div>
              <div>
                <span>{review.from} · Earlier</span>
                <strong>{review.plan.earlierTitle}</strong>
                <p>Unpinned and available under the current chat.</p>
              </div>
            </div>
            <div className="sp-browser-foot sp-review-actions">
              <button type="button" disabled={busy} onClick={() => setReview(null)}>
                Back
              </button>
              <button type="button" disabled={busy} onClick={() => void replace()}>
                {busy ? "Replacing…" : "Replace"}
              </button>
            </div>
          </>
        ) : (
          <>
            <nav ref={list} className="sp-child-links" aria-label="Provider sessions">
              {rows.map((row, index) => {
                const provider = providers.find((p) => p.id === row.providerId);
                const link = links.find((l) => l.to === row.id);
                const before = link && rows.find((t) => t.id === link.from);
                return (
                  <div key={row.id} className="sp-session">
                    <a
                      href={row.href}
                      className="sp-child-link"
                      aria-current={current === row.id ? "page" : undefined}
                      onClick={(e) => {
                        if (e.button !== 0 || e.shiftKey || e.altKey) return;
                        e.preventDefault();
                        go(row.id, e.ctrlKey || e.metaKey);
                      }}
                    >
                      <span className="sp-child-mark">
                        <ProviderIcon
                          providerKind="agent"
                          provider={provider ?? { id: row.providerId }}
                          className="size-4"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="sp-child-name">{row.displayTitle}</span>
                        <span className="sp-child-detail">
                          <span className="truncate">{name(row)}</span>
                          {rows.length > 1 && <span>{index === 0 ? "Latest" : "Earlier"}</span>}
                          {row.isPinned && <Icon name="Pin" className="size-3" aria-label="Pinned in BB" />}
                        </span>
                      </span>
                      <Icon
                        name={current === row.id ? "Check" : "ChevronRight"}
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    </a>
                    {link && before && (
                      <div className="sp-session-actions">
                        {link.replaced && <span>Replaced {name(before)}</span>}
                        <button
                          type="button"
                          className="sp-session-choice"
                          disabled={busy}
                          onClick={() => void toggle(link)}
                          aria-label={
                            link.separate
                              ? "Group with " + name(before)
                              : "Show separately from " + name(before)
                          }
                        >
                          {link.separate ? "Group with " + name(before) : "Show separately"}
                        </button>
                        {canReplace(link) && (
                          <button
                            type="button"
                            className="sp-session-choice"
                            data-replace-id={link.to}
                            aria-label={"Replace " + name(before) + "…"}
                            disabled={busy}
                            onClick={() => void preview(link, before, row)}
                          >
                            Replace…
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {failure && (
                <p role="alert" className="p-3 text-sm">
                  {failure}
                </p>
              )}
            </nav>
            <div className="sp-browser-foot">
              <button type="button" onClick={close}>
                Close
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
