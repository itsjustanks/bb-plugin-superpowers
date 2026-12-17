import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { callbackRequest, refreshCallbacks } from "@/hooks/use-bot-callbacks";
import { localVoice, playVoice } from "@/lib/bot-audio";
import type { CallbackSummary } from "@/lib/callback-contract";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

type Props = { item: CallbackSummary; listen?: boolean; end: () => void; restore: () => void };
export function Voicemail({ item, listen, end, restore }: Props) {
  const navigate = useBbNavigate();
  const title = useRef<HTMLHeadingElement>(null);
  const [notes, setNotes] = useState<string | null>();
  const [problem, setProblem] = useState("");
  const [playing, setPlaying] = useState(false);
  const [speaker, setSpeaker] = useState(() => !!localVoice());
  const [clearing, setClearing] = useState(false);
  const speech = useRef<AbortController | null>(null);
  const stop = () => {
    speech.current?.abort();
    speech.current = null;
    setPlaying(false);
  };
  function play(text: string) {
    if (!text || document.hidden || speech.current || !localVoice()) return;
    const ctrl = speech.current = new AbortController();
    setProblem("");
    setPlaying(true);
    void playVoice(text, ctrl.signal).then(ok => {
      if (ctrl.signal.aborted) return;
      if (!ok) setProblem("Audio didn’t start. Try Play or read the notes.");
      stop();
    });
  }
  useLayoutEffect(() => {
    const ctrl = new AbortController();
    const hide = () => { ctrl.abort(); stop(); };
    const visibility = () => { if (document.hidden) hide(); };
    const voices = () => setSpeaker(!!localVoice());
    window.speechSynthesis?.addEventListener?.("voiceschanged", voices);
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", visibility);
    // Only an explicit Answer starts playback. A missed call opens silently.
    void callbackRequest({action:"read", id:item.id}, ctrl.signal).then(result => {
      if (ctrl.signal.aborted || document.hidden) return;
      if (result.id !== item.id) throw new Error("Callback changed");
      setNotes(result.note);
      if (listen && result.note) play(result.note);
      refreshCallbacks();
    }).catch(() => {
      if (!ctrl.signal.aborted) setProblem("Couldn’t load the notes. Reopen Voicemail or go to the chat.");
    });
    return () => {
      ctrl.abort();
      speech.current?.abort();
      speech.current = null;
      window.speechSynthesis?.removeEventListener?.("voiceschanged", voices);
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [item.id, listen]);
  useEffect(() => {
    if (playing && !speaker) stop();
  }, [playing, speaker]);

  const clear = async () => {
    stop();
    setClearing(true);
    try { await callbackRequest({action:"clear", id:item.id}); end(); }
    catch { setProblem("Couldn’t clear this voicemail. Check again."); setClearing(false); }
    finally { refreshCallbacks(); }
  };
  return <Dialog open onOpenChange={open => { if (!open) end(); }}>
    <DialogContent className="sp-call sp-voicemail" hideCloseButton
      onOpenAutoFocus={e => { e.preventDefault(); title.current?.focus(); }}
      onCloseAutoFocus={e => e.preventDefault()} onAfterCloseAutoFocus={restore}>
      <div className="sp-call-head">
        <span className="sp-call-avatar" data-phase={playing ? "speaking" : undefined} aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round">
            <circle cx="6" cy="12" r="4.5"/><circle cx="18" cy="12" r="4.5"/><path d="M6 16.5h12"/>
          </svg>
        </span>
        <DialogTitle className="truncate">{item.name}</DialogTitle>
        <DialogDescription>{listen ? "Bot callback" : "Voicemail"} · {new Date(item.time).toLocaleTimeString(undefined,
          {hour:"numeric",minute:"2-digit"})}</DialogDescription>
      </div>
      <div className="sp-call-body">
        <h3 ref={title} tabIndex={-1} role="status">{playing ? "Playing reply" : "Reply notes"}</h3>
        {notes === undefined && !problem && <p>Loading reply…</p>}
        {notes === null && <p>No spoken reply available. Open the chat to see what happened.</p>}
        {notes && <p className="sp-call-reply" tabIndex={0}>{notes}</p>}
        {notes && !speaker && <p>No local voice available on this device.</p>}
        {problem && <p role="alert">{problem}</p>}
        <button type="button" className="sp-clear-voicemail" disabled={clearing || playing} onClick={clear}>
          Clear voicemail<span className="sr-only"> and keep the original reply</span>
        </button>
      </div>
      <div className="sp-call-actions">
        <button type="button" onClick={end}>Close</button>
        <button type="button" onClick={() => {
          end();
          navigate.toThread(item.threadId, item.messageSeq ? {messageSeq:item.messageSeq} : undefined);
        }}>Open chat</button>
        {notes && speaker && <button type="button" className={playing ? "sp-call-end" : "sp-call-main"}
          disabled={clearing} onClick={() => playing ? stop() : play(notes)}>{playing ? "Stop" : "Play"}</button>}
      </div>
    </DialogContent>
  </Dialog>;
}
