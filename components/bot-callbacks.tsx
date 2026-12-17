import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { callbackRequest, refreshCallbacks, useCallbackMonitor } from "@/hooks/use-bot-callbacks";
import type { CallTarget } from "@/lib/bot-call";
import type { CallbackAnchor, CallbackSummary } from "@/lib/callback-contract";
import { Voicemail } from "./voicemail";

type Detach = () => void | (() => void);

function shortTime(time: number) {
  return new Date(time).toLocaleString(undefined, { weekday:"short", hour:"numeric", minute:"2-digit" });
}

function RequestCallback({ target, sentSeq, end, held, detach }: {
  target: CallTarget; sentSeq: number | null; end: () => void; held: boolean; detach: Detach;
}) {
  const [anchor, setAnchor] = useState<CallbackAnchor>();
  const [loading, setLoading] = useState(true);
  const [notify, setNotify] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const first = useRef(target);
  useEffect(() => {
    if (held) return;
    const ctrl = new AbortController();
    // BB may acknowledge a voice message just before its turn starts.
    let timer: ReturnType<typeof setTimeout>;
    async function load(retry: boolean) {
      try {
        const current = await callbackRequest({action:"current", target:first.current, sentSeq}, ctrl.signal);
        if (!ctrl.signal.aborted) { setAnchor(current); setLoading(false); }
      } catch {
        if (ctrl.signal.aborted) return;
        if (retry) timer = setTimeout(() => void load(false), 950);
        else setLoading(false);
      }
    }
    void load(sentSeq !== null);
    return () => { ctrl.abort(); clearTimeout(timer); };
  }, [sentSeq,held]);
  // Realtime can report the pending callback before the POST resolves.
  // Keep the request alive until it can close the originating phone sheet.
  useEffect(() => () => { pending.current?.abort(); }, []);
  async function request() {
    if (!anchor || pending.current) return;
    const ctrl = pending.current = new AbortController();
    const onFailure = detach();
    setSaving(true);
    setError("");
    try {
      await callbackRequest({action:"arm", target:first.current, sentSeq, ...anchor, notify}, ctrl.signal);
      if (ctrl.signal.aborted) return;
      toast.success("Callback set. You can leave this chat.");
      end();
    } catch {
      if (!ctrl.signal.aborted) {
        if (onFailure) onFailure();
        else setError("Couldn’t confirm the callback. Check the bot before trying again.");
      }
    } finally {
      pending.current = null;
      if (!ctrl.signal.aborted) setSaving(false);
      refreshCallbacks();
    }
  }
  if (held) return null;
  if (!anchor) return loading ? null : <p>Callback unavailable for this reply. Check the chat.</p>;
  return <div className="sp-callback-request">
    <label className="sp-call-option">
      <input type="checkbox" checked={notify} disabled={saving} onChange={e => setNotify(e.target.checked)} />
      <span><strong>Also notify my devices</strong>
        <small>BB sends a private alert even for muted chats. No reply text.</small></span>
    </label>
    <button type="button" className="sp-callback-primary" disabled={saving} onClick={request}>
      {saving ? "Setting callback…" : "Call me when done"}
    </button>
    <p>Answer in BB or listen later in Voicemail.</p>
    {error && <p role="alert">{error}</p>}
  </div>;
}

type Controls = {
  items: CallbackSummary[]; target: CallTarget; sentSeq: number | null; offer: boolean;
  end: () => void; open: (id: string) => void; detach: Detach;
};
export function CallbackControls({ items, target, sentSeq, offer, end, open, detach }: Controls) {
  const waiting = items.find(item => item.state === "waiting");
  const notes = items.filter(item => item.state !== "waiting");
  const [cancelling, setCancelling] = useState(false);
  const cancel = async () => {
    if (!waiting || cancelling) return;
    setCancelling(true);
    try { await callbackRequest({action:"cancel", id:waiting.id}); }
    catch { toast.error("Check the bot. This callback may have finished."); }
    finally { setCancelling(false); refreshCallbacks(); }
  };
  return <>
    {waiting && <div className="sp-callback-row">
      <span><strong>Callback set</strong><small>{waiting.notify ? "Device alert requested" : "In BB"}</small></span>
      <button type="button" disabled={cancelling} onClick={cancel}>Cancel callback</button>
    </div>}
    {sentSeq === null && notes.length > 0 && <section className="sp-voicemails" aria-label="Voicemail">
      <h4>Voicemail</h4>
      {notes.map(item => <div key={item.id} className="sp-callback-row">
        <span><strong>{item.messageSeq === null ? "Check chat" : item.state === "read" ? "Reply" :
          item.state === "incoming" ? "Calling now" : "Missed call"}</strong><small>{shortTime(item.time)}</small></span>
        <button type="button" onClick={() => open(item.id)} aria-label={"Read notes from " + shortTime(item.time)}>Read notes</button>
      </div>)}
    </section>}
    {offer && <RequestCallback key={JSON.stringify([target.id,target.providerId,target.projectId,target.environmentId,sentSeq])}
      {...{target, sentSeq, end, detach}} held={!!waiting} />}
  </>;
}

function Incoming({ item, onAnswer }: {item: CallbackSummary; onAnswer: () => void}) {
  const [busy, setBusy] = useState(false);
  const later = async () => {
    setBusy(true);
    try { await callbackRequest({action:"later",id:item.id}); }
    catch { toast.error("Couldn’t confirm. Your reply is still in the chat."); }
    finally { setBusy(false); refreshCallbacks(); }
  };
  return <section className="sp-incoming" aria-label="Incoming bot call">
    <div className="sp-incoming-label" role="status">
      <strong className="truncate">{item.name}</strong><small>Bot callback · Answer to listen</small>
    </div>
    <div className="sp-incoming-actions">
      <button type="button" onClick={later} disabled={busy}>Voicemail</button>
      <button type="button" onClick={onAnswer} disabled={busy} className="sp-callback-primary">Answer</button>
    </div>
  </section>;
}

export function BotCallbacks() {
  const items = useCallbackMonitor();
  const [answer, setAnswer] = useState<string>();
  const selected = items.find(item => item.id === answer);
  const previous = useRef<HTMLElement | null>(null);
  // Close the player if the bot was unpinned, cleared on a second device
  // or this window was backgrounded. Never resume audio on return.
  useLayoutEffect(() => {
    if (answer && !selected) setAnswer(undefined);
  }, [answer, selected]);
  if (selected) return <Voicemail key={selected.id} item={selected} listen
    end={() => setAnswer(undefined)} restore={() => previous.current?.focus({preventScroll:true})} />;
  const incoming = items.find(item => item.state === "incoming");
  if (!incoming) return null;
  return <Incoming key={incoming.id} item={incoming} onAnswer={() => {
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAnswer(incoming.id);
  }} />;
}
