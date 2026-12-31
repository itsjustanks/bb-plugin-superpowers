import { useCallback, useId, useEffect, useMemo, useRef, useState } from "react";
import { useRealtime, useRealtimeConnectionState, useRpc } from "@get-bb/plugin-sdk/app";
import { ASSISTANT_CHANNEL, assistantIcons, defaultProfile, shortcutIds, type AssistantProfile, type AssistantState } from "@/lib/assistant";
import { avatarBackground, colorById, swatch, type ColorId } from "@/lib/colors";
import type { rpcContract } from "@/lib/rpc";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Icon } from "./ui/icon";
import type { Chat } from "@/lib/model";
import { useAssistantRules } from "@/hooks/use-assistant-rules";
import { initialRules, roles, NOTES_LIMIT } from "@/lib/assistant-rules";
import { Apps, Briefing, Rules, type ChatOption } from "./assistant-rules";
import { useProjectColors } from "./project-colors";
import { BotMemories, BotSchedules } from "./bot-companions";
import { AssistantInbox } from "./assistant-inbox";

export function useAssistants(savedIds: string) {
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const ids = useMemo(() => shortcutIds(savedIds), [savedIds]);
  const [profiles, setProfiles] = useState<ReadonlyMap<string, AssistantState>>(() => new Map());
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [attempt, retry] = useState(0);
  const connection = useRealtimeConnectionState();
  const receive = useCallback((message: unknown) => {
    const next = message as AssistantState | null;
    if (!next || !ids.includes(next.threadId) || !next.profile || !Number.isSafeInteger(next.revision)) return;
    setProfiles(old => (old.get(next.threadId)?.revision ?? -1) >= next.revision
      ? old : new Map(old).set(next.threadId, next));
    setFailed(old => {
      if (!old.has(next.threadId)) return old;
      const rest = new Set(old);
      rest.delete(next.threadId);
      return rest;
    });
  }, [ids]);
  useRealtime(ASSISTANT_CHANNEL, receive);
  useEffect(() => {
    let mounted = true;
    setProfiles(old => old.size ? new Map([...old].filter(([id]) => ids.includes(id))) : old);
    setFailed(new Set());
    async function load() {
      if (!ids.length) return;
      try {
        const values = ids.length === 1 ? [await rpc.current.call("assistant_get", { threadId: ids[0]! })]
          : await rpc.current.call("assistant_profiles", null);
        if (!mounted) return;
        const missing = new Set(ids);
        for (const value of values) if (value && missing.delete(value.threadId)) receive(value);
        setFailed(missing);
      } catch { if (mounted) setFailed(new Set(ids)); }
    }
    void load();
    return () => { mounted = false; };
  }, [ids, connection, attempt, receive]);
  const controller = (id: string) => ({
    state: profiles.get(id) ?? null,
    failure: failed.has(id) ? "Can’t load the bot settings." : "",
    retry: () => retry(old => old + 1),
    save: async (next: AssistantState) => {
      if (next.threadId !== id || !ids.includes(id)) throw new Error("Bot changed");
      const saved = await rpc.current.call("assistant_set", next);
      if (saved?.threadId !== id || saved.revision !== next.revision + 1) throw new Error("Save not confirmed");
      receive(saved);
    },
  });
  return { ids, profiles, controller };
}

type Controller = ReturnType<ReturnType<typeof useAssistants>["controller"]>;
const colors: ColorId[] = ["blue", "teal", "violet", "pink", "orange"];
const details = [
  ["provider", "Provider"], ["workspace", "Workspace"], ["minimal", "Name only"],
] as const;

type Tab = "Profile" | "Rules" | "Briefing" | "Apps" | "Inbox" | "Memory" | "Schedules";
const allTabs: Tab[] = ["Profile","Rules","Briefing","Apps","Memory","Schedules"];
type EditorProps = {
  assistant?: Controller;
  inbox?: boolean;
  startTab?: "Rules" | "Briefing";
  row: Chat;
  choices: ChatOption[];
  provider: string;
  project: string;
  close: () => void;
  restoreFocus: () => void;
};

function Form({ assistant, inbox, startTab, row, initial, automatic, choices, provider, project, close }: EditorProps & {
  initial?: AssistantState; automatic: ColorId;
}) {
  const id = row.thread.id;
  const title = row.thread.displayTitle;
  const [draft, setDraft] = useState(initial?.profile ?? defaultProfile);
  const [base, setBase] = useState(initial?.revision);
  const [tab, setTab] = useState<Tab>(startTab ?? (inbox && initial?.threadId === id ? "Inbox" : initial ? "Profile" : "Rules"));
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const setup = useAssistantRules(id);
  const { rules, change } = setup;
  const stale = !saving && (initial?.revision !== base || setup.stale);
  const edit = (patch: Partial<AssistantProfile>) => { setDraft(d => ({ ...d, ...patch })); setError(""); };
  const submit = async () => {
    if (lock.current || stale) return;
    lock.current = true;
    setError("");
    setSaving(true);
    let savedProfile = false;
    try {
      const profile = { ...draft, name: draft.name.trim() };
      if (initial && assistant && base !== undefined && JSON.stringify(profile) !== JSON.stringify(initial.profile)) {
        await assistant.save({ ...initial, revision: base, profile });
        setBase(base + 1);
        setDraft(profile);
        savedProfile = true;
      }
      await setup.save();
      close();
    } catch {
      setError(savedProfile ? "Profile saved. Rules could not be saved. Review linked chats and app preferences." :
        "Couldn’t save. Check your connection, linked chats and app preferences.");
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };
  const group = useId();
  const tabs: Tab[] = initial?.threadId === id ? [...allTabs, "Inbox"] : initial ? allTabs : allTabs.slice(1);
  const tabStrip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = tabStrip.current;
    const selected = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!strip || !selected) return;
    const a = strip.getBoundingClientRect(), b = selected.getBoundingClientRect();
    if (b.left < a.left) strip.scrollLeft -= a.left - b.left + 8;
    if (b.right > a.right) strip.scrollLeft += b.right - a.right + 8;
  }, [tab]);
  const readonly = tab === "Inbox" || tab === "Schedules";
  const unchanged = !setup.dirty && (!initial || JSON.stringify(draft) === JSON.stringify(initial.profile));
  const role = rules ? roles[rules.role] : roles.assistant;
  const label = draft.name.trim() || title;
  return <form className="sp-assistant-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <DialogHeader className="sp-agent-head">
      <span className="sp-sample-icon" aria-hidden style={{
        background: avatarBackground(colorById(initial ? draft.color ?? automatic : role.color)),
      }}><Icon name={initial ? draft.icon : role.icon} className="size-5" /></span>
      <div className="min-w-0">
        <DialogTitle className="truncate" title={label}>{label}<span className="sr-only"> · Bot settings</span></DialogTitle>
        <DialogDescription className="truncate">
          {initial && draft.detail === "workspace" ? project : provider}
          {rules && (rules.enabled ? " · " + role.title : " · Rules off")}
        </DialogDescription>
      </div>
    </DialogHeader>
    <div ref={tabStrip} role="tablist" aria-label="Bot settings" className="sp-agent-tabs">
      {tabs.map((name,index) => <button role="tab" type="button" key={name} id={group+name}
        aria-selected={tab===name} aria-controls={group+"panel"} tabIndex={tab===name ? 0 : -1}
        onClick={() => setTab(name)}
        onKeyDown={event => {
          const next = event.key==="ArrowLeft" ? index-1 : event.key==="ArrowRight" ? index+1 :
            event.key==="Home" ? 0 : event.key==="End" ? tabs.length-1 : null;
          if (next===null) return;
          event.preventDefault();
          const target=tabs[(next+tabs.length)%tabs.length]!;
          setTab(target);
          document.getElementById(group+target)?.focus();
        }}>{name}</button>)}
    </div>
    <div key={tab} className="sp-assistant-fields" role="tabpanel" id={group+"panel"}
      aria-labelledby={group+tab} tabIndex={0} data-sp-tab={tab} inert={saving}>
      {tab==="Profile" ? <>
      <label className="grid gap-1.5">Sidebar name
        <Input value={draft.name} placeholder={title} maxLength={64}
          onChange={e => edit({ name: e.target.value })}/>
      </label>
      <fieldset><legend>Icon</legend>
        <div className="sp-profile-options">
          {assistantIcons.map(icon => <button type="button" key={icon} aria-label={icon} title={icon}
            aria-pressed={draft.icon === icon} onClick={() => edit({ icon })}>
            <Icon name={icon} className="size-4" /></button>)}
        </div>
      </fieldset>
      <fieldset><legend>Colour</legend>
        <div className="sp-profile-options sp-swatches">
          {[null, ...colors].map(color => <button type="button" key={color ?? "auto"} title={color ?? "Automatic"}
            aria-label={color ?? "Automatic"} aria-pressed={draft.color === color} onClick={() => edit({ color })}>
            {color ? <span style={{ background: swatch(colorById(color)) }} /> : <Icon name="Circle" className="size-4" />}
          </button>)}
        </div>
      </fieldset>
      <fieldset><legend>Second line</legend><div className="sp-profile-options sp-profile-line">
        {details.map(([detail, label]) => <button type="button" key={detail}
          aria-pressed={draft.detail === detail} onClick={() => edit({ detail })}>{label}</button>)}
      </div></fieldset>
      <div className="sp-assistant-checks">
        <label><input type="checkbox" checked={draft.everywhere}
          onChange={e => edit({ everywhere: e.target.checked })}/>Show above every folder</label>
        <label><input type="checkbox" checked={draft.split}
          onChange={e => edit({ split: e.target.checked })}/>Open in a split on desktop</label>
      </div>
      </> : !rules ? <div role="status">
        {setup.failed ? <>Couldn’t load rules. <button type="button" className="sp-text-action" onClick={setup.retry}>Try again</button></> : "Loading settings…"}
      </div> : tab==="Inbox" ? <AssistantInbox key={id} threadId={id} enabled={rules.enabled}
        dirty={stale || setup.dirty} goToRules={() => setTab("Rules")} /> :
          tab==="Schedules" ? <BotSchedules threadId={id} projectId={row.thread.projectId} dirty={!unchanged} close={close} /> : <>
        <label className="sp-rules-enable" data-enabled={rules.enabled || undefined}>
          <span>Use bot rules
            <small>{rules.enabled ? "For this chat when BB next starts its provider session." : "Off for this chat. You can still save a draft."}</small>
          </span>
          <input type="checkbox" role="switch" aria-label="Use bot rules" checked={rules.enabled}
            onChange={event => change({ enabled: event.currentTarget.checked })} />
        </label>
        {tab==="Rules" && <Rules rules={rules} change={change} fresh={setup.fresh} pinned={initial?.threadId === id} />}
        {tab==="Briefing" && <Briefing rules={rules} change={change} choices={choices} threadId={id} />}
        {tab==="Memory" && <>
          <div><div className="sp-field-heading"><label htmlFor={group+"notes"}>Bot notes</label>
            <small>{rules.notes.length} / {NOTES_LIMIT}</small></div>
            <textarea id={group+"notes"} rows={4} value={rules.notes} maxLength={NOTES_LIMIT}
              placeholder="Decisions, preferences and priorities. Leave out secrets."
              onChange={event => change({notes:event.target.value})} />
            <small>These notes are the standing brief for this chat. They’re included once when BB starts a session with rules enabled.</small>
          </div>
          <BotMemories threadId={id} projectId={row.thread.projectId} />
        </>}
        {tab==="Apps" && <Apps rules={rules} change={change} threadId={id} provider={row.thread.providerId} />}
      </>}
    </div>
    {(stale || error) && <p className="px-4 py-2 text-sm" role="alert">
      {stale ? "Changed on another device. Reopen settings to see the latest version." : error}
    </p>}
    <div className="sp-browser-foot">
      {!readonly && <button type="button" disabled={saving || (tab!=="Profile" && !rules)} className="mr-auto text-muted-foreground"
        onClick={() => {
          if (tab==="Profile") edit(defaultProfile);
          else if (tab==="Rules") {
            const {role, purpose, extra, checkThreads, directory, conserveSpace, handoff, focusReplies, visualReplies} = initialRules();
            change({role, purpose, extra, checkThreads, directory, conserveSpace, handoff, focusReplies, visualReplies});
          } else if (tab==="Briefing") change({notes:"",links:[],selfRecap:false});
          else if (tab==="Memory") change({notes:""});
          else if (tab==="Apps") change({apps:[]});
        }}>Reset</button>}
      {readonly && unchanged ? <button type="button" onClick={close}>Done</button> : <>
        <button type="button" disabled={saving} onClick={close}>Cancel</button>
        <button type="submit" disabled={saving || stale || (!initial && !rules)}>{saving ? "Saving…" : "Save"}</button>
      </>}
    </div>
  </form>;
}

export function AssistantSettings(props: EditorProps) {
  const { row, assistant, close, restoreFocus } = props;
  const automatic = useProjectColors().threadColorOf(row.thread, row.project?.id ?? null).id;
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="sp-children-dialog sp-assistant-dialog gap-0 p-0"
      onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restoreFocus}>
      {!assistant || assistant.state ?
        <Form {...props} initial={assistant?.state ?? undefined} automatic={automatic} /> :
        <DialogHeader className="p-4">
          <DialogTitle>Bot settings</DialogTitle>
          <DialogDescription role="status">{assistant.failure || "Loading settings…"}</DialogDescription>
          {assistant.failure && <button type="button" onClick={assistant.retry}>Retry</button>}
        </DialogHeader>}
    </DialogContent>
  </Dialog>;
}
