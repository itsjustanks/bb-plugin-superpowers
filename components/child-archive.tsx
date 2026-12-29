import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useProjectLeads } from "@/hooks/use-project-leads";
import { projectOrchestratorLabel } from "./project-lead";
import { useHeaderActions } from "@/hooks/use-header-actions";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { beforeOpen } from "@/lib/visits";
import { reasonFor, isDecision } from "@/lib/chat-activity";
import { experimental_useSidebarThreads, useBbNavigate, useSdk, useSettings, useSidebarThreadDraftIds } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { SessionBrowser } from "./session-browser";
import { useProviderSessions } from "@/hooks/use-provider-sessions";
import { earlier, sessionIds, sessionOf, validateLinks } from "@/lib/provider-sessions";
import { ChildBrowser } from "./child-browser";
import { Icon } from "./ui/icon";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { archiveNotice, archiveReviewed, directChildren, reviewChild, sidebarReason, type Child, type Parent, type Review } from "../lib/child-archive";

const active = { experimental_lifecycles: ["active"] } as const;
const label = "Archive child threads";
type Location = { threadId: string; projectId: string };

// A header belongs to a pane. No shared global state between panes or parents.
export function ChildArchiveBar(props: Location) {
  const { values } = useSettings();
  if (values?.childArchiveBar === false) return null;
  return <Header key={props.threadId} {...props} />;
}

function Header({ threadId, projectId }: Location) {
  const { threads, status, projects } = experimental_useSidebarThreads(active);
  const navigate = useBbNavigate();
  const { values } = useSettings();
  const { projected, links, setSeparate } = useProviderSessions(threads, values?.groupProviderSwitches !== false && values?.foldChildren !== false);
  const [panel, setPanel] = useState<"sessions" | "archive" | "children" | "siblings" | null>(null);
  const [childId, setChildId] = useState<string>();
  const opener = useRef<HTMLButtonElement | null>(null);
  const parent = { id: threadId, projectId };
  // Browsing follows the displayed hierarchy. Archive always operates on
  // native direct children, with switched conversations protected.
  const children = directChildren(parent, projected).filter(t => !earlier(t));
  const native = directChildren(parent, threads);
  const count = children.length;
  const current = projected.find(t => t.id === threadId);
  const groupIds = new Set(current ? sessionIds(current) : []);
  const nearby = validateLinks(threads, links).filter(edge => groupIds.has(edge.from) || groupIds.has(edge.to));
  const connected = new Set(nearby.flatMap(l => [l.from, l.to]));
  const sessions = threads.filter(t => connected.has(t.id)).sort((a,b) => b.createdAt - a.createdAt);
  const ancestor = current?.parentThreadId
    ? projected.find(t => t.id === current.parentThreadId && t.id !== current.id && !t.isHidden && !t.isArchived)
    : undefined;
  const inProject = status === "ready" && current?.projectId === projectId && !current.isHidden &&
    !current.isArchived && current.archivedAt == null && ancestor?.projectId === projectId &&
    projects.some(p => p.id === projectId);
  const directory = useProjectLeads(threads, values?.assistantThreadId, inProject, projects);
  const lead = inProject && !directory.error ? directory.leads?.get(projectId)?.thread : undefined;
  const siblings = ancestor && !count && current && !earlier(current) ? directChildren(ancestor, projected).filter(t => !earlier(t)) : [];
  const visible = status !== "error" && !!(count || ancestor || sessions.length);
  const browse = count > 0 || siblings.length > 1;
  const { marker, enabled, target, wide } = useHeaderActions(visible && !lead, !browse && !!ancestor && sessions.length > 0, count ? threadId : null);
  const scope = usePortalScopeProps();
  const controls = useRef<HTMLDivElement>(null);
  const inline = target !== null;
  if (!panel && !visible) return null;
  const launch = (button: HTMLButtonElement, next: NonNullable<typeof panel>) => {
    opener.current = button;
    setChildId(undefined);
    setPanel(next);
  };
  const restoreFocus = () => {
    const original = opener.current;
    // A rotation or pointer change can move the trigger while the sheet is open.
    if (!original) return;
    const button = original.isConnected ? original :
      controls.current?.querySelector<HTMLButtonElement>(".sp-browse-children") ?? controls.current?.querySelector("button");
    if (button?.isConnected && !button.closest('[aria-hidden="true"], [inert]')) button.focus({ preventScroll: true });
  };
  const close = () => {
    const anchor = opener.current;
    setPanel(null);
    // The compact drawer unmounts before Radix can restore focus.
    anchor?.ownerDocument.defaultView?.requestAnimationFrame?.(() => {
      if (opener.current === anchor && anchor.ownerDocument.activeElement === anchor.ownerDocument.body) restoreFocus();
    });
  };
  const inBrowser = inline && browse;
  const related = count ? children : siblings;
  const waiting = related.filter(item => isDecision(reasonFor(item))).length;
  const working = !waiting && related.some(item => reasonFor(item) === "working");
  const number = related.length;
  const statusText = waiting ? `, ${waiting} needs you` : working ? ", working" : "";
  const badge = inBrowser && <span className="sp-family">
    <Icon name="GitBranch" className="size-3.5" />
    {number}{wide && (count ? count === 1 ? " child" : " children" : " threads")}
    {!!waiting && <span className="sp-family-wait"><i aria-hidden data-waiting />{wide && `${waiting} needs you`}</span>}
    {working && <i aria-hidden />}
    {wide && <Icon name="ChevronDown" className="size-3.5" />}
  </span>;
  const group = panel === "siblings" ? ancestor : current;
  const go = (id: string, split: boolean) => {
    if (id === threadId) { close(); return; }
    opener.current = null;
    setPanel(null);
    beforeOpen(threads.find(t => t.id === id));
    navigate.toThread(id, { split });
  };
  const buttons = (
    <div ref={controls} className="sp-child-bar" data-inline={inline || undefined} data-wide={inline && wide || undefined}>
      {lead && <button type="button" className="sp-family-lead" title={projectOrchestratorLabel(lead.displayTitle)}
        aria-label={"Go to "+projectOrchestratorLabel(lead.displayTitle)} onClick={() => go(lead.id, false)}>
        <Icon name="ChevronLeft" className="size-4 shrink-0"/><span className="truncate">Orchestrator</span>
      </button>}
      {ancestor && ancestor.id !== lead?.id && !inBrowser && <button className="sp-return-parent" type="button"
        title={ancestor.displayTitle} aria-label={"Back to parent · " + ancestor.displayTitle}
        onClick={() => go(ancestor.id, false)}>
        <Icon name="ChevronLeft" className="size-4 shrink-0" /><span className="truncate">{ancestor.displayTitle}</span>
      </button>}
      {!!sessions.length && !inBrowser && <button type="button" className="sp-sessions-button"
        aria-haspopup="dialog" aria-expanded={panel === "sessions"} aria-label={"Provider sessions · " + sessions.length}
        title="Provider sessions" onClick={e => launch(e.currentTarget, "sessions")}>
        <Icon name="Clock" className="size-4" />{sessions.length}<span>sessions</span>
      </button>}
      {count > 0 && <>
        <button type="button" className="sp-browse-children" aria-haspopup="dialog" aria-expanded={panel === "children"}
          aria-label={inline || lead ? count + (count === 1 ? " child" : " children") + statusText : undefined}
          onClick={e => launch(e.currentTarget, "children")}>
          {badge || <><Icon name="GitBranch" className="size-3.5" />{count} <span className="sp-children-unit">{count === 1 ? "child" : "children"}</span>
            {!!waiting && <span className="sp-wait-dot" aria-label={`${waiting} needs you`} />}
            <Icon name="ChevronDown" className="size-3.5" /></>}
        </button>
        {!!native.length && !inline && <button className="sp-review-children" type="button" aria-label={label} title={label}
          aria-haspopup="dialog" aria-expanded={panel === "archive"} onClick={e => launch(e.currentTarget, "archive")}>
          <Icon name="Archive" className="size-3.5" /><span>Archive<span className="sp-wide-label"> child threads</span></span>
        </button>}
      </>}
      {!count && siblings.length > 1 && <button type="button" className="sp-browse-children"
        aria-label={inline ? number + " threads in this family" + statusText : undefined}
        aria-haspopup="dialog" aria-expanded={panel === "siblings"} onClick={e => launch(e.currentTarget, "siblings")}>
        {badge || <><Icon name="GitBranch" className="size-3.5" />{siblings.length} threads<Icon name="ChevronDown" className="size-3.5" /></>}
      </button>}
    </div>
  );
  return <>
    {enabled && <span hidden ref={marker} />}
    {target ? createPortal(
      <div data-sp-header-actions="" data-bb-plugin-root="" data-bb-plugin={scope["data-bb-plugin"]}>
        {buttons}
      </div>, target) : buttons}
    {(panel === "children" || panel === "siblings") && <ChildBrowser
      anchor={inline && wide ? controls.current : null}
      key={group?.id ?? threadId} rootId={group?.id ?? threadId} rootTitle={group?.displayTitle || "Parent chat"}
      parentEnvironment={group?.environment?.id ?? null}
      onArchive={panel === "children" ? id => { setChildId(id); setPanel("archive"); } : undefined}
      rows={status === "error" ? [] : panel === "siblings" ? siblings : children} current={threadId}
      onSessions={inline && sessions.length ? () => setPanel("sessions") : undefined}
      onParent={inline && ancestor ? () => go(ancestor.id, false) : undefined}
      onReview={inline && panel === "children" && native.length ? () => setPanel("archive") : undefined}
      restoreFocus={restoreFocus} close={close} go={(row, split) => go(row.id, split)} />}
    {panel === "sessions" && <SessionBrowser current={threadId}
      rows={sessions} links={nearby} close={close} restoreFocus={restoreFocus} go={go} setSeparate={setSeparate}/>}
    {panel === "archive" && <ArchiveReview parent={parent} single={!!childId}
      rows={status === "error" ? [] : childId ? native.filter(t => t.id === childId) : native}
      restoreFocus={restoreFocus} close={close} />}
  </>;
}

export function SidebarArchiveReview({ threadId, projectId, childId, restoreFocus, close }: Location & {
  childId?: string;
  restoreFocus?: () => void;
  close: () => void;
}) {
  const { threads, status } = experimental_useSidebarThreads(active);
  const parent = { id: threadId, projectId };
  const rows = status === "error" ? [] : directChildren(parent, threads);
  return <ArchiveReview key={childId ?? threadId} parent={parent} close={close}
    rows={childId ? rows.filter(t => t.id === childId) : rows} single={!!childId} restoreFocus={restoreFocus} />;
}

function ArchiveReview({ parent, rows, close, restoreFocus, single }: {
  single?: boolean;
  parent: Parent;
  rows: Child[];
  close: () => void;
  restoreFocus?: () => void;
}) {
  const sdk = useSdk();
  const {threads} = experimental_useSidebarThreads(active);
  const drafts = useSidebarThreadDraftIds(rows);
  const {projected} = useProviderSessions(threads, true);
  const protectedIds = new Set(projected.filter(t => sessionOf(t)).map(t => t.id));
  const live = useRef<Child[] | null>(rows);
  const [checks, setChecks] = useState(new Map<string, Review>());
  const unconfirmed = useRef(new Set<string>());
  const [selected, setSelected] = useState(new Map<string, number>());
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [policy, setPolicy] = useState("BB retention applies. Archived files and history may be deleted.");
  const busy = useRef(false);
  const [round, refresh] = useState(0);
  // Only review the original set. Never add a newly-arrived child to a selection.
  const [initial] = useState(rows);
  useEffect(() => {
    let mounted = true;
    void archiveNotice(sdk).then(text => { if (mounted) setPolicy(text); });
    return () => { mounted = false; };
  }, [sdk]);
  useLayoutEffect(() => {
    live.current = rows.filter(row => !protectedIds.has(row.id) && !drafts.has(row.id));
    return () => { live.current = null; };
  }, [rows, projected, drafts]);

  useEffect(() => {
    let stopped = false;
    let index = 0;
    const next = async () => {
      while (!stopped && index < initial.length) {
        const row = initial[index++]!;
        const result = await reviewChild(sdk, parent, row, single);
        if (!stopped) setChecks(old => new Map(old).set(row.id, result));
      }
    };
    void next();
    void next();
    return () => { stopped = true; };
  }, [parent.id, parent.projectId, initial, sdk, round, single]);

  const visible = initial.map(row => {
    const current = rows.find(t => t.id === row.id);
    const result = checks.get(row.id);
    const reason = unconfirmed.current.has(row.id) ? "Verify in BB before retrying"
      : protectedIds.has(row.id) ? "Provider session" : drafts.has(row.id) ? "Unsent draft" : !current || current.updatedAt !== row.updatedAt
      ? "Changed · reopen to check"
      : result?.reason || sidebarReason(parent, current) || (result ? undefined : "Checking…");
    return { row, result, reason, checked: !reason && selected.get(row.id) === row.updatedAt };
  });
  const picked = visible.flatMap(entry => entry.checked && entry.result ? [entry.result] : []);
  const worktree = single && visible[0]?.result?.worktree;
  const valid = picked.length > 0 && picked.length === selected.size;
  const submit = async () => {
    if (!accepted || !valid || busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      const { done, kept, uncertain, unconfirmedId } = await archiveReviewed(sdk, parent, picked, () => live.current);
      if (done.length) toast.success(done.length === 1 ? "Archived 1 child thread" : "Archived " + done.length + " child threads");
      if (!live.current) return;
      if (!kept.size && !uncertain) { close(); return; }
      if (unconfirmedId) unconfirmed.current.add(unconfirmedId);
      setSelected(new Map());
      setAccepted(false);
      setNotice(uncertain ? "BB couldn’t confirm the last archive. Check the thread list before trying again."
        : single ? "This thread changed during review. It was kept open."
          : "Some threads changed during review. They were kept open.");
      setChecks(old => {
        const next = new Map(old);
        for (const [id, reason] of kept) next.set(id, { id, stamp: 0, reason });
        return next;
      });
    } finally {
      busy.current = false;
      if (live.current) setSaving(false);
    }
  };

  return <Dialog open onOpenChange={open => { if (!open && !busy.current) close(); }}>
    <DialogContent className="sp-archive-review gap-0 p-0" hideCloseButton={saving}
      onCloseAutoFocus={event => { if (restoreFocus) event.preventDefault(); }}
      onAfterCloseAutoFocus={restoreFocus}>
      <DialogHeader className="border-b border-border px-5 pb-3 pt-4">
        <DialogTitle>{single ? "Archive child thread" : label}</DialogTitle>
        <DialogDescription>{single ? "Review this thread. The parent and its other children stay open." : "Choose finished work. The parent stays open."}</DialogDescription>
      </DialogHeader>
      <div className="sp-archive-rows" aria-label="Child threads" role="group">
        {visible.length === 0 && <p className="p-4 text-sm">No active child threads.</p>}
        {visible.map(({ row, reason, checked }) => (
          <label key={row.id} className="sp-archive-row" data-blocked={Boolean(reason)}>
            <input type="checkbox" aria-label={row.displayTitle + " · " + (reason || "Idle, confirm the outcome")} disabled={Boolean(reason) || saving} checked={checked} onChange={() => {
              setAccepted(false);
              setSelected(old => {
                const next = new Map(old);
                if (checked) next.delete(row.id); else next.set(row.id, row.updatedAt);
                return next;
              });
            }} />
            <span><strong title={row.displayTitle}>{row.displayTitle}</strong>
              <small>{reason || (worktree
                ? `Merged (local) · ${worktree.branch} → ${worktree.target} · ${worktree.head.slice(0, 7)}`
                : "Idle · confirm the outcome")}</small></span>
          </label>
        ))}
      </div>
      <div className="sp-archive-check">
        <label><input type="checkbox" checked={accepted && valid} disabled={!valid || saving}
          onChange={event => setAccepted(event.target.checked)} />
          <span>{worktree
            ? "I’ve verified the merge and saved any local or ignored files I need."
            : "I’ve saved the results and merged any changes into the parent."}</span>
        </label>
        {worktree && <p>{worktree.retention === "held" ? "BB is keeping this worktree. Archiving won’t free it while the hold is active."
          : worktree.retention === "in-use" ? "Another chat uses this worktree. BB keeps it while it’s in use."
          : "If this is the last open chat here, BB may remove the worktree and its branch."}</p>}
        <p>{policy}</p>
        {notice && <p role="alert">{notice}</p>}
        {!valid && selected.size > 0 && <button type="button" disabled={saving} onClick={() => {
          setSelected(new Map()); setAccepted(false); refresh(n => n + 1);
        }}>Clear changed selection</button>}
      </div>
      <DialogFooter className="sp-archive-footer">
        <button type="button" disabled={saving} onClick={close}>Cancel</button>
        <button type="button" disabled={saving || !valid || !accepted} onClick={() => void submit()}>
          {saving ? "Archiving…" : picked.length ? "Archive " + picked.length : "Archive selected"}
        </button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
