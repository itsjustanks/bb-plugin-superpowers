import { useSyncExternalStore } from "react";
import { sidebarView } from "@/lib/device-toggle";
import type { ProjectGrouping } from "@/lib/settings";

/** Resolve the list and the chat ribbon from one preference across BB roots. */
export function useSidebarView(shared: ProjectGrouping) {
  const view = useSyncExternalStore(sidebarView.subscribe, sidebarView.get, sidebarView.defaultValue);
  const grouping: ProjectGrouping = view === "projects" ? "channels" : view === "threads" ? "off" : shared;
  return { grouping, followsDefault: view === "default" };
}
