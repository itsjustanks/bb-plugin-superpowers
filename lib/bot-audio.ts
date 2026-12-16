/** One foreground utterance at a time. No service keys or saved recordings. */
const maxBytes = 8 * 1024 * 1024;
const maxMs = 60_000;

// A sustained voice-level signal followed by a deliberate pause. Short
// clicks and a steady noise floor must not start an automatic turn.
export function voicePause() {
  let floor = 0.003, consecutive = 0, last = 0, voiced = false;
  return (ms: number, rms: number): "quiet" | "voice" | "pause" => {
    if (rms > Math.max(0.017, floor * 3)) {
      if (++consecutive >= 4) voiced = true;
      if (voiced) last = ms;
    } else {
      if (!voiced) floor = floor * 0.95 + rms * 0.05;
      consecutive = 0;
    }
    if (voiced && ms - last >= 1500) return "pause";
    return voiced ? "voice" : "quiet";
  };
}

export type Clip = { file: File; automatic: boolean };
// Created during the Start tap and reused across turns. Never keep a live
// MediaStream between utterances. Suspended or absent meters mean review.
export function voiceMeter() {
  if (typeof AudioContext !== "undefined") {
    try {
      const meter = new AudioContext();
      void meter.resume().catch(() => {});
      return meter;
    } catch { /* review manually */ }
  }
}

export type CaptureRequest = {
  signal: AbortSignal;
  audio?: AudioContext;
  started: (finish: () => void, detection: boolean) => void;
};

export function captureVoice({ signal, audio, started }: CaptureRequest): Promise<Clip> {
  return new Promise((resolve, reject) => {
    let stream: MediaStream | undefined;
    let recorder: MediaRecorder | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let monitor: ReturnType<typeof setInterval> | undefined;
    let bytes = 0, done = false, stopped = false, automatic = false;
    const chunks: Blob[] = [];
    function release() {
      clearInterval(monitor);
      stream?.getTracks().forEach(track => track.stop());
      stream = undefined;
      source?.disconnect();
      source = undefined;
    }
    function cleanup() {
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      if (recorder) {
        recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
        if (recorder.state !== "inactive") {
          try { recorder.stop(); } catch { /* release the tracks below */ }
        }
      }
      release();
      chunks.length = 0;
    }
    function fail(message: string) {
      if (done) return;
      cleanup();
      reject(new Error(message));
    }
    function cancel() { fail("Recording cancelled."); }
    function finish(auto = false) {
      if (done || stopped || !recorder) return;
      stopped = true;
      automatic = auto;
      clearTimeout(timer);
      timer = setTimeout(() => fail("Couldn’t finish recording. Try again."), 4000);
      clearInterval(monitor);
      // Let the encoder flush its last dataavailable event before onstop
      // tears down the tracks. Abort, error and timeout still release them.
      try { recorder.stop(); } catch { fail("Recording stopped. Try again."); }
    }
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => fail("Microphone permission timed out. Try again."), 30_000);
    async function begin() {
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true }, video: false,
      });
      if (done || signal.aborted) {
        acquired.getTracks().forEach(track => track.stop());
        return;
      }
      stream = acquired;
      for (const track of acquired.getAudioTracks()) {
        track.onended = () => { if (!stopped) fail("Microphone disconnected. Try again."); };
      }
      recorder = new MediaRecorder(acquired);
      recorder.onerror = () => fail("The microphone stopped. Try again.");
      recorder.ondataavailable = event => {
        if (!event.data.size || done) return;
        bytes += event.data.size;
        if (bytes > maxBytes) return fail("Recording too large. Try a shorter turn.");
        chunks.push(event.data);
      };
      recorder.onstop = () => {
        if (!stopped || !bytes || done) return fail("No recording. Check the microphone and try again.");
        const type = recorder?.mimeType || chunks[0]?.type || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const file = new File(chunks, "voice." + ext, { type });
        cleanup();
        resolve({ file, automatic });
      };
      recorder.start(1000);
      clearTimeout(timer);
      timer = setTimeout(() => finish(), maxMs);
      if (audio && audio.state === "running") {
        try {
          const analyser = audio.createAnalyser();
          analyser.fftSize = 2048;
          source = audio.createMediaStreamSource(acquired);
          source.connect(analyser);
          const data = new Float32Array(analyser.fftSize);
          const detect = voicePause();
          const since = performance.now();
          monitor = setInterval(() => {
            if (done || stopped) return;
            if (audio?.state !== "running") return fail("Listening paused. Start again when ready.");
            analyser.getFloatTimeDomainData(data);
            const rms = Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
            const elapsed = performance.now() - since;
            const phase = detect(elapsed, rms);
            if (phase === "pause") finish(true);
            if (phase === "quiet" && elapsed > 15_000) fail("No speech detected. The mic is off.");
          }, 50);
        } catch { /* manual turn */ }
      }
      started(() => finish(), monitor !== undefined);
    }
    void begin().catch(error => fail(error?.name === "NotAllowedError"
      ? "Allow microphone access in this browser to talk."
      : "Can’t start the microphone. Check the device and try again."));
  });
}

// Never delegate the reply to a remote speech service.
export function localVoice() {
  try {
    const available = window.speechSynthesis.getVoices().filter(v => v.localService);
    const lang = navigator.language.toLowerCase();
    return available.find(v => v.lang.toLowerCase() === lang && v.default)
      ?? available.find(v => v.lang.toLowerCase() === lang)
      ?? available.find(v => v.lang.split("-")[0]?.toLowerCase() === lang.split("-")[0])
      ?? available.find(v => v.default) ?? available[0];
  } catch { return undefined; }
}

export function playVoice(text: string, signal: AbortSignal): Promise<boolean> {
  const voice = localVoice();
  if (!voice || !text || signal.aborted || typeof SpeechSynthesisUtterance === "undefined") return Promise.resolve(false);
  const synth = window.speechSynthesis;
  // The queue belongs to the whole document. Never replace ongoing speech.
  if (synth.speaking || synth.pending || synth.paused) return Promise.resolve(false);
  return new Promise<boolean>(resolve => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    const timer = setTimeout(cancel, 65_000);
    const startTimer = setTimeout(cancel, 5000);
    let finished = false;
    function finish(ok: boolean) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(startTimer);
      utterance.onend = utterance.onerror = utterance.onstart = null;
      signal.removeEventListener("abort", cancel);
      resolve(ok);
    }
    function cancel() {
      if (finished) return;
      finish(false);
      if (synth.speaking || synth.pending) synth.cancel();
    }
    signal.addEventListener("abort", cancel, { once: true });
    utterance.onstart = () => clearTimeout(startTimer);
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    try { synth.speak(utterance); } catch { finish(false); }
  }).catch(() => false);
}
