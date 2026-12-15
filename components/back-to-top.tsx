// Held in the sticky toolbar so it can never cover a chat or its actions.
import { useLayoutEffect, useRef } from "react";
import { Icon } from "@/components/ui/icon";
import { useT } from "./chat-context";

export function BackToTop({ visible, onClick, focusTop }: {
  visible: boolean;
  onClick: () => void;
  focusTop: () => void;
}) {
  const t = useT();
  const control = useRef<HTMLButtonElement>(null);
  // Users may also scroll up with a keyboard while this button holds focus.
  // Never leave focus on a hidden control or move it out of another pane.
  useLayoutEffect(() => {
    const button = control.current;
    if (!visible && button && button.ownerDocument.activeElement === button) focusTop();
  }, [visible, focusTop]);
  return (
    <button
      ref={control}
      type="button"
      aria-label={t("list.toTop")}
      title={t("list.toTop")}
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      onClick={event => {
        if (event.currentTarget.ownerDocument.activeElement === event.currentTarget) focusTop();
        onClick();
      }}
      data-visible={visible ? "" : undefined}
      className="chat-to-top sp-strip-button"
    >
      <Icon name="ArrowUp" className="size-4" />
    </button>
  );
}
