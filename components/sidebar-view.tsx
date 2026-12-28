import { useId } from "react";
import { useSidebarView } from "@/hooks/use-sidebar-view";
import { sidebarView } from "@/lib/device-toggle";
import { createTranslator, type Translator } from "@/lib/i18n";
import type { ProjectGrouping } from "@/lib/settings";
import { Icon } from "./ui/icon";

const english = createTranslator("en");
const hints = { channels: "view.channelHint", off: "view.threadHint", tabs: "view.folderHint", headers: "view.headerHint" } as const;
const labels = { channels: "view.projects", off: "view.threads", tabs: "view.folders", headers: "view.headers" } as const;

export function SidebarViewPicker({ shared, t = english.t, compact = false, onChange }: {
  shared: ProjectGrouping;
  t?: Translator["t"];
  compact?: boolean;
  onChange?: () => void;
}) {
  const { grouping, followsDefault } = useSidebarView(shared);
  const hint = useId();
  const legacy = shared === "headers" || shared === "tabs";
  function set(next: "channels" | "off" | "default") {
    sidebarView.set(next === shared || next === "default" ? "default" : next === "channels" ? "projects" : "threads");
    onChange?.();
  }
  return <div className="sp-view-picker" data-quick={compact || undefined}>
    <div role="group" aria-label={t("view.label")} aria-describedby={hint} className="sp-view-switch">
      <button type="button" aria-pressed={grouping === "channels"} onClick={() => set("channels")}
        title={t("view.channelHint")}>
        <Icon name="Folder" aria-hidden="true"/>{t("view.projects")}
      </button>
      <button type="button" aria-pressed={grouping === "off"} onClick={() => set("off")}
        title={t("view.threadHint")}>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M3 5h1m3 0h10M3 10h1m3 0h10M3 15h1m3 0h10"/>
        </svg>{t("view.threads")}
      </button>
    </div>
    <span id={hint} className={compact ? "sr-only" : "sp-view-hint"}>{t(hints[grouping])}</span>
    {(!compact || legacy) && <div className="sp-view-scope">
      <span>{t("view.device")} · {t(labels[grouping])}</span>
      {!followsDefault && <button type="button" onClick={() => set("default")}>{t("view.default")}</button>}
    </div>}
  </div>;
}
