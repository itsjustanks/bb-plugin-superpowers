import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useBotCall } from "@/hooks/use-bot-call";
import { useBotCallbacks } from "@/hooks/use-bot-callbacks";
import type { CallbackSummary } from "@/lib/callback-contract";
import type { CallTarget } from "@/lib/bot-call";
import { CallbackControls } from "./bot-callbacks";
import { CallPhoneAlerts } from "./phone-alerts";
import { Voicemail } from "./voicemail";
import { Icon } from "./ui/icon";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

function Phone({ hangUp = false }: { hangUp?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85"
    strokeLinecap="round" strokeLinejoin="round" width="17" height="17">
    <path transform={hangUp ? "rotate(135 12 12)" : undefined}
      d="M6.9 3H4.6A1.7 1.7 0 0 0 3 4.8c.9 8.5 7.7 15.3 16.2 16.2a1.7 1.7 0 0 0 1.8-1.6v-2.3c0-.7-.5-1.4-1.2-1.6l-3.7-1.2a1.6 1.6 0 0 0-1.6.4L13.2 16a15 15 0 0 1-5.2-5.2l1.3-1.3c.5-.4.6-1.1.4-1.6L8.5 4.2A1.7 1.7 0 0 0 6.9 3Z" />
  </svg>;
}

type Props = { target: CallTarget; name: string; provider: string; icon: string; accent: string; openChat: () => void; working?: boolean };
const labels = {
  checking: "Checking voice…", ready: "Ready to talk", connecting: "Opening microphone…",
  listening: "Listening", transcribing: "Transcribing…", review: "Review your message",
  sending: "Sending…", waiting: "Waiting for a reply…", speaking: "Speaking",
  paused: "Mic off", unavailable: "Call unavailable", checkChat: "Continue in chat",
};

function VoicePanel({ target, provider, name, icon, accent, end, restore, openChat, recheck, items, open, working }: Props & {
  end: () => void; restore: () => void; recheck: () => void;
  items: CallbackSummary[]; open: (id:string) => void;
}) {
  const call = useBotCall(target);
  const { phase, speaker, note } = call;
  const workingNow = call.problem === "busy" || (working && phase === "unavailable" && !call.problem);
  const standby = phase === "ready" || phase === "paused";
  const canPause = phase === "listening" || phase === "connecting" || phase === "transcribing" || phase === "speaking";
  const running = phase !== "ready" && phase !== "unavailable" && phase !== "checking";
  const status = useRef<HTMLHeadingElement>(null);
  return <Dialog open onOpenChange={open => { if (!open) end(); }}>
    <DialogContent className="sp-call" hideCloseButton
      style={{ "--sp-call-accent": accent } as CSSProperties}
      onOpenAutoFocus={event => { event.preventDefault(); status.current?.focus(); }}
      onCloseAutoFocus={event => event.preventDefault()} onAfterCloseAutoFocus={restore}>
      <div className="sp-call-head">
        <span className="sp-call-avatar" aria-hidden="true" data-phase={phase}>
          <Icon name={icon} className="size-6" />
        </span>
        <DialogTitle className="truncate" title={name}><span className="sr-only">Call </span>{name}</DialogTitle>
        <DialogDescription className="truncate">
          {provider}<span className="sp-call-caption"> · Voice in this chat</span>
        </DialogDescription>
      </div>
      <div className="sp-call-body">
        <h3 ref={status} tabIndex={-1} role="status" aria-live="polite">
          {workingNow ? "Bot is working" : labels[phase]}
        </h3>
        {phase === "ready" && <p>Audio goes to BB’s transcription service. Messages use this chat’s tools, permissions and account.</p>}
        {phase === "review" && <textarea rows={3} aria-label="Message to send" value={call.draft}
          onChange={event => call.setDraft(event.target.value)} />}
        {call.reply && (phase === "paused" || phase === "speaking") &&
          <p className="sp-call-reply" tabIndex={0}>{call.reply}</p>}
        {workingNow ? <p>Get a callback when the current run finishes.</p> :
          note && <p role="status">{note}</p>}
        {phase === "waiting" && <p>The mic is off. Ending the call leaves your chat running.</p>}
        {(phase === "waiting" || phase === "ready" || phase === "unavailable" || phase === "checkChat") &&
          <CallbackControls {...{items, target, end, open}} sentSeq={call.waitingSeq} detach={call.detach}
            offer={!!workingNow || phase === "waiting"} />}
        {standby && speaker && <div className="sp-call-options">
          <label className="sp-call-option">
            <input type="checkbox" checked={call.readAloud}
              onChange={event => call.setReadAloud(event.target.checked)} />
            <strong>Read replies aloud</strong>
          </label>
          <label className="sp-call-option">
            <input type="checkbox" checked={call.handsFree} disabled={!call.readAloud}
              onChange={event => call.setHandsFree(event.target.checked)} />
            <span><strong>Hands-free</strong>
              <small>{call.readAloud ? "Send after a pause and listen again after each spoken reply."
                : "Turn on spoken replies to use hands-free."}</small>
            </span>
          </label>
        </div>}
        {standby && !speaker && !call.reply && <p>No local voice detected. Replies will appear as text.</p>}
        {(phase === "ready" || phase === "unavailable" || phase === "waiting") &&
          <CallPhoneAlerts close={end} inCall={phase === "waiting"} />}
      </div>
      <div className="sp-call-actions">
        <button type="button" className={running ? "sp-call-end" : undefined} onClick={end}>
          {running && <Phone hangUp />}{running ? "End call" : "Close"}
        </button>
        {phase === "unavailable" && <button type="button" onClick={recheck}>Check again</button>}
        {(phase === "checkChat" || phase === "unavailable") &&
          <button type="button" className={workingNow ? undefined : "sp-call-main"} onClick={() => { end(); openChat(); }}>Open chat</button>}
        {phase === "review" && <>
          <button type="button" onClick={call.discard}>Discard</button>
          <button type="button" className="sp-call-main" disabled={!call.draft.trim()} onClick={call.submit}>Send</button>
        </>}
        {standby && call.reply && speaker && <button type="button" onClick={call.replay}>Play</button>}
        {standby && <button type="button" className="sp-call-main" onClick={call.start}>
          <Phone />{phase === "ready" ? "Start call" : "Talk"}
        </button>}
        {canPause && <button type="button" onClick={call.pause}>
          {phase === "speaking" ? "Stop audio" : phase === "listening" ? "Mute" : "Cancel"}
        </button>}
        {phase === "speaking" && <button type="button" className="sp-call-main" onClick={call.interrupt}>
          Interrupt &amp; talk
        </button>}
        {phase === "listening" && <button type="button" className="sp-call-main" onClick={call.finish}>Finish</button>}
      </div>
    </DialogContent>
  </Dialog>;
}

export function BotCall(props: Props & { showLabel?: boolean; composer?: boolean }) {
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [reading, setReading] = useState<string>();
  const items = useBotCallbacks().filter(item => item.threadId === props.target.id);
  const unread = items.some(item => item.state === "incoming" || item.state === "missed");
  const pending = items.some(item => item.state === "waiting");
  const action = unread ? "Voicemail" : pending ? "Callback set" : props.working ? "Call back" : "Call";
  const callLabel = props.composer ? action + " · " + props.name : "Call " + props.name;
  const selected = items.find(item => item.id === reading);
  useLayoutEffect(() => {
    if (reading && !selected) { setReading(undefined); setOpen(false); }
  }, [reading, selected]);
  const button = useRef<HTMLButtonElement>(null);
  const restore = () => {
    if (button.current?.isConnected && !button.current.closest("[hidden],[inert]") &&
      document.activeElement === document.body) button.current.focus({ preventScroll: true });
  };
  const close = () => {
    setOpen(false);
    setReading(undefined);
    // A phone drawer can unmount before its after-close callback runs.
    window.requestAnimationFrame?.(restore);
  };
  return <>
    <button ref={button} type="button" className="sp-strip-button sp-call-open"
      data-callback={unread ? "missed" : pending ? "waiting" : undefined}
      aria-description={unread ? "New voicemail" : pending ? "Callback set" : undefined}
      aria-haspopup="dialog" aria-label={callLabel}
      title={props.composer ? callLabel : callLabel + (unread ? " · New voicemail" : pending ? " · Callback set" : "")}
      onClick={() => setOpen(true)}>
      <Phone />{props.showLabel && <span className="truncate">Call {props.name}</span>}
      {props.composer && <span>{action}</span>}
    </button>
    {open && !reading && <VoicePanel {...props} key={attempt} items={items} open={setReading}
      recheck={() => setAttempt(n => n + 1)} end={close} restore={restore} />}
    {open && selected && <Voicemail item={selected} key={selected.id} end={close} restore={restore} />}
  </>;
}
