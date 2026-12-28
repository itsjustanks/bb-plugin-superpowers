import { useState, type RefObject } from "react";
import type { PluginSidebarProject } from "@get-bb/plugin-sdk/app";
import type { FolderRule } from "@/lib/folders";
import { BRIEF_LIMIT, type FolderBrief } from "@/lib/folder-brief";
import { cleanLesson, invalidLesson, LESSON_LIMIT } from "@/lib/thread-context";
import { useT } from "./chat-context";
import { briefRequest } from "./folder-brief-request";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "./ui/dialog";

export function EditBrief({ folderId, name, rule, brief, revision, targets, trigger, onSaved, onClose }: {
  folderId:string; name:string; rule:FolderRule; brief:FolderBrief; revision:number;
  targets: readonly PluginSidebarProject[]; trigger:RefObject<HTMLButtonElement|null>;
  onSaved: (value:FolderBrief) => void; onClose: () => void;
}) {
  const t = useT();
  const [base] = useState({revision,rule});
  const [text, change] = useState(brief.text);
  const [share, setShare] = useState(brief.enabled);
  const [all, setAll] = useState(targets.length > 0 && targets.every(p => brief.projects.includes(p.id)));
  const [error, warn] = useState("");
  const [busy, saving] = useState(false);
  const [clearing, clear] = useState(false);
  const value = cleanLesson(text);
  const invalid = !!invalidLesson({doing:value, avoid:""});
  const changed = revision !== base.revision || JSON.stringify(rule) !== JSON.stringify(base.rule);
  const manual = new Set(rule.chats.filter(id => !rule.excludeChats.includes(id)));
  async function submit(remove = false) {
    if (changed || busy || (!remove && (!value || invalid))) return;
    saving(true);
    warn("");
    try {
      const next = await briefRequest(remove && brief.revision
        ? {action:"clear", folderId, expected:brief.revision}
        : {action:"save", folderId, text:value, expected:brief.revision, layoutRevision:base.revision,
            enabled:share, projects:share && all ? targets.map(p=>p.id) : []});
      onSaved(next);
      onClose();
    } catch (e) {
      warn(t(e instanceof Error && e.message === "409" ? "home.changed" : "home.failed"));
      saving(false);
    }
  }
  return <Dialog open onOpenChange={open=>{ if (!open && !busy) onClose(); }}>
    <DialogContent className="sp-home-dialog" onCloseAutoFocus={e => e.preventDefault()}
      onAfterCloseAutoFocus={() => trigger.current?.focus({preventScroll:true})}>
      <DialogHeader>
        <DialogTitle>{t("home.brief")}</DialogTitle>
        <DialogDescription>{name}</DialogDescription>
      </DialogHeader>
      <div className="sp-home-body">
        <label>
          <span>{t("home.purpose")}<small>{text.length}/{LESSON_LIMIT}</small></span>
          <textarea value={text} disabled={busy} maxLength={LESSON_LIMIT} rows={3} placeholder={t("home.example")}
            aria-invalid={invalid} onChange={e => change(e.currentTarget.value)} />
        </label>
        <label className="sp-home-check">
          <input type="checkbox" checked={share} disabled={busy || !brief.canShare} onChange={e=>setShare(e.currentTarget.checked)} />
          <span>{t("home.share")}<small>{t("home.scope",{count:manual.size})}</small></span>
        </label>
        {!!targets.length && share && <label className="sp-home-check">
          <input type="checkbox" checked={all} disabled={busy} onChange={e=>setAll(e.currentTarget.checked)} />
          <span>{t("home.project")}<small>{targets.map(p=>p.name).join(", ")}</small></span>
        </label>}
        <p>{t(brief.canShare ? "home.session" : "home.unsupported",{count:BRIEF_LIMIT})}</p>
        {(invalid || error || changed) && <p role="alert">{invalid ? t("home.secret") : changed ? t("home.changed") : error}</p>}
      </div>
      <DialogFooter className="sp-home-footer">
        {brief.revision && <button type="button" data-remove="" disabled={busy || changed}
          onClick={() => clearing ? void submit(true) : clear(true)}>
          {t(clearing ? "home.confirm" : "home.remove")}</button>}
        <button type="button" disabled={busy} onClick={onClose}>{t("folders.cancel")}</button>
        <button type="button" data-save="" disabled={busy || invalid || !value || changed}
          onClick={()=>void submit()}>{t("home.save")}</button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
