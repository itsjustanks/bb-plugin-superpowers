// Folder tabs have their own sortable context. Register their actual buttons
// in the chat drag context too, without making them keyboard sort positions.
import { useLayoutEffect, type RefObject } from "react";
import { useDroppable, type CollisionDetection } from "@dnd-kit/core";

const isFolder = (id: string | number) => String(id).startsWith("custom:");

export function FolderDropTarget({ id, list }: { id: string; list: RefObject<HTMLElement | null> }) {
  const { setNodeRef, isOver } = useDroppable({id});
  useLayoutEffect(() => {
    const sidebar = list.current?.closest(".superpowers");
    const button = /^custom:[a-z0-9]{1,40}$/.test(id)
      ? sidebar?.querySelector<HTMLElement>(`[data-sp-folder="${id}"]`) : null;
    setNodeRef(button ?? null);
    if (!button || !isOver) return;
    button.setAttribute("data-folder-target","");
    return () => button.removeAttribute("data-folder-target");
  });
  return null;
}

export const withFolderTargets = (detect: CollisionDetection): CollisionDetection => args => {
  const point = args.pointerCoordinates;
  if (point) {
    // Sticky headers move when the list autoscrolls. Use the visible hit,
    // never a cached rectangle or the clipped end of a scrolling strip.
    const nodes = document.elementsFromPoint?.(point.x, point.y) ?? [];
    const front = nodes.find(n => !n.closest("[data-row-lifted]"));
    const button = front?.closest<HTMLElement>("[data-sp-folder]");
    const id = button?.dataset.spFolder;
    if (button && id && args.droppableContainers.some(d => d.id === id && d.node.current === button)) {
      return [{ id }];
    }
  }
  return detect({ ...args, droppableContainers: args.droppableContainers.filter(d => !isFolder(d.id)) });
};
