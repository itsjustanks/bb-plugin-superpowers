// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureVoice, localVoice, playVoice, voiceMeter, voicePause } from "../lib/bot-audio";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function rig(meter = false) {
  const track = { stop: vi.fn(), onended: null as null | (() => void) };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const get = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: get } });
  let record: Recorder | undefined;
  class Recorder {
    state = "inactive";
    mimeType = "audio/mp4";
    constructor() { record = this; }
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      Promise.resolve().then(() => {
        this.ondataavailable?.({ data: new Blob(["audio"]) });
        this.onstop?.();
      });
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  let level = 0;
  const closed = vi.fn(async () => {});
  if (meter) vi.stubGlobal("AudioContext", class {
    state = "running";
    resume = async () => {};
    close = closed;
    createAnalyser() { return { getFloatTimeDomainData(data: Float32Array) { data.fill(level); } }; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  });
  const ctrl = new AbortController();
  const started = vi.fn<(end: () => void, detection: boolean) => void>();
  return {
    get, stream, track, ctrl, started, closed, recorder: () => record,
    level: (v: number) => { level = v; },
    begin: (handsFree = true) => captureVoice({ signal: ctrl.signal, audio: handsFree ? voiceMeter() : undefined, started }),
  };
}

describe("Per-turn microphone", () => {
  it("needs sustained sound and a long enough pause", () => {
    const hear = voicePause();
    for (let i = 0; i < 3; i++) expect(hear(50 * i, .1)).toBe("quiet");
    expect(hear(400, 0)).toBe("quiet");
    for (let t = 500; t < 700; t += 50) hear(t, .12);
    expect(hear(2000, 0)).toBe("voice");
    expect(hear(2100, .1)).toBe("voice");
    expect(hear(2490, 0)).toBe("voice");
    expect(hear(4000, 0)).toBe("pause");
  });

  it("never treats a tap on Finish as permission to send automatically", async () => {
    const h = rig(true);
    const result = h.begin();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.get).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    expect(h.started.mock.calls[0]?.[1]).toBe(true);
    h.started.mock.calls[0]![0]();
    const clip = await result;
    expect(clip.file.name).toBe("voice.m4a");
    expect(clip.file.size).toBe(5);
    expect(clip.automatic).toBe(false);
    expect(h.track.stop).toHaveBeenCalledOnce();
    expect(h.closed).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes recording before returning a pause-detected clip", async () => {
    const h = rig(true);
    const result = h.begin();
    h.level(.2);
    await vi.advanceTimersByTimeAsync(600);
    h.level(.001);
    await vi.advanceTimersByTimeAsync(1600);
    expect((await result).automatic).toBe(true);
    expect(h.recorder()?.state).toBe("inactive");
    expect(h.track.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves the user in control if detection is unsupported or a clip reaches the limit", async () => {
    const h = rig();
    const result = h.begin();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.started.mock.calls[0]?.[1]).toBe(false);
    expect((await result).automatic).toBe(false);
    expect(h.track.stop).toHaveBeenCalledOnce();
  });

  it("stops silence without transcribing", async () => {
    const h = rig(true);
    const fail = expect(h.begin()).rejects.toThrow(/No speech/);
    await vi.advanceTimersByTimeAsync(16_000);
    await fail;
    expect(h.track.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("disposes a late microphone grant after an abandoned permission sheet", async () => {
    const h = rig();
    let grant!: () => void;
    h.get.mockImplementationOnce(() => new Promise(resolve => { grant = () => resolve(h.stream); }));
    const result = h.begin();
    h.ctrl.abort();
    grant();
    await expect(result).rejects.toThrow("cancelled");
    expect(h.started).not.toHaveBeenCalled();
    expect(h.track.stop).toHaveBeenCalledOnce();
    expect(h.recorder()).toBeUndefined();
  });

  it.each(["abort","disconnect","error","tooLarge"] as const)("cleans up on %s", async reason => {
    const h = rig(true);
    const result = h.begin();
    await vi.advanceTimersByTimeAsync(10);
    if (reason === "abort") h.ctrl.abort();
    if (reason === "disconnect") h.track.onended?.();
    if (reason === "error") h.recorder()?.onerror?.();
    if (reason === "tooLarge") h.recorder()?.ondataavailable?.({ data: { size: 9 * 1024 * 1024 } as Blob });
    await expect(result).rejects.toThrow();
    expect(h.recorder()?.state).toBe("inactive");
    expect(h.track.stop).toHaveBeenCalledOnce();
    expect(h.closed).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

function speech(local = true) {
  const voice = { name: "Device voice", lang: navigator.language, localService: true };
  const synth = {
    speaking: false, pending: false, paused: false, speak: vi.fn<(u: SpeechSynthesisUtterance) => void>(),
    getVoices: () => [
      { name: "Online", lang: navigator.language, localService: false, default: true },
      ...(local ? [voice] : []),
    ], cancel: vi.fn(),
  };
  vi.stubGlobal("speechSynthesis", synth);
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
  return { synth, voice, ctrl: new AbortController() };
}

describe("Local voice only", () => {
  it("doesn't play through a remote default", async () => {
    const { synth, ctrl } = speech(false);
    expect(localVoice()).toBeUndefined();
    expect(await playVoice("Hi", ctrl.signal)).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled();
  });
  it("leaves ongoing speech alone", async () => {
    const { synth, ctrl } = speech();
    synth.speaking = true;
    expect(await playVoice("Hi", ctrl.signal)).toBe(false);
    ctrl.abort();
    expect(synth.speak).not.toHaveBeenCalled();
    expect(synth.cancel).not.toHaveBeenCalled();
  });
  it("uses the installed voice and cancels only while its utterance is outstanding", async () => {
    const { synth, ctrl, voice } = speech();
    const result = playVoice("Hi", ctrl.signal);
    expect(synth.speak.mock.calls[0]?.[0]).toMatchObject({ text: "Hi", voice });
    synth.speaking = true;
    ctrl.abort();
    expect(await result).toBe(false);
    expect(synth.cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("offers manual playback again when automatic audio is blocked", async () => {
    const { ctrl } = speech();
    const result = playVoice("Hi", ctrl.signal);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await result).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
