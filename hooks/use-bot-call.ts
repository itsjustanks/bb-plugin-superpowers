import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { captureVoice, localVoice, playVoice, voiceMeter } from "@/lib/bot-audio";
import { callProblem, callProblems, sendToBot, spokenExcerpt, waitForBot, type CallProblem, type CallTarget } from "@/lib/bot-call";

type Phase = "checking" | "ready" | "connecting" | "listening" | "transcribing" | "review" |
  "sending" | "waiting" | "speaking" | "paused" | "unavailable" | "checkChat";
const unavailable = "Voice input is unavailable. Check BB’s voice transcription settings.";
const check = "Check the chat for the result. Nothing will be resent.";
const visible = () => document.visibilityState !== "hidden";

export function useBotCall(target: CallTarget) {
  const sdk = useSdk();
  const [phase, setPhase] = useState<Phase>("checking");
  const [problem, setProblem] = useState<CallProblem | null>(null);
  const [waitingSeq, setWaitingSeq] = useState<number | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [readAloud, setAloud] = useState(true);
  const [speaker, setSpeaker] = useState(() => !!localVoice());
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const job = useRef<AbortController | null>(null);
  const playback = useRef<AbortSignal | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const first = useRef({ sdk, target });
  const pause = (message = "Mic off. Tap Talk to continue.") => {
    playback.current = null;
    job.current?.abort();
    job.current = null;
    finish.current = null;
    setPhase("paused");
    setNote(message);
  };
  useLayoutEffect(() => {
    const hide = () => {
      // No listening, transcription, resumed playback or deferred automatic
      // send on return from the background, even if an SDK call completes late.
      if (!job.current) return;
      pause("Call paused. Check the chat for anything already sent.");
    };
    const background = () => { if (!visible()) hide(); };
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", background);
    return () => {
      job.current?.abort();
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", background);
    };
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const updateVoice = () => {
      const available = !!localVoice();
      setSpeaker(available);
      if (!available) setHandsFree(false);
    };
    window.speechSynthesis?.addEventListener?.("voiceschanged", updateVoice);
    const init = async () => {
      const { sdk: { system, threads }, target } = first.current;
      if (!system?.config || !system.transcribeVoice || !(await system.config({ signal: ctrl.signal })).voiceTranscriptionEnabled)
        return unavailable;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return "Open BB in a browser with microphone support.";
      const reason = await callProblem(threads, target, ctrl.signal);
      if (!ctrl.signal.aborted) setProblem(reason);
      return reason ? callProblems[reason] : "";
    };
    void init().catch(() => unavailable).then(error => {
      if (ctrl.signal.aborted) return;
      setPhase(error ? "unavailable" : "ready");
      setNote(error);
    });
    return () => {
      ctrl.abort();
      window.speechSynthesis?.removeEventListener?.("voiceschanged", updateVoice);
    };
  }, []);

  function run(action: (signal: AbortSignal) => Promise<void>) {
    if (job.current || !visible()) return;
    const ctrl = new AbortController();
    job.current = ctrl;
    setNote("");
    void action(ctrl.signal).catch(() => {
      if (!ctrl.signal.aborted) pause("Call paused. " + check);
    }).finally(() => {
      if (job.current === ctrl) job.current = null;
    });
  }

  function checkChat(message: string) {
    setPhase("checkChat");
    setNote(message);
  }

  async function speak(text: string, signal: AbortSignal) {
    playback.current = signal;
    setPhase("speaking");
    const played = await playVoice(text, signal);
    if (playback.current === signal) playback.current = null;
    if (signal.aborted) return false;
    if (!played) pause("Audio didn’t start. Try Play or read the reply here.");
    return played;
  }

  async function send(text: string, signal: AbortSignal) {
    setPhase("sending");
    const sent = await sendToBot(sdk.threads, target, text, signal);
    if (signal.aborted) return false;
    if (sent.status === "blocked") {
      setNote(sent.problem ? callProblems[sent.problem] : "Check your message before sending.");
      setPhase("review");
      return false;
    }
    if (sent.status !== "sent") {
      checkChat(sent.status === "queued" ? "Queued in BB. The bot will reply in the chat." :
        sent.status === "uncertain" ? "Delivery couldn’t be confirmed. " + check : "Sent. " + check);
      return false;
    }
    setDraft("");
    setWaitingSeq(sent.seq);
    setPhase("waiting");
    const answer = await waitForBot(sdk.threads, target.id, sent.seq, signal).catch(() => null);
    if (signal.aborted) return false;
    if (!answer) {
      checkChat("Sent. " + check);
      return false;
    }
    const excerpt = spokenExcerpt(answer);
    setReply(excerpt);
    if (excerpt && !readAloud) { pause(); return false; }
    if (!excerpt || !localVoice()) {
      pause(excerpt ? "No local voice available. Read the reply here." : "Open the chat for this reply.");
      return false;
    }
    return speak(excerpt, signal);
  }

  // A manually submitted or replayed turn never restarts the mic. Only an
  // explicit hands-free session can continue after successful local playback.
  const begin = (automatic: boolean) => run(async signal => {
    const audio = automatic && readAloud && localVoice() ? voiceMeter() : undefined;
    const closeMeter = () => {
      if (audio && audio.state !== "closed") void audio.close().catch(() => {});
    };
    signal.addEventListener("abort", closeMeter, { once: true });
    try {
      await talk(signal, automatic, audio);
    } finally {
      signal.removeEventListener("abort", closeMeter);
      if (!signal.aborted) closeMeter();
    }
  });

  async function talk(signal: AbortSignal, automatic: boolean, audio?: AudioContext) {
    while (!signal.aborted && visible()) {
      setReply("");
      setDraft("");
      setPhase("connecting");
      const auto = automatic && readAloud && !!localVoice();
      let clip;
      try {
        clip = await captureVoice({ signal, audio: auto ? audio : undefined, started: (end, detection) => {
          if (signal.aborted) return;
          finish.current = end;
          setPhase("listening");
          setNote(detection ? "Pause to send. Tap Finish to review instead."
            : auto ? "Pause detection unavailable. Tap Finish to review." : "Tap Finish to review your words.");
        } });
      } catch (error) {
        if (!signal.aborted) pause(error instanceof Error ? error.message : "Microphone unavailable.");
        return;
      }
      if (signal.aborted || !visible()) return;
      finish.current = null;
      setPhase("transcribing");
      setNote("");
      const transcript = await sdk.system.transcribeVoice({ file: clip.file, signal }).catch(() => null);
      if (signal.aborted || !visible()) return;
      const text = transcript?.text.trim();
      if (!text) {
        pause(transcript ? "No words detected. Try again." : "Couldn’t transcribe. Check BB’s voice settings.");
        return;
      }
      setDraft(text);
      if (!auto || !clip.automatic || !localVoice()) {
        setPhase("review");
        return;
      }
      const sentAt = Date.now();
      if (!await send(text, signal)) return;
      // Do not unexpectedly reopen a microphone after a long-running job.
      if (Date.now() - sentAt >= 120_000 || !localVoice() || audio?.state !== "running") {
        pause();
        return;
      }
      const reason = await callProblem(sdk.threads, target, signal);
      if (reason) {
        if (!signal.aborted) pause(callProblems[reason]);
        return;
      }
    }
  }

  return {
    phase, problem, note, draft, setDraft, reply, speaker, handsFree, setHandsFree, readAloud,
    start: () => begin(handsFree),
    interrupt: () => {
      // A stale click from the outgoing playback must not cut off a new clip.
      if (phase !== "speaking" || !job.current || playback.current !== job.current.signal || !visible()) return;
      pause();
      setHandsFree(false);
      // Force review, even if the previous call used silence detection.
      begin(false);
    },
    waitingSeq: phase === "waiting" ? waitingSeq : null,
    detach: () => {
      // Hand the wait to BB without stopping the bot or re-opening the mic.
      if (phase !== "waiting") return;
      job.current?.abort();
      job.current = null;
      setHandsFree(false);
      return () => checkChat("Your message was sent. The callback couldn’t be confirmed. Check the chat.");
    },
    setReadAloud: (enabled: boolean) => { setAloud(enabled); if (!enabled) setHandsFree(false); },
    finish: () => finish.current?.(),
    pause: () => pause(),
    discard: () => { setDraft(""); pause(); },
    submit: () => run(async signal => { if (await send(draft, signal)) pause(); }),
    replay: () => run(async signal => { if (await speak(reply, signal)) pause(); }),
  };
}
