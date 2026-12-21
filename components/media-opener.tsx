import { useLayoutEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import {
  experimental_useAppPanel as useAppPanel, experimental_usePanelTabs as usePanelTabs,
  useComposer, useSdk, type ComposerAttachment, type PluginFileOpenerProps,
} from "@get-bb/plugin-sdk/app";
import {
  addReview, emptyNotes, matchesOwner, mediaKey, mediaKind, openComments, selectedMedia, sourceKey,
  type Notes, type ReviewTarget,
} from "@/lib/media-review";
import {
  bindOriginal, findPreview, observePreview, previewUrl, type Preview, type PreviewElement, type PreviewSource,
} from "@/lib/media-preview";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { changeOutput, outputNotice, reviewOutput } from "@/lib/output-pins";
import { fileAsset, registerPreview } from "@/lib/review-book";
import { useReviewBook } from "@/hooks/use-review-book";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { ReviewDialog } from "./media-review";
import { MessageImages } from "./message-images";
import { Icon } from "./ui/icon";
import { COMPACT_VIEWPORT_QUERY } from "./ui/hooks/use-compact-viewport";

// BB swaps the panel for a drawer at the compact breakpoint. The thread's
// header stays mounted. Keep the review and its player there, and portal just
// the launch control into the current preview.
export function MediaInPanel({ threadId }: { threadId: string }) {
  const tab = selectedMedia(usePanelTabs());
  const composer = useComposer();
  const scope = composer.scope;
  const owner = scope.kind === "thread" && scope.threadId === threadId
    ? { ...scope, key: composer.key } : undefined;
  return <>
    <MessageImages key={threadId} threadId={threadId} />
    {owner && <ReviewHost key={JSON.stringify([threadId, owner.projectId, owner.environmentId, owner.key])}
      owner={owner} selected={tab && matchesOwner(tab, owner) ? tab : undefined} />}
  </>;
}

export function MediaOpener({ path, source, Original }: PluginFileOpenerProps) {
  const tab = selectedMedia(usePanelTabs());
  const composer = useComposer();
  const scope = composer.scope;
  const kind = mediaKind(path);
  if (!kind) return <Original />;
  if (tab?.opener === "superpowers" && tab.path === path && scope.kind === "thread" &&
      JSON.stringify(sourceKey(tab.source)) === JSON.stringify(sourceKey(source))) {
    const owner = { ...scope, key: composer.key };
    if (matchesOwner(tab, owner)) {
      const key = mediaKey(tab, owner);
      return <div className="sp-review-opener">
        <div data-sp-strip="" />
        <div className="sp-original" data-sp-original="" ref={node => bindOriginal(node, key)}><Original /></div>
      </div>;
    }
  }
  // A standalone file opener may not have a thread header or a draft.
  const target: ReviewTarget = { path, kind, source, tab: "", opener: "superpowers" };
  return <ReviewHost key={mediaKey(target)} selected={target} Original={Original} />;
}

type Session = Preview & { start: number; target: ReviewTarget };
type HostProps = { owner?: DraftOwner; selected?: ReviewTarget; Original?: ComponentType };
function ReviewHost({ selected, owner, Original }: HostProps) {
  const [open, setOpen] = useState<Session>();
  const target = open?.target ?? selected;
  if (!target) return null;
  const reviewKey = mediaKey(target, owner);
  return <ReviewEntry key={reviewKey} {...{ target, owner, Original, open, setOpen, reviewKey }} />;
}

function ReviewEntry({ target, owner, Original, reviewKey, open, setOpen }: {
  target: ReviewTarget; owner?: DraftOwner; Original?: ComponentType; reviewKey: string;
  open?: Session; setOpen: (value: Session | undefined) => void;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const folded = useRef(false);
  const [preview, setPreview] = useState<Preview>();
  const { notes, change, book } = useReviewBook(fileAsset(owner, target), reviewKey);
  const [stale, setStale] = useState(false);
  const composer = useComposer();
  const panel = useAppPanel();
  const { threads } = useSdk();
  const { "data-bb-portaled-overlay": _overlay, ...portal } = usePortalScopeProps();
  const source = useMemo<PreviewSource>(() => {
    if (Original) return "inline";
    return target.opener === "superpowers" ? { openerKey: reviewKey } : "panel";
  }, [Original, target.opener, reviewKey]);
  // reviewKey captures the complete target, unlike BB's fresh objects.
  useLayoutEffect(() => {
    if (open || !anchor.current) return;
    return observePreview(anchor.current, target, source, setPreview);
  }, [reviewKey, source, open]);

  useLayoutEffect(() => {
    folded.current = false;
    if (!open || !window.matchMedia) return;
    const query = window.matchMedia(COMPACT_VIEWPORT_QUERY);
    const changed = () => { folded.current = true; };
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, [open]);

  // After a reload, visiting a previously reviewed file in BB is enough to
  // restore the wipe. Keep the URL out of the saved review.
  useLayoutEffect(() => {
    if (!open && book && notes.saved.length && preview?.element.isConnected &&
        previewUrl(preview.element) === preview.url) registerPreview(book.item, preview.url);
  }, [book?.item.id, notes.saved.length, open, preview]);

  function begin() {
    if (!anchor.current || !preview) return;
    if (owner) {
      const active = selectedMedia(panel.getTabs());
      if (!active || mediaKey(active, owner) !== reviewKey || !ownsDraft(composer, owner)) return;
    }
    const fresh = findPreview(anchor.current, target, source);
    if (!fresh || fresh.element !== preview.element || fresh.url !== preview.url) return;
    if (book) registerPreview(book.item, fresh.url);
    let start = 0;
    if (fresh.element instanceof HTMLVideoElement) {
      fresh.element.pause();
      start = Math.round(fresh.element.currentTime * 1000);
    }
    setStale(false);
    setOpen({ ...fresh, start, target });
  }
  function finish(at: number, added: boolean) {
    book?.flush();
    const original = currentPreview();
    if (original instanceof HTMLVideoElement && original.readyState > 0) {
      try { original.currentTime = at / 1000; } catch { /* BB may have unloaded the file. */ }
    }
    setOpen(undefined);
    if (added) {
      if (!book) change(emptyNotes());
      // The draft has already changed. A disappearing tab must never offer a retry.
      try {
        const tabs = panel.getTabs();
        if (tabs.open && tabs.selectedKey === target.tab) panel.close();
      } catch { /* The pane may already be closed. */ }
    } else {
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }
  }
  function currentPreview() {
    if (!open) return;
    if (open.element.isConnected) return previewUrl(open.element) === open.url ? open.element : undefined;
    // Folding can remount the native panel. Only accept a unique replacement
    // in the same pane with the exact same media and preview capability.
    const fresh = anchor.current && findPreview(anchor.current, target, source);
    return fresh?.url === open.url ? fresh.element : undefined;
  }
  function access() {
    if (!open || !owner || !ownsDraft(composer, owner)) return;
    const tabs = panel.getTabs();
    const viewer = !tabs.open && folded.current &&
      dialog.current?.querySelector<PreviewElement>(".sp-review-frame > :is(img, video)");
    const held = viewer ? { element: open.element, url: open.url, viewer } : undefined;
    if (tabs.open && !currentPreview()) return;
    const active = selectedMedia(tabs, held);
    if (active && mediaKey(active, owner) === reviewKey) return { owner, tabs, held };
  }
  function attachmentOwner() {
    return access()?.owner;
  }
  function append(at: number, pending: Notes, attachment?: ComposerAttachment, comparing?: boolean) {
    try {
      const current = access();
      if (current && addReview(composer, current.owner, target, current.tabs,
          openComments(pending), attachment, current.held)) {
        if (!comparing && book) change(pending);
        finish(at, true);
        return;
      }
    } catch { /* Keep the review available to copy if the editor closed. */ }
    setStale(true);
  }

  const output = owner && reviewOutput(owner, target);
  async function pin() {
    const current = attachmentOwner();
    if (!current || !output) return "Reopen this file before pinning it.";
    const result = await changeOutput(threads, current.threadId, { kind: "pin", target: output });
    return result === "pinned" || result === "already" ? "Pinned to this chat" : outputNotice[result];
  }

  const count = notes.saved.length;
  const action = <span {...portal} className="sp-annotate-wrap">
    <button type="button" ref={trigger} className="sp-annotate" aria-haspopup="dialog"
      onClick={begin} title={count ? "Continue review" : "Annotate " + target.kind}>
      <Icon name="Edit" className="size-3.5" />
      {count ? "Review (" + count + ")" : "Annotate"}
    </button>
  </span>;
  const strip = <div className="sp-review-strip">
    <span title={target.path}>{target.path.split("/").pop()}</span>{action}
  </div>;
  return <>
    {Original ? <div className="sp-review-opener">
      {preview && strip}
      <div ref={anchor} data-sp-original="" className="sp-original"><Original /></div>
    </div> : <>
      <div hidden ref={anchor} />
      {preview && createPortal(target.opener === "native" ?
        <div {...portal} className="sp-review-native">{action}</div> : target.opener === "superpowers" ? strip : action, preview.controls)}
    </>}
    {open && <ReviewDialog dialogRef={dialog} target={target} url={open.url} start={open.start} notes={notes} attachmentOwner={attachmentOwner} book={book}
      onPin={output ? pin : undefined}
      onChange={change} onClose={at => finish(at, false)} onAdd={owner ? append : undefined} stale={stale} />}
  </>;
}
