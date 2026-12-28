// Folder tabs above the list, in the user's order and dragged to reorder,
// with the button that opens the folder editor at the end.
// The strip scrolls sideways (a mouse wheel scrolls it too), fades an edge
// while there is more that way, and keeps the active tab in view.
import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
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
// behind the sticky header. Leave room for the fade at either edge.
function revealFolder(strip: HTMLElement, tab: HTMLElement) {
  const item = tab.getBoundingClientRect(), edge = strip.getBoundingClientRect();
  if (!edge.width || !item.width) return;
  const inset = Math.min(12, Math.max(0, (edge.width - item.width) / 2));
  if (item.left < edge.left + inset || item.width > edge.width)
    strip.scrollLeft = Math.max(0, strip.scrollLeft + item.left - edge.left - inset);
  else if (item.right > edge.right - inset)
    strip.scrollLeft += item.right - edge.right + inset;
}

/** Custom folder shortcuts and the full folder list use the same scroll and keyboard behavior. */
export function useFolderStrip(active: string, count: number, compact = false) {
  const stripRef = useRef<HTMLElement>(null);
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
  }, [count]);

  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !tab) return;
    const focused = () => strip.querySelector<HTMLElement>("button:focus-visible");
    revealFolder(strip, focused() ?? tab);
    let width = strip.clientWidth;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      const previous = width;
      width = strip.clientWidth;
      const target = focused();
      if (target || !previous) return revealFolder(strip, target ?? tab);
      if (width >= previous) return;
      // Back to top narrows the strip. Keep a previously visible selection
      // in view, but don't undo a swipe to another part of the folder list.
      const left = strip.getBoundingClientRect().left;
      const item = tab.getBoundingClientRect();
      if (item.left >= left - 1 && item.right <= left + previous + 1) revealFolder(strip, tab);
    });
    observer?.observe(strip);
    return () => observer?.disconnect();
  }, [active, compact, count]);

  return {
    ref: stripRef,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const tab = event.target;
      if (tab.matches("button:focus-visible")) revealFolder(event.currentTarget, tab);
    },
    "data-fade-start": overflow.start || undefined,
    "data-fade-end": overflow.end || undefined,
  };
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
  const stripProps = useFolderStrip(active, folders.length, compact);
  const dnd = useFolderDnd("horizontal");
  const blocks = folderBlocks(folders);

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
  // The offscreen status labels are absolutely positioned. Keep their
  // containing block inside this scroller so BB's entire drawer can't pan.
  const strip = (
    <nav
      {...stripProps}
      aria-label={t("folder.tabs")}
      className={cn(
        "chat-tab-strip relative flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        leading ? "flex-1 px-0.5" : "px-2 pb-1",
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
              className="flex shrink-0 items-center gap-1 rounded-full"
            >
              {block.folders.map((folder) => {
                const selected = folder.id === active;
                return (
                  <FolderMenu key={folder.id} folder={folder} rows={rows}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      data-sp-folder={folder.kind === "custom" ? folder.id : undefined}
                      onClick={() => onSelect(folder.id)}
                      className="sp-folder-target flex shrink-0 cursor-pointer select-none items-center rounded-full outline-none"
                    >
                      <span className={cn(
                        "sp-folder-pill flex min-w-0 flex-1 items-center justify-center rounded-full transition-colors",
                        selected ? "bg-foreground text-background" : "bg-sidebar-accent/70 text-muted-foreground",
                      )}>
                        {folder.lane !== null ? (
                          <span
                            data-lane={folder.lane}
                            aria-hidden="true"
                            className="chat-lane-dot size-[5px] shrink-0 rounded-full"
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
                              "sp-tab-count flex shrink-0 items-center justify-center rounded-full font-semibold tabular-nums",
                              selected ? "bg-background text-foreground" : "bg-muted-foreground/20",
                            )}
                          >
                            {folder.badge}
                          </span>
                        ) : null}
                      </span>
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
