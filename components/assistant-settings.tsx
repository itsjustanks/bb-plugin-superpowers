import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRealtimeConnectionState, useRpc } from "@get-bb/plugin-sdk/app";
import { ASSISTANT_CHANNEL, assistantIcons, defaultProfile, type AssistantProfile, type AssistantState } from "@/lib/assistant";
import { avatarBackground, colorById, swatch, type ColorId } from "@/lib/colors";
import type { rpcContract } from "@/lib/rpc";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Icon } from "./ui/icon";
import type { Chat } from "@/lib/model";
import { useProjectColors } from "./project-colors";

export function useAssistant(id: string) {
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const [state, setState] = useState<AssistantState | null>(null);
  const [failure, setFailure] = useState("");
  const [attempt, retry] = useState(0);
  const connection = useRealtimeConnectionState();
  const receive = useCallback((message: unknown) => {
    const next = message as AssistantState | null;
    if (!id || next?.threadId !== id || !next.profile || !Number.isSafeInteger(next.revision)) return;
    setState(old => old?.threadId === id && old.revision >= next.revision ? old : next);
    setFailure("");
  }, [id]);
  useRealtime(ASSISTANT_CHANNEL, receive);
  useEffect(() => {
    let mounted = true;
    setFailure("");
    setState(old => old?.threadId === id ? old : null);
    if (!id) return;
    void rpc.current.call("assistant_get", { threadId: id }).then(value => {
      if (!mounted) return;
      if (!value || value.threadId !== id) throw new Error("Missing profile");
      receive(value);
    }).catch(() => { if (mounted) setFailure("Can’t load the assistant settings."); });
    return () => { mounted = false; };
  }, [id, connection, attempt, receive]);
  return {
    state: state?.threadId === id ? state : null,
    failure,
    retry: () => retry(old => old + 1),
    save: async (next: AssistantState) => {
      const saved = await rpc.current.call("assistant_set", next);
      if (saved?.threadId !== id || saved.revision !== next.revision + 1) throw new Error("Save not confirmed");
      receive(saved);
    },
  };
}

type Controller = ReturnType<typeof useAssistant>;
const colors: ColorId[] = ["blue", "teal", "violet", "pink", "orange"];
const details = [
  ["provider", "Provider"], ["workspace", "Workspace"], ["minimal", "Name only"],
] as const;

function Form({ assistant, initial, title, automatic, provider, project, close }: {
  assistant: Controller; initial: AssistantState; title: string; automatic: ColorId; provider: string; project: string; close: () => void;
}) {
  const [draft, setDraft] = useState(initial.profile);
  const [base] = useState(initial.revision);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const stale = initial.revision !== base && !saving;
  const edit = (patch: Partial<AssistantProfile>) => { setDraft(d => ({ ...d, ...patch })); setError(""); };
  const submit = async () => {
    if (lock.current || stale) return;
    lock.current = true;
    setSaving(true);
    try {
      await assistant.save({ ...initial, revision: base, profile: { ...draft, name: draft.name.trim() } });
      close();
    } catch {
      setError("Couldn’t save. Check the connection or reopen settings to refresh.");
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };
  return <form className="sp-assistant-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <div className="sp-assistant-fields">
      <div className="sp-assistant-example">
        <span className="sp-sample-icon" style={{ background: avatarBackground(colorById(draft.color ?? automatic)) }}>
          <Icon name={draft.icon} className="size-5" />
        </span>
        <div className="min-w-0"><strong className="block truncate">{draft.name.trim() || title}</strong>
          {draft.detail !== "minimal" && <span className="block truncate text-xs text-muted-foreground">
            {draft.detail === "provider" ? provider : project}
          </span>}
        </div>
      </div>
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
    </div>
    {(stale || error) && <p className="px-4 py-2 text-sm" role="alert">
      {stale ? "Changed on another device. Reopen settings to see the latest version." : error}
    </p>}
    <div className="sp-browser-foot">
      <button type="button" disabled={saving} className="mr-auto text-muted-foreground" onClick={() => edit(defaultProfile)}>Reset</button>
      <button type="button" disabled={saving} onClick={close}>Cancel</button>
      <button type="submit" disabled={saving || stale}>{saving ? "Saving…" : "Save"}</button>
    </div>
  </form>;
}

export function AssistantSettings({ assistant, row, provider, project, close, restoreFocus }: {
  assistant: Controller; row: Chat; provider: string; project: string; close: () => void; restoreFocus: () => void;
}) {
  const automatic = useProjectColors().threadColorOf(row.thread, row.project?.id ?? null).id;
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="sp-children-dialog sp-assistant-dialog gap-0 p-0"
      onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restoreFocus}>
      <DialogHeader className="gap-1 border-b border-border px-4 pb-3 pt-4">
        <DialogTitle>Assistant settings</DialogTitle>
        <DialogDescription>These choices only affect the sidebar.</DialogDescription>
      </DialogHeader>
      {assistant.state ? <Form assistant={assistant} initial={assistant.state} title={row.thread.displayTitle} automatic={automatic}
        provider={provider} project={project} close={close}/> :
        <div className="p-4 text-sm" role="status">{assistant.failure || "Loading settings…"}
          {assistant.failure && <button type="button" onClick={assistant.retry} className="ml-2 underline">Retry</button>}</div>}
    </DialogContent>
  </Dialog>;
}
