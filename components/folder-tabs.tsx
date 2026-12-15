// Folder tabs above the list, in the user's order and dragged to reorder,
// with the button that opens the folder editor at the end.
// The strip scrolls sideways (a mouse wheel scrolls it too), fades an edge
// while there is more that way, and keeps the active tab in view.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DndContext } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext } from "@dnd-kit/sortable";

import { Icon } from "@/components/ui/icon";
import { folderBlocks, type Chat, type Folder, type FolderId } from "@/lib/model";
import { cn } from "@/lib/utils";
import { useT } from "./chat-context";
import { FolderMenu, useFolderLabel } from "./folder-menu";
import { useFolderDnd, useFolders } from "./folders-context";
import { SortableBlock } from "./sortable-block";

// Move only the strip. A full scrollIntoView can move the chat list
// behind the sticky header. Leave room for the fade on touch layouts.
function revealFolder(strip: HTMLElement, tab: HTMLElement, compact: boolean) {
  const item = tab.getBoundingClientRect(), edge = strip.getBoundingClientRect();
  if (!edge.width || !item.width) return;
  const inset = compact ? Math.min(12, Math.max(0, (edge.width - item.width) / 2)) : 0;
  const gap = compact ? inset : 6;
  if (item.left < edge.left + inset || item.width > edge.width)
    strip.scrollLeft = Math.max(0, strip.scrollLeft + item.left - edge.left - gap);
  else if (item.right > edge.right - inset)
    strip.scrollLeft += item.right - edge.right + gap;
}

export function FolderTabs({
  leading,
  trailing,
  compact = false,
  folders,
  rows,
  active,
  onSelect,
}: {
  leading?: ReactNode;
  trailing?: ReactNode;
  compact?: boolean;
  folders: readonly Folder[];
  rows: readonly Chat[];
  active: FolderId;
  onSelect: (id: FolderId) => void;
}) {
  const t = useT();
  const label = useFolderLabel();
  const { openEditor } = useFolders();
  const stripRef = useRef<HTMLElement>(null);
  const dnd = useFolderDnd("horizontal");
  const blocks = folderBlocks(folders);

  // A vertical wheel scrolls the strip sideways; React's onWheel is passive.
  useEffect(() => {
    const strip = stripRef.current;
    if (strip === null || compact) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      if (strip.scrollWidth <= strip.clientWidth) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      const left = strip.scrollLeft;
      strip.scrollLeft += event.deltaY;
      if (strip.scrollLeft !== left) event.preventDefault();
    };
    strip.addEventListener("wheel", onWheel, { passive: false });
    return () => strip.removeEventListener("wheel", onWheel);
  }, [compact]);

  // Fade an edge only while there is more to scroll that way.
  const [overflow, setOverflow] = useState({ start: false, end: false });
  useEffect(() => {
    const strip = stripRef.current;
    if (strip === null) return;
    const update = () => {
      const start = strip.scrollLeft > 1;
      const end = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
      setOverflow((current) => (current.start === start && current.end === end ? current : { start, end }));
    };
    update();
    strip.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(strip);
    return () => {
      strip.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [folders.length]);

  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !tab) return;
    const reveal = () => {
      const focused = compact ? strip.querySelector<HTMLElement>("button:focus-visible") : null;
      revealFolder(strip, focused ?? tab, compact);
    };
    reveal();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
    observer?.observe(strip);
    return () => observer?.disconnect();
  }, [active, compact, folders.length]);

  const edit = (
    <button
      type="button"
      title={t("folders.edit")}
      aria-label={t("folders.edit")}
      onClick={() => openEditor(null)}
      className={leading ? "sp-strip-button" : "chat-tab-hit chat-tab-hit-square relative grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:pointer-coarse:size-8"}
    >
      <Icon name={leading ? "Settings" : "SlidersHorizontal"} className="size-4" />
    </button>
  );
  const strip = (
    <nav
      ref={stripRef}
      onFocus={compact ? event => {
        const tab = event.target;
        if (tab.matches("button:focus-visible")) revealFolder(event.currentTarget, tab, true);
      } : undefined}
      aria-label={t("folder.tabs")}
      data-fade-start={overflow.start || undefined}
      data-fade-end={overflow.end || undefined}
      className={cn(
        "chat-tab-strip flex min-w-0 gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        leading ? "flex-1 items-center px-1 py-1" : "px-2 pb-2 pt-1.5",
      )}
    >
      <DndContext {...dnd.dndContextProps}>
        <SortableContext
          items={blocks.filter((block) => block.entryId !== "all").map((block) => block.entryId)}
          strategy={horizontalListSortingStrategy}
        >
          {blocks.map((block) => (
            <SortableBlock
              key={block.entryId}
              id={block.entryId}
              fixed={block.entryId === "all"}
              className="flex shrink-0 gap-1.5 rounded-full"
            >
              {block.folders.map((folder) => {
                const selected = folder.id === active;
                return (
                  <FolderMenu key={folder.id} folder={folder} rows={rows}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onSelect(folder.id)}
                      className={cn(
                        "chat-tab-hit relative flex h-6 max-w-40 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full px-2.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:pointer-coarse:h-8 max-md:pointer-coarse:px-3",
                        selected
                          ? "bg-foreground text-background"
                          : "bg-sidebar-accent/70 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                      )}
                    >
                      {folder.lane !== null ? (
                        <span
                          data-lane={folder.lane}
                          aria-hidden="true"
                          className="chat-lane-dot size-1.5 shrink-0 rounded-full"
                        />
                      ) : null}
                      <span className="truncate">{label(folder)}</span>
                      {folder.lane !== null ? (
                        <span className="sr-only">
                          {`, ${t(folder.lane === "attention" ? "folder.hasWaiting" : "folder.hasWorking")}`}
                        </span>
                      ) : null}
                      {folder.badge > 0 ? (
                        <span
                          className={cn(
                            "flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums max-md:pointer-coarse:h-5 max-md:pointer-coarse:min-w-5 max-md:pointer-coarse:text-[11px]",
                            selected ? "bg-background text-foreground" : "bg-muted-foreground/20",
                          )}
                        >
                          {folder.badge}
                        </span>
                      ) : null}
                    </button>
                  </FolderMenu>
                );
              })}
            </SortableBlock>
          ))}
        </SortableContext>
      </DndContext>
      {leading ? null : edit}
    </nav>
  );
  return leading ? (
    <div className="sp-strip">
      {leading}
      {strip}
      {trailing}
      {edit}
    </div>
  ) : strip;
}
