import { useState, type RefObject } from "react";
import { toast } from "sonner";
import { MAX_RULE_ITEMS, type FolderRule } from "@/lib/folders";
import { matchesQuery, type Chat, type Folder } from "@/lib/model";
import { sessionIds } from "@/lib/provider-sessions";
import { useT } from "./chat-context";
import { useFolders } from "./folders-context";
import { withChat } from "./thread-actions";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "./ui/dialog";

export function FolderMembers({ folder, name, rows, rule, sharing, trigger, onClose }: {
  folder: Folder; name: string; rows: readonly Chat[]; rule: FolderRule; sharing: boolean;
  trigger: RefObject<HTMLButtonElement | null>; onClose: () => void;
}) {
  const t = useT();
  const { revision, updateEntry } = useFolders();
  const [base] = useState({ revision, rule });
  const [query, search] = useState("");
  const [picked, pick] = useState(new Map<string, string>());
  const needle = query.trim().toLocaleLowerCase();
  const members = new Set(rule.chats);
  const shown = rows.filter(row => matchesQuery(row, needle)).map(row => ({
    row, added: sessionIds(row.thread).some(alias => members.has(alias)), match: folder.matches(row),
  }));
  const matches = shown.filter(item => item.match && !item.added && !picked.has(item.row.thread.id));
  const selected = rows.filter(row => picked.get(row.thread.id) === row.thread.projectId);
  const stale = revision !== base.revision || selected.length !== picked.size ||
    JSON.stringify(rule) !== JSON.stringify(base.rule);
  const full = members.size + picked.size > MAX_RULE_ITEMS;
  function add() {
    if (!picked.size || full || stale) return;
    const next = selected.reduce((current, row) => withChat(current, row, true), rule);
    updateEntry(folder.entryId, {rule: next}, () => toast.success(t("home.added", {name})));
    onClose();
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="sp-home-dialog" onCloseAutoFocus={event => event.preventDefault()}
      onAfterCloseAutoFocus={() => trigger.current?.focus({preventScroll: true})}>
      <DialogHeader>
        <DialogTitle>{t("home.addChats")}</DialogTitle>
        <DialogDescription>{name}{sharing && " · " + t("home.inherit")}</DialogDescription>
      </DialogHeader>
      <input type="search" className="sp-member-search" aria-label={t("search.label")} value={query}
        placeholder={t("search.placeholder")} onChange={event => search(event.currentTarget.value)} />
      <div className="sp-members">
        {!needle && matches.length > 0 && <button type="button" onClick={() => {
          const next = new Map(picked);
          for (const {row} of matches) next.set(row.thread.id,row.thread.projectId);
          pick(next);
        }}>{t("home.selectMatches", {count:matches.length})}</button>}
        {shown.map(({row, added, match}) => {
          const { id, displayTitle, projectId } = row.thread;
          return <label key={id}>
            <input type="checkbox" disabled={added} checked={added || picked.has(id)}
              onChange={event => {
                const next = new Map(picked);
                if (event.currentTarget.checked) next.set(id, projectId);
                else next.delete(id);
                pick(next);
              }} />
            <span><bdi>{displayTitle}</bdi><small>{row.project?.name}</small></span>
            {(added || match) && <small>{t(added ? "home.member" : "home.filter")}</small>}
          </label>;
        })}
        {!shown.length && <p role="status">{t("search.nothing", {query})}</p>}
      </div>
      {(stale || full) && <p role="alert">{t(stale ? "home.reopen" : "home.full")}</p>}
      <DialogFooter className="sp-home-footer">
        <button type="button" onClick={onClose}>{t("folders.cancel")}</button>
        <button type="button" disabled={stale || full || !picked.size} data-save="" onClick={add}>
          {t("home.addCount", {count: picked.size})}
        </button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
