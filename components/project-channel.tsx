import { useId, type CSSProperties, type ReactNode } from "react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Icon } from "@/components/ui/icon";
import { ActivitySheet } from "./activity-sheet";
import { SidebarRun, sidebarWorker } from "./sidebar-run";
import { ChatMenu } from "./chat-menu";
import { providerLabel } from "@/lib/provider-sessions";
import { orchestratorTitle } from "@/lib/project-leads";
import { swatch } from "@/lib/colors";
import { mostUrgentLane, type ProjectGroup } from "@/lib/model";
import type { PluginSidebarProject } from "@get-bb/plugin-sdk/app";
import { useSidebarLeads } from "@/hooks/use-project-leads";
import { useT } from "./chat-context";
import { ProjectColorSubmenu, useProjectColors } from "./project-colors";
import type { FollowUp } from "@/lib/chat-activity";

type ChannelProps = {
  desktopNow?: number;
  followUp?: FollowUp;
  followUps?: ReadonlyMap<string,FollowUp>;
  group: ProjectGroup;
  collapsed: boolean;
  sticky: boolean;
  activeThreadId: string | null;
  onOpen: (id: string, split: boolean) => void;
  open: () => void;
  overview: () => void;
  add?: (projectId:string) => void;
  toggle: () => void;
  children: ReactNode;
};

// These rows belong to the sidebar, never to BB's chat or drag registries.
export function ProjectChannel({group,desktopNow,followUp,followUps,collapsed,sticky,activeThreadId,onOpen,open,overview,toggle,children,add}: ChannelProps) {
  const t = useT();
  const tree = useId();
  const summary = useId();
  const { project, chats, key, main } = group;
  const directory=useSidebarLeads();
  const lead=directory?.error ? undefined : directory?.leads?.get(key);
  const pins = key === "pinned";
  const accent = swatch(useProjectColors().colorOf(project?.id ?? null, key));
  const name = pins ? t("folder.pinned") : project === null ? t("folder.other")
    : project.isPersonal ? t("folder.personal") : project.name;
  const start=project && directory?.leads && !directory.error && !lead;
  const destination=lead ? t("project.lead",{title:lead.thread.displayTitle}) : start ? t("project.start",{name}) : null;
  const members = [...(main ? [main] : []), ...chats, ...group.shortcuts ?? []];
  const selected = !!lead && lead.thread.id === activeThreadId;
  const active = selected || (collapsed && main?.children.some(t => t.id === activeThreadId));
  const hint = followUp && main?.thread.id === lead?.thread.id
    ? t(followUp === "suggestion" ? "focus.suggestion" : "row.draft") : null;
  const unread = members.reduce((total,c) => total + c.unreadIds.length,0);
  const lane = mostUrgentLane(members);
  // The name already opens the project orchestrator. Only count conversations revealed by the arrow.
  const listed=[...main?.children ?? [], ...chats.flatMap(row=>[row.thread,...row.children])];
  const extra=listed.length;
  const expands = extra > 0;
  const busy = lane === "attention" || lane === "working";
  const status = busy ? t(lane === "attention" ? "status.waiting" : "status.working") :
    selected && !hint ? t("project.role") : null;
  const worker = lane === "working" && project
    ? sidebarWorker(members.flatMap(chat=>[chat.thread,...chat.children]),activeThreadId) : undefined;
  const named=worker && worker.id!==lead?.thread.id;
  const label = t(collapsed ? "folder.expand" : "folder.collapse", { name });
  const count = extra ? t("project.threads", {count:extra}) : main ? null : t("project.outside");
  const button = (
    <button type="button" data-channel-name="" data-sp-peek={worker?.id ?? main?.thread.id} data-chat-id={main?.thread.id} aria-current={active && main ? "page" : undefined}
      aria-label={project ? t("project.open",{name}) : label}
      aria-expanded={project ? undefined : !collapsed} aria-describedby={worker ? summary+" "+summary+"-work" : summary}
      disabled={!!project && directory?.isLoading} aria-busy={!!project && directory?.isLoading || undefined}
      title={[destination || (project ? t("project.open",{name}) : label), count, unread && t("project.unread",{count:unread})].filter(Boolean).join(" · ")} onClick={project ? open : toggle}>
      <span className="sp-channel-icon" aria-hidden="true">
        <Icon name={pins ? "Pin" : "Folder"}/>
        {busy && !worker && <span data-lane={lane} className="chat-lane-dot chat-pulse"/>}
      </span>
      <span className="sp-channel-label">{name}
        {start && <span aria-hidden="true">{t("project.startLead")}</span>}
        {worker ? <span className="sp-channel-meta" id={summary+"-work"}>
          <SidebarRun thread={worker} selected={worker.id===activeThreadId} now={desktopNow ?? 0}
            named={!!named}/>
        </span> : lead && <span aria-hidden="true" className="sp-channel-meta">
          {hint && <><strong data-follow-up={followUp}>{hint}</strong> · </>}
          {[status, !(busy && hint) && providerLabel(lead.thread.providerId)].filter(Boolean).join(" · ")}
          {!selected && !hint && lead.thread.displayTitle!==name && lead.thread.displayTitle!==orchestratorTitle(name) && <> · <bdi>{lead.thread.displayTitle}</bdi></>}
        </span>}
      </span>
      {main?.thread.isPinned && <span className="sp-channel-pin" aria-hidden="true"><Icon name="Pin"/></span>}
      {worker && hint && <span className="sp-channel-pin" aria-label={hint} title={hint}>
        <Icon name={followUp==="suggestion"?"Sparkles":"Edit"}/></span>}
      {!project && expands ? <span className="sp-channel-count" aria-hidden="true">{extra}</span> :
        !expands && !!unread && <span className="sp-channel-unread" aria-hidden="true"/>}
      {!project && <span className="sp-channel-caret" aria-hidden="true">
          <Icon name={collapsed ? "ChevronRight" : "ChevronDown"}/>
        </span>}
      <span id={summary} className="sr-only">{[destination, hint, count, unread && t("project.unread",{count:unread}),
        busy && (lane === "working" ? t("status.working") : t("folder.hasWaiting"))].filter(Boolean).join(", ")}</span>
    </button>
  );
  return (
    <section data-sp-channel={key} data-expanded={!collapsed && expands || undefined}
      style={{"--sp-channel-accent":accent} as CSSProperties}>
      <div className="sp-channel-row" data-current={active || undefined} data-lead-active={selected || undefined} data-sticky={sticky || undefined}>
        {main ? <ChatMenu row={main} onOpen={onOpen} onProject={overview}>{button}</ChatMenu> : project ? <ContextMenu>
          <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
          <ContextMenuContent className="min-w-52">
            <ContextMenuItem onSelect={overview}><Icon name="Folder"/>{t("project.overview")}</ContextMenuItem>
            <ProjectColorSubmenu projectId={project.id}/>
          </ContextMenuContent>
        </ContextMenu> : button}
        {project && add && <button type="button" className="sp-channel-add" aria-label={t("project.newThread",{name})}
          title={t("project.newThread",{name})} onClick={()=>add(project.id)}><Icon name="Plus"/></button>}
        {project && expands && <ActivitySheet title={name} subtitle={t("project.threads",{count:extra})}
          badge={!!unread} threads={listed} followUps={followUps} onOpen={onOpen}>
          <span aria-hidden="true"><Icon name="MessageSquare"/>{extra}</span>
        </ActivitySheet>}
        {project && expands ? <button type="button" className="sp-channel-toggle" aria-label={label}
          aria-controls={collapsed ? undefined : tree} aria-expanded={!collapsed} onClick={toggle}>
          <Icon name={collapsed ? "ChevronRight" : "ChevronDown"}/>
        </button> : null}
      </div>
      {!collapsed && expands && <ul id={tree} className="sp-channel-rows space-y-px" data-branch={!!main?.children.length || undefined}>{children}</ul>}
    </section>
  );
}

// Keep projects without an active chat reachable without filling the list
// with empty channels or launching an agent during sidebar hydration.
export function UnstartedProjects({projects,start,overview}: {
  projects:PluginSidebarProject[];start:(id:string)=>void;overview:(id:string)=>void;
}) {
  const t=useT();
  if (!projects.length) return null;
  return <details className="sp-unused-projects">
    <summary><Icon name="ChevronRight"/><span>{t("project.unused")}</span>{projects.length}</summary>
    {projects.map(project=>{
      const name=project.isPersonal?t("folder.personal"):project.name;
      return <div key={project.id}>
        <button title={t("project.start",{name})} type="button" onClick={()=>start(project.id)}>
          <Icon name="Folder"/><span>{name}</span>
        </button>
        <button aria-label={t("project.open",{name})} title={t("project.overview")} type="button"
          onClick={()=>overview(project.id)}><Icon name="Layers"/></button>
      </div>;
    })}
  </details>;
}
