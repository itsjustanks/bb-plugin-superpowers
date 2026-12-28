import { useEffect, useRef, useState } from "react";
import type { PluginSidebarProject } from "@get-bb/plugin-sdk/app";
import { type Chat, type Folder } from "@/lib/model";
import type { ChatActivity } from "@/lib/chat-activity";
import { wholeProjects, type FolderBrief } from "@/lib/folder-brief";
import { useT } from "./chat-context";
import { briefRequest } from "./folder-brief-request";
import { FolderGlyph } from "./folder-glyph";
import { FolderMenu, useFolderLabel } from "./folder-menu";
import { useFolders } from "./folders-context";
import { RequestIcon } from "./focus-views";
import { useFolderStrip } from "./folder-tabs";
import { FolderMembers } from "./folder-members";
import { EditBrief } from "./folder-brief-editor";
import { Icon } from "./ui/icon";
import "./folder-home.css";

function Glyph({folder}:{folder:Folder}) {
  const label = useFolderLabel();
  return <FolderGlyph kind="custom" icon={folder.icon} color={folder.color} folderId={folder.id}
    colorProjectId={folder.linkedProjectId} label={label(folder)} ring={false} size="sm" />;
}

export function FolderShelf({ folders, rows, active, select }: {
  folders: readonly Folder[]; rows: readonly Chat[]; active: string; select: (id:string) => void;
}) {
  const label = useFolderLabel();
  const t = useT();
  const strip = useFolderStrip(active, folders.length);
  return <nav {...strip} className="sp-folder-shelf chat-tab-strip" aria-label={t("home.folders")}>
    {folders.map(folder => <FolderMenu key={folder.id} folder={folder} rows={rows}>
      <button type="button" data-sp-folder={folder.id} aria-pressed={active === folder.id}
        title={label(folder)} onClick={() => select(active === folder.id ? "all" : folder.id)}>
        <Glyph folder={folder} />
        <span>{label(folder)}</span>
        {folder.badge > 0 && <small>{folder.badge}</small>}
      </button>
    </FolderMenu>)}
  </nav>;
}

export function FolderHome({ folder, rows, activity, projects }: {
  folder: Folder; rows: readonly Chat[]; activity: ChatActivity; projects: readonly PluginSidebarProject[];
}) {
  const t = useT();
  const name = useFolderLabel()(folder);
  const { layout, revision, openEditor } = useFolders();
  const folderId = folder.entryId;
  const rule = layout.entries.find(e => e.id === folderId)?.rule;
  const [brief, setBrief] = useState<FolderBrief | null>();
  const [editing, edit] = useState(false);
  const [picking, pick] = useState(false);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const [retry, refresh] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (editing) return;
    const controller = new AbortController();
    briefRequest({ action:"read", folderId },controller.signal)
      .then(value => { if (!controller.signal.aborted) setBrief(value); })
      .catch(() => { if (!controller.signal.aborted) setBrief(null); });
    return () => controller.abort();
  }, [folderId, revision, retry, editing]);
  if (!rule) return null;
  const members = new Set(rows.filter(folder.matches).map(row => row.thread.id));
  const waiting = activity.needs.slice(0,activity.required).filter(item => members.has(item.root.thread.id)).length;
  const working = activity.activity.filter(item => item.reason === "working" && members.has(item.root.thread.id)).length;
  const waitingText = t("status.waiting") + " " + waiting;
  const workingText = t("focus.workingCount", {count:working});
  const allProjects = wholeProjects(rule);
  const targets = projects.filter(project => allProjects.includes(project.id));
  const canEdit = !!brief;
  return <section className="sp-folder-home" aria-label={t("home.label",{name})}>
    <div className="sp-home-title">
      <Glyph folder={folder} />
      <div>
        <h3 title={name}>{name}</h3>
        <small className="sp-home-stats">
          <span>{t("folders.count",{count:members.size})}</span>
          {waiting > 0 && <span role="img" data-lane="attention" title={waitingText} aria-label={waitingText}>
            <RequestIcon /> {waiting}
          </span>}
          {working > 0 && <span role="img" data-lane="working" title={workingText} aria-label={workingText}>
            <i aria-hidden="true" className="chat-spinner" /> {working}
          </span>}
        </small>
      </div>
      <button type="button" ref={addTrigger} aria-haspopup="dialog" title={t("home.addChats")}
        aria-label={t("home.addChats")} onClick={() => pick(true)}>
        <Icon name="Plus" className="size-4" />
      </button>
      <button type="button" title={t("folders.editOne")} aria-label={t("folders.editOne")} onClick={() => openEditor(folderId)}>
        <Icon name="Settings" className="size-4" />
      </button>
    </div>
    <button type="button" ref={trigger} className="sp-home-summary" aria-haspopup={canEdit ? "dialog" : undefined}
      aria-disabled={brief === undefined} onClick={() => {
        if (canEdit) edit(true);
        else if (brief === null) refresh(n=>n+1);
      }}>
      <span>{brief === null ? t("home.unavailable") : t("home.brief")}
        {brief?.revision && <small data-on={brief.enabled || undefined}>
          {t(brief.enabled ? "home.on" : "home.off")}
        </small>}
        <Icon name="ChevronRight" className="size-3 shrink-0" />
      </span>
      {brief?.text ? <bdi>{brief.text}</bdi> : brief && <bdi>{t("home.hint")}</bdi>}
    </button>
    {picking && <FolderMembers {...{folder, name, rows, rule}} trigger={addTrigger}
      sharing={!!brief?.enabled} onClose={() => pick(false)} />}
    {editing && brief && <EditBrief {...{ folderId, name, rule, brief, revision, targets, trigger }}
      onSaved={setBrief} onClose={() => edit(false)} />}
  </section>;
}
