import { useEffect, useRef, useState } from "react";
import { DndContext } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "@/lib/rpc";
import { useChat } from "./chat-context";
import { pinNeighbors } from "@/lib/model";
import { useReorderDnd, useSortableItem } from "@/hooks/use-sortable";
import { Icon } from "./ui/icon";

export function Grip() {
  return <svg aria-hidden="true" viewBox="0 0 16 20" width="16" height="20" fill="currentColor">
    <circle cx="5" cy="4" r="1.5"/><circle cx="11" cy="4" r="1.5"/>
    <circle cx="5" cy="10" r="1.5"/><circle cx="11" cy="10" r="1.5"/>
    <circle cx="5" cy="16" r="1.5"/><circle cx="11" cy="16" r="1.5"/>
  </svg>;
}

/** Change the same shared preference as BB Settings. Never rewrite the pins to sort them. */
export function PinOrder() {
  const { i18n: { t }, settings: { alphabeticalPins } } = useChat();
  const api = useRpc<typeof rpcContract>();
  const [saving, save] = useState(false);
  async function set(alpha: boolean) {
    if (saving || alpha === alphabeticalPins) return;
    save(true);
    try {
      await api.call("settings_set", { alphabeticalPins: alpha });
    } catch {
      toast.error(t("toast.settingsFailed"));
    } finally {
      save(false);
    }
  }
  return <div className="sp-pin-order" role="group" aria-label={t("order.pins")} aria-busy={saving}>
    <strong>{t("order.pins")}</strong>
    <div>
      {[true, false].map(alpha =>
        <button key={String(alpha)} type="button" aria-pressed={alpha === alphabeticalPins}
          disabled={saving} onClick={() => void set(alpha)}>{t(alpha ? "order.alpha" : "order.custom")}</button>)}
    </div>
    <small>{t(alphabeticalPins ? "order.alphaHint" : "order.hint")} {t("order.shared")}.</small>
  </div>;
}

type Shortcut = { id: string; name: string };

function SortableBot({ item, position, last, shift, disabled }: {
  item: Shortcut; position: number; last: boolean; shift: (delta: number) => void; disabled: boolean;
}) {
  const sortable = useSortableItem(item.id, disabled);
  return <li ref={sortable.setNodeRef} style={sortable.style} data-lifted={sortable.isDragging || undefined}>
    <button type="button" {...sortable.handleProps} className="sp-bot-grip" disabled={disabled}
      aria-label={"Drag " + item.name} title="Drag or use Space and the arrow keys"><Grip /></button>
    <span><strong>{item.name}</strong><small>{!position ? "Primary" : "Bot " + (position + 1)}</small></span>
    <button type="button" disabled={disabled || !position} aria-label={"Move " + item.name + " up"}
      onClick={() => shift(-1)}><Icon name="ArrowUp" className="size-4" /></button>
    <button type="button" disabled={disabled || last} aria-label={"Move " + item.name + " down"}
      onClick={() => shift(1)}><Icon name="ArrowDown" className="size-4" /></button>
  </li>;
}

export function BotOrder({ items, shortcuts, cancel, saved }: {
  items: Shortcut[]; shortcuts: string[]; cancel: () => void; saved: () => void;
}) {
  const [start] = useState(() => ({ expected: shortcuts, ids: items.map(i => i.id) }));
  const [order, change] = useState(start.ids);
  const [saving, save] = useState(false);
  const [failed, fail] = useState(false);
  const rpc = useRpc<typeof rpcContract>();
  const heading = useRef<HTMLParagraphElement>(null);
  const changed = start.expected.join() !== shortcuts.join() || start.ids.join() !== items.map(i => i.id).join();
  const byId = new Map(items.map(item => [item.id, item]));
  const disabled = saving || changed || failed;
  const dnd = useReorderDnd({ axis: "vertical", requireRow: true, hasHandles: !disabled, onMove: (from, to, place) => {
    if (!disabled) change(prev => pinNeighbors(prev, from, to, place)?.order ?? prev);
  } });
  useEffect(() => { heading.current?.focus(); }, []);
  async function apply() {
    if (disabled || start.ids.join() === order.join()) return;
    save(true);
    try {
      await rpc.call("assistant_order", { expected: start.expected, order });
      saved();
    } catch {
      fail(true);
      save(false);
    }
  }
  return <div className="sp-bot-order">
    <p ref={heading} tabIndex={-1}>The first visible bot is pinned on every device. Drag or use the arrows to change it.</p>
    {failed || (changed && !saving) ? <p role="alert">Couldn’t verify the bot order. Close and reopen Bots and inbox.</p> :
      <DndContext {...dnd.dndContextProps}>
        <SortableContext items={order} strategy={verticalListSortingStrategy}>
          <ul aria-label="Bot order">{order.map((id, position) => {
            const item = byId.get(id);
            return item && <SortableBot key={id} item={item} position={position} last={position + 1 === order.length}
              disabled={disabled} shift={delta => {
                const next = order.slice();
                next.splice(position, 1);
                next.splice(position + delta, 0, id);
                change(next);
              }} />;
          })}</ul>
        </SortableContext>
      </DndContext>}
    <div className="sp-bot-actions">
      <button type="button" onClick={cancel} disabled={saving}>Cancel</button>
      <button type="button" disabled={disabled || order.join() === start.ids.join()} onClick={() => void apply()}>
        {saving ? "Saving…" : "Save order"}
      </button>
    </div>
  </div>;
}
