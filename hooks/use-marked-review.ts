import { useLayoutEffect, useRef, useState } from "react";
import { useComposer, useSdk, type ComposerAttachment } from "@get-bb/plugin-sdk/app";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { renderMarkedFrames } from "@/lib/marked-frames";
import { previewUrl, type PreviewElement } from "@/lib/media-preview";
import type { Note } from "@/lib/media-review";

// Only called by an explicit Add to chat with "Attach drawing" checked.
// BB stores the derivative with its normal draft attachments. Never pass the
// preview URL to upload, the draft or an error message.
export function useMarkedReview(url: string, owner?: () => DraftOwner | undefined) {
  const sdk = useSdk();
  const composer = useComposer();
  const request = useRef<AbortController | null>(null);
  const [pending, pendingChange] = useState(false);
  const [failure, warn] = useState("");
  useLayoutEffect(() => () => { request.current?.abort(); }, []);

  async function attach(element: PreviewElement | null, notes: Note[], commit: (file: ComposerAttachment) => void) {
    if (request.current || !owner) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    pendingChange(true);
    warn("");
    let uploading = false;
    try {
      const origin = owner();
      if (!origin || !element) throw new Error();
      const current = () => !signal.aborted && element.isConnected && previewUrl(element) === url &&
        owner()?.key === origin.key && ownsDraft(composer, origin) && !composer.isSubmitting;
      if (!current()) throw new Error();
      const jpeg = await renderMarkedFrames(element, notes, signal);
      if (!current()) throw new Error();
      uploading = true;
      const file = await sdk.projects.attachments.upload({
        projectId: origin.projectId, clientFile: jpeg, filename: "review-markup.jpg", mimeType: "image/jpeg",
      });
      if (!current() || file.type !== "localImage" || !file.path ||
          (file.sourceProjectId && file.sourceProjectId !== origin.projectId)) throw new Error();
      commit(file);
    } catch {
      if (!signal.aborted) warn(uploading
        ? "Drawing not added to the draft. Check your attachments or add notes only."
        : "Couldn’t capture this frame. Uncheck Attach drawing to add notes only.");
    } finally {
      request.current = null;
      if (!signal.aborted) pendingChange(false);
    }
  }

  return { pending, failure, clear: () => warn(""), attach };
}
