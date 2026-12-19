import { useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import {
  experimental_useAppPanel as useAppPanel, experimental_usePanelTabs as usePanelTabs,
  useComposer, type ComposerAttachment, type PluginFileOpenerProps,
} from "@get-bb/plugin-sdk/app";
import {
  addReview, currentNotes, emptyNotes, matchesOwner, mediaKey, mediaKind, remember, selectedMedia, sourceKey,
  type Notes, type ReviewTarget,
} from "@/lib/media-review";
import { findPreview, observePreview, previewUrl, type Preview } from "@/lib/media-preview";
import type { DraftOwner } from "@/lib/composer-action";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { ReviewDialog } from "./media-review";
import { MessageImages } from "./message-images";
import { Icon } from "./ui/icon";

export function MediaInPanel({ threadId }: { threadId: string }) {
  const target = selectedMedia(usePanelTabs());
  return <>
    <MessageImages key={threadId} threadId={threadId} />
    {target && target.opener !== "superpowers" && <BoundPreview target={target} threadId={threadId} />}
  </>;
}

export function MediaOpener({ path, source, Original }: PluginFileOpenerProps) {
  const tab = selectedMedia(usePanelTabs());
  const kind = mediaKind(path);
  if (!kind) return <Original />;
  const selected = tab?.opener === "superpowers" && tab.path === path &&
    JSON.stringify(sourceKey(tab.source)) === JSON.stringify(sourceKey(source));
  const target: ReviewTarget = selected ? tab : { path, kind, source, tab: "", opener: "superpowers" };
  return <BoundPreview target={target} threadId={source.threadId} Original={Original} />;
}

type BoundProps = { target: ReviewTarget; threadId: string | null; Original?: ComponentType };
function BoundPreview({ target, threadId, Original }: BoundProps) {
  const composer = useComposer();
  const scope = composer.scope;
  const owner = scope.kind === "thread" && target.tab && (!threadId || threadId === scope.threadId)
    ? { ...scope, key: composer.key } : undefined;
  if (!Original && (!owner || !matchesOwner(target, owner))) return null;
  const reviewKey = mediaKey(target, owner);
  return <ReviewEntry key={reviewKey} reviewKey={reviewKey} target={target}
    owner={owner && matchesOwner(target, owner) ? owner : undefined} Original={Original} />;
}

type Session = Preview & { start: number };
function ReviewEntry({ target, owner, Original, reviewKey }: Omit<BoundProps, "threadId"> & {
  owner?: DraftOwner; reviewKey: string;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [open, setOpen] = useState<Session>();
  const [notes, setNotes] = useState(() => currentNotes(reviewKey));
  const [stale, setStale] = useState(false);
  const composer = useComposer();
  const panel = useAppPanel();
  const { "data-bb-portaled-overlay": _overlay, ...portal } = usePortalScopeProps();
  const direct = !!Original;
  // reviewKey captures the complete target, unlike BB's fresh objects.
  useLayoutEffect(() => {
    if (open || !anchor.current) return;
    return observePreview(anchor.current, target, direct, setPreview);
  }, [reviewKey, direct, open]);

  function change(next: Notes) {
    remember(reviewKey, next);
    setNotes(next);
  }
  function begin() {
    if (!anchor.current || !preview) return;
    const fresh = findPreview(anchor.current, target, direct);
    if (!fresh || fresh.element !== preview.element || fresh.url !== preview.url) return;
    let start = 0;
    if (fresh.element instanceof HTMLVideoElement) {
      fresh.element.pause();
      start = Math.round(fresh.element.currentTime * 1000);
    }
    setStale(false);
    setOpen({ ...fresh, start });
  }
  function finish(at: number, added: boolean) {
    if (open?.element instanceof HTMLVideoElement && open.element.isConnected &&
        previewUrl(open.element) === open.url && open.element.readyState > 0) {
      try { open.element.currentTime = at / 1000; } catch { /* BB may have unloaded the file. */ }
    }
    setOpen(undefined);
    if (added) {
      change(emptyNotes());
      // The draft has already changed. A disappearing tab must never offer a retry.
      try {
        if (panel.getTabs().selectedKey === target.tab) panel.close();
      } catch { /* The pane may already be closed. */ }
    } else {
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }
  }
  function attachmentOwner() {
    if (!owner || !open?.element.isConnected || previewUrl(open.element) !== open.url) return;
    const active = selectedMedia(panel.getTabs());
    if (active && mediaKey(active, owner) === reviewKey) return owner;
  }
  function append(at: number, pending: Notes, attachment?: ComposerAttachment) {
    try {
      if (open && owner && open.element.isConnected && previewUrl(open.element) === open.url &&
          addReview(composer, owner, target, panel.getTabs(), pending.saved, attachment)) {
        finish(at, true);
        return;
      }
    } catch { /* Keep the review available to copy if the editor closed. */ }
    setStale(true);
  }

  const count = notes.saved.length;
  const action = <span {...portal} className="sp-annotate-wrap">
    <button type="button" ref={trigger} className="sp-annotate" aria-haspopup="dialog"
      onClick={begin} title={count ? "Continue review" : "Annotate " + target.kind}>
      <Icon name="Edit" className="size-3.5" />
      {count ? "Review (" + count + ")" : "Annotate"}
    </button>
  </span>;
  return <>
    {Original ? <div className="sp-review-opener">
      {preview && <div className="sp-review-strip">
        <span title={target.path}>{target.path.split("/").pop()}</span>{action}
      </div>}
      <div ref={anchor} data-sp-original="" className="sp-original"><Original /></div>
    </div> : <>
      <div hidden ref={anchor} />
      {preview && createPortal(target.opener === "native" ?
        <div {...portal} className="sp-review-native">{action}</div> : action, preview.controls)}
    </>}
    {open && <ReviewDialog target={target} url={open.url} start={open.start} notes={notes} attachmentOwner={attachmentOwner}
      onChange={change} onClose={at => finish(at, false)} onAdd={owner ? append : undefined} stale={stale} />}
  </>;
}
