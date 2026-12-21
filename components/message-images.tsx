import { useLayoutEffect, useState } from "react";
import { useComposer, type ComposerAttachment, type PluginMessageActionRegistration } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { appendToDraft, ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { localPreviewUrl } from "@/lib/media-preview";
import { appendMarkedReview, formatNotes, openComments, type Notes } from "@/lib/media-review";
import { imageAsset, registerPreview } from "@/lib/review-book";
import { useReviewBook } from "@/hooks/use-review-book";
import { ReviewDialog } from "./media-review";

type Image = { index: number; url: string };
type Request = { seq: number; owner: DraftOwner; images: Image[] };
type Listener = (value: Request) => void;
// The menu and header live in different React trees. Keep private media
// references inside this plugin, never in a public event or persistent store.
const listeners = new Map<string, Set<Listener>>();

export const imageReview: PluginMessageActionRegistration = {
  id: "review-image",
  title: "Annotate image",
  icon: "Edit",
  experimental_surfaces: ["thread-view"],
  experimental_placement: "menu",
  experimental_item({ message, composer }) {
    const seq = message.experimental_messageSeq;
    if (!message.experimental_settled || !Number.isSafeInteger(seq) || seq < 1 ||
        !/^thr_[\w-]{1,128}$/.test(message.threadId) || !composer ||
        composer.scope.kind !== "thread" || composer.scope.threadId !== message.threadId) return null;
    const images: Image[] = [];
    for (const [index, src] of (message.experimental_imageUrls ?? []).entries()) {
      const url = localPreviewUrl(src);
      if (url) images.push({ index, url });
    }
    if (!images.length) return null;
    const owner = { ...composer.scope, key: composer.key };
    return {
      label: images.length > 1 ? "Annotate images" : "Annotate image",
      run() {
        const targets = listeners.get(owner.threadId);
        if (targets?.size !== 1 || !ownsDraft(composer, owner)) {
          toast.error("Open this chat in a single pane to review its images.");
          return;
        }
        targets.forEach(show => show({ seq, owner, images }));
      },
    };
  },
};

export function MessageImages({ threadId }: { threadId: string }) {
  const [request, open] = useState<Request>();
  useLayoutEffect(() => {
    const handlers = listeners.get(threadId) ?? new Set<Listener>();
    handlers.add(open);
    listeners.set(threadId, handlers);
    return () => {
      handlers.delete(open);
      if (!handlers.size) listeners.delete(threadId);
    };
  }, [threadId]);
  if (!request) return null;
  return <ImagePicker key={JSON.stringify([request.seq, request.owner.key])} request={request} onClose={() => open(undefined)} />;
}

function ImagePicker({ request, onClose }: { request: Request; onClose: () => void }) {
  const [image, choose] = useState(request.images[0]!);
  return <MessageReview key={image.index} request={request} image={image} choose={choose} onClose={onClose} />;
}

function MessageReview({ request: { seq, images, owner }, image, choose, onClose }: {
  request: Request; image: Image; choose: (image: Image) => void; onClose: () => void;
}) {
  const composer = useComposer();
  const [stale, setStale] = useState(false);
  const asset = imageAsset(owner, seq, image.index);
  const { notes, change, book } = useReviewBook(asset, asset.id);
  useLayoutEffect(() => {
    for (const entry of images) registerPreview(imageAsset(owner, seq, entry.index), entry.url);
  }, [owner, seq, images]);
  const title = "Image " + (image.index + 1);
  const path = title + " in @thread:" + owner.threadId + "#msg=" + seq;
  function append(_at: number, next: Notes, attachment?: ComposerAttachment, comparing?: boolean) {
    try {
      const text = "Media review — " + path + "\n" + formatNotes(openComments(next));
      if (openComments(next).length && (attachment ? appendMarkedReview(composer, owner, text, attachment) :
          appendToDraft(composer, owner, text))) {
        if (!comparing) change(next);
        onClose();
        return;
      }
    } catch { /* The composer can close while the image is open. */ }
    setStale(true);
  }
  return <ReviewDialog key={image.index} target={{ kind: "image", path }} title={images.length > 1 ? "Annotate image" : title}
    url={image.url} start={0} notes={notes} stale={stale} book={book} onChange={change} onAdd={append} onClose={onClose}
    attachmentOwner={() => owner}
    picker={images.length > 1 && <select aria-label="Choose image" value={image.index} onChange={e => {
      const next = images.find(item => item.index === Number(e.currentTarget.value));
      if (!next) return;
      choose(next);
    }}>
      {images.map(item => <option key={item.index} value={item.index}>Image {item.index + 1}</option>)}
    </select>} />;
}
