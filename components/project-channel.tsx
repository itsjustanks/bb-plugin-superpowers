import { useId, type CSSProperties, type ReactNode } from "react";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Icon } from "@/components/ui/icon";
import { swatch } from "@/lib/colors";
import { mostUrgentLane, type ProjectGroup } from "@/lib/model";
import { useT } from "./chat-context";
import { ProjectColorSubmenu, useProjectColors } from "./project-colors";

type ChannelProps = {
  group: ProjectGroup;
  collapsed: boolean;
  sticky: boolean;
  open: () => void;
  toggle: () => void;
  children: ReactNode;
};

// These rows belong to the sidebar, never to BB's chat or drag registries.
export function ProjectChannel({group,collapsed,sticky,open,toggle,children}: ChannelProps) {
  const t = useT();
  const tree = useId();
  const summary = useId();
  const { project, chats, key } = group;
  const pins = key === "pinned";
  const accent = swatch(useProjectColors().colorOf(project?.id ?? null, key));
  const name = pins ? t("folder.pinned") : project === null ? t("folder.other")
    : project.isPersonal ? t("folder.personal") : project.name;
  const members = group.shortcuts ? chats.concat(group.shortcuts) : chats;
  const unread = members.reduce((total,c) => total + c.unreadIds.length,0);
  const lane = mostUrgentLane(members);
  const total = members.reduce((total,c) => total + 1 + c.children.length,0);
  const expands = chats.length > 0;
  const busy = lane === "attention" || lane === "working";
  const label = t(collapsed ? "folder.expand" : "folder.collapse", { name });
  const count = total ? t("project.chats", {count:total}) : t("project.outside");
  const button = (
    <button type="button" data-channel-name="" aria-label={project ? t("project.open",{name}) : label}
      aria-expanded={project ? undefined : !collapsed} aria-describedby={summary}
      title={[project ? t("project.open",{name}) : label, count, unread && t("project.unread",{count:unread})].filter(Boolean).join(" · ")} onClick={project ? open : toggle}>
      <span className="sp-channel-icon" aria-hidden="true">
        <Icon name={pins ? "Pin" : "Folder"}/>
        {busy && <span data-lane={lane} className="chat-lane-dot chat-pulse"/>}
      </span>
      <span className="sp-channel-label">{name}</span>
      <span className="sp-channel-count" data-unread={!!unread || undefined} aria-hidden="true">
        {total ? total : <Icon name="Pin"/>}
      </span>
      {(!project || !expands) && <span className="sp-channel-caret" aria-hidden="true">
          <Icon name={project || collapsed ? "ChevronRight" : "ChevronDown"}/>
        </span>}
      <span id={summary} className="sr-only">{[count, unread && t("project.unread",{count:unread}),
        busy && (lane === "working" ? t("status.working") : t("folder.hasWaiting"))].filter(Boolean).join(", ")}</span>
    </button>
  );
  return (
    <section data-sp-channel={key} data-expanded={!collapsed && expands || undefined}
      style={{"--sp-channel-accent":accent} as CSSProperties}>
      <div className="sp-channel-row" data-sticky={sticky || undefined}>
        {project ? <ContextMenu>
          <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
          <ContextMenuContent className="min-w-52"><ProjectColorSubmenu projectId={project.id}/></ContextMenuContent>
        </ContextMenu> : button}
        {project && expands ? <button type="button" className="sp-channel-toggle" aria-label={label}
          aria-controls={collapsed ? undefined : tree} aria-expanded={!collapsed} onClick={toggle}>
          <Icon name={collapsed ? "ChevronRight" : "ChevronDown"}/>
        </button> : null}
      </div>
      {!collapsed && expands && <ul id={tree} className="sp-channel-rows space-y-px">{children}</ul>}
    </section>
  );
}
