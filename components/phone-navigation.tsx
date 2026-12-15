import { useTouchLayout } from "@/hooks/use-touch-layout";
import { useRef, useState, type MouseEvent } from "react";
import {
  experimental_SidebarNavigationIcon as ItemIcon, experimental_useSidebarNavigation,
  type ExperimentalSidebarNavigationItem as Item, type ExperimentalSidebarNavigationProps,
} from "@get-bb/plugin-sdk/app";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Icon } from "./ui/icon";
import { Input } from "./ui/input";
import { usePickerNavigation } from "@/hooks/use-picker-navigation";
import { normalizeSearch } from "@/lib/search";
import { PhoneComposerSetting, useDesktopShortcuts } from "./device-settings";

// Desktop keeps BB's own list until the viewer opts into one-line shortcuts.
export function AdaptiveNavigation({ isCompactViewport, experimental_Original: Original }: ExperimentalSidebarNavigationProps) {
  const touch = useTouchLayout();
  const shortcuts = useDesktopShortcuts();
  const desktop = !isCompactViewport && !touch;
  if (desktop && !shortcuts && Original) return <Original />;
  return <DrawerNavigation desktop={desktop} />;
}

function Badge({ item, dot }: { item: Item; dot?: boolean }) {
  if (!item.badge) return null;
  const { count, text, tone } = item.badge;
  const label = count ? count > 99 ? "99+" : String(count) : text;
  return <span aria-hidden data-tone={tone} className={dot || !label ? "sp-nav-dot" : "sp-nav-badge"}>
    {!dot && label}
  </span>;
}

function DrawerNavigation({ desktop }: { desktop: boolean }) {
  const nav = experimental_useSidebarNavigation();
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const visible = nav.items.filter(item => item.isVisible);
  const create = visible.find(item => item.action.kind === "new-thread");
  const shortcuts = visible.filter(item => item !== create).slice(0, 3);
  const words = normalizeSearch(query).split(" ");
  const match = (item: Item) => words.every(word => normalizeSearch(item.label).includes(word));
  const pinned = visible.filter(match);
  const others = nav.items.filter(item => !item.isVisible && match(item));
  const dismiss = () => {
    setDrawer(false);
    setQuery("");
  };
  const restoreFocus = () => {
    const trigger = opener.current;
    if (trigger?.isConnected && trigger.ownerDocument.activeElement === trigger.ownerDocument.body &&
        !trigger.closest('[aria-hidden="true"],[inert]')) trigger.focus({ preventScroll: true });
  };
  const close = () => {
    dismiss();
    opener.current?.ownerDocument.defaultView?.requestAnimationFrame?.(restoreFocus);
  };
  const activate = (item: Item, split: boolean) => {
    if (item.isDisabled || item.isLoading) return;
    dismiss();
    nav.actions.activate(item.id, { target: split ? "split" : "current" });
  };
  const picker = usePickerNavigation<HTMLDivElement>('[data-mode="row"]:enabled', query, setQuery, split => {
    const first = [...pinned, ...others].find(item => !item.isDisabled && !item.isLoading);
    if (first && query.trim()) activate(first, split);
  });
  function action(item: Item, variant: "row" | "create" | "quick") {
    const row = variant === "row";
    const title = item.badge ? item.label + ", " + item.badge.label : item.label;
    return <button type="button" key={item.id} className="sp-nav-button" data-mode={variant}
      aria-label={title} title={title} aria-current={nav.activeItemId === item.id ? "page" : undefined}
      aria-keyshortcuts={item.shortcut?.ariaKeyShortcuts} disabled={item.isDisabled || item.isLoading}
      onClick={(e: MouseEvent) => activate(item, e.ctrlKey || e.metaKey)}>
      <ItemIcon icon={item.icon} className="size-[1.125rem] shrink-0" />
      {row && <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>}
      {variant === "create" && <span className="sp-new-text truncate">{desktop ? item.label : "New"}</span>}
      {nav.isShortcutModifierHeld && item.shortcut
        ? <kbd className="sp-nav-key">{item.shortcut.label}</kbd>
        : <Badge item={item} dot={!row} />}
    </button>;
  }
  return <>
    <nav aria-label="Shortcuts" className="sp-phone-nav" data-desktop={desktop || undefined}>
      <div className="sp-nav-line">
        {nav.isHomeActive ? create && action(create,"create") :
          <button type="button" aria-label="Back to chats" className="sp-nav-button" data-mode="create"
            onClick={() => nav.actions.goHome()}>
            <Icon name="ChevronLeft" className="size-4" /><span className="sp-new-text">Chats</span>
          </button>}
        {shortcuts.map(item => action(item,"quick"))}
        <button type="button" className="sp-nav-button" ref={opener} aria-label="All destinations"
          title="All destinations" aria-haspopup="dialog" aria-expanded={drawer} onClick={() => setDrawer(true)}>
          <Icon name="Ellipsis" className="size-5" />
        </button>
      </div>
    </nav>
    {drawer && <Dialog open onOpenChange={next => { if (!next) close(); }}>
      <DialogContent className="sp-nav-drawer gap-0 p-0" data-desktop={desktop || undefined}
        onEscapeKeyDown={picker.clear} onAfterCloseAutoFocus={restoreFocus}>
        <DialogHeader className="sp-nav-top border-b border-border">
          <DialogTitle>Navigate</DialogTitle>
          <DialogDescription className="sr-only">Find a BB tool or customize the shortcuts.</DialogDescription>
          <button type="button" onClick={() => { dismiss(); nav.actions.openCustomize(); }}>Customize</button>
        </DialogHeader>
        {(desktop || nav.items.length > 8 || !!query) && <div className="sp-app-search">
          <Input type="search" value={query} aria-label="Find a destination" placeholder="Find a destination"
            ref={picker.input} onKeyDown={picker.inputKey} onChange={e => picker.search(e.currentTarget.value)} />
        </div>}
        <div className="sp-nav-scroll" ref={picker.list} onKeyDown={picker.listKey}>
          {pinned.map(item => action(item,"row"))}
          {others.length > 0 && <div className="sp-nav-heading">More in BB</div>}
          {others.map(item => action(item,"row"))}
          {!pinned.length && !others.length && <p role="status" className="p-4 text-sm">No matching destinations.</p>}
          {!desktop && <div className="sp-nav-device"><PhoneComposerSetting /></div>}
        </div>
        <div className="sp-phone-bottom">
          <button type="button" onClick={close}>Close</button>
        </div>
      </DialogContent>
    </Dialog>}
  </>;
}
