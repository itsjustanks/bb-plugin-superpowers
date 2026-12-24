// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaptureRequest, Clip } from "../lib/bot-audio";
import { useBotCall } from "../hooks/use-bot-call";

const wire = vi.hoisted(() => ({
  config: vi.fn(), transcribeVoice: vi.fn(), send: vi.fn(), get: vi.fn(),
  wait: vi.fn(), timeline: vi.fn(), capture: vi.fn(), play: vi.fn(), voice: vi.fn(), close: vi.fn(),
}));
vi.mock("@get-bb/plugin-sdk/app", () => ({
  useSdk: () => ({
    system: { config: wire.config, transcribeVoice: wire.transcribeVoice },
    threads: {
      send: wire.send, get: wire.get, interactions: { list: async () => [] },
      events: { wait: wire.wait }, timeline: wire.timeline,
    },
  }),
}));
vi.mock("../lib/bot-audio", () => ({
  captureVoice: wire.capture, localVoice: wire.voice, playVoice: wire.play,
  voiceMeter: () => ({ state: "running", close: wire.close }),
}));

const target = { id: "thr_team", projectId: "proj_a", providerId: "codex", environmentId: null };
const live = { ...target, status: "idle", visibility: "visible", archivedAt: null, deletedAt: null, queuedMessageCount: 0 };
const row = { threadId: target.id, turnId: "turn", kind: "conversation" };
let finish: (pause: boolean) => void;
let voices: EventTarget;
function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { resolve, promise };
}

beforeEach(() => {
  vi.resetAllMocks();
  voices = new EventTarget();
  vi.stubGlobal("speechSynthesis", voices);
  vi.stubGlobal("MediaRecorder", class {});
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn() } });
  wire.config.mockResolvedValue({ voiceTranscriptionEnabled: true });
  wire.get.mockResolvedValue(live);
  wire.close.mockResolvedValue(undefined);
  wire.voice.mockReturnValue({ localService: true });
  wire.play.mockResolvedValue(true);
  wire.transcribeVoice.mockResolvedValue({ text: " Draft " });
  wire.send.mockResolvedValue({ messageSequence: 20, delivery: "sent" });
  wire.wait.mockResolvedValue({ ...row, type: "turn/completed", seq: 30,
    scope: { kind: "turn", turnId: row.turnId }, data: { status: "completed" } });
  wire.timeline.mockResolvedValue({ rows: [
    { ...row, role: "user", text: "Draft", messageSeq: 20 },
    { ...row, role: "assistant", text: "**Ready.**", messageSeq: 29 },
  ] });
  wire.capture.mockImplementation(({ started, signal, audio }: CaptureRequest) => {
    const clip = defer<Clip>();
    finish = automatic => clip.resolve({ file: new File(["clip"], "synthetic.webm"), automatic });
    started(() => finish(false), !!audio);
    signal.addEventListener("abort", () => finish(false), { once: true });
    return clip.promise;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

async function open() {
  const hook = renderHook(() => useBotCall(target));
  await waitFor(() => expect(hook.result.current.phase).toBe("ready"));
  return hook;
}

describe("Bot call controls", () => {
  it("does not record on open, and sends an edited transcript only once on confirmation", async () => {
    const { result } = await open();
    expect(result.current.handsFree).toBe(false);
    expect(wire.capture).not.toHaveBeenCalled();
    act(() => result.current.start());
    expect(result.current.phase).toBe("listening");
    await act(async () => result.current.finish());
    expect(result.current.phase).toBe("review");
    expect(result.current.draft).toBe("Draft");
    expect(wire.send).not.toHaveBeenCalled();
    act(() => result.current.setDraft("Edited"));
    await act(async () => { result.current.submit(); result.current.submit(); });
    expect(wire.send).toHaveBeenCalledTimes(1);
    expect(wire.send).toHaveBeenCalledWith({ threadId: target.id, mode: "start",
      input: [{ type: "text", text: "Edited", mentions: [] }] });
    expect(wire.play).toHaveBeenCalledWith("Ready.", expect.any(AbortSignal));
    expect(result.current.phase).toBe("paused");
    expect(wire.capture).toHaveBeenCalledTimes(1);
  });

  it("starts listening again only after successful playback, and Mute releases the session", async () => {
    const played = defer<boolean>();
    wire.play.mockReturnValue(played.promise);
    const { result } = await open();
    act(() => result.current.setHandsFree(true));
    act(() => result.current.start());
    await act(async () => finish(true));
    expect(result.current.phase).toBe("speaking");
    expect(wire.capture).toHaveBeenCalledTimes(1);
    await act(async () => played.resolve(true));
    expect(wire.capture).toHaveBeenCalledTimes(2);
    expect(wire.capture.mock.calls[1]?.[0].audio).toBe(wire.capture.mock.calls[0]?.[0].audio);
    await act(async () => result.current.pause());
    expect(wire.capture.mock.calls[1]?.[0].signal.aborted).toBe(true);
    expect(result.current.phase).toBe("paused");
    expect(wire.close).toHaveBeenCalledTimes(1);
    expect(wire.send).toHaveBeenCalledTimes(1);
  });

  it("interrupts playback before listening and requires review even after hands-free", async () => {
    const played = defer<boolean>();
    wire.play.mockReturnValue(played.promise);
    const { result } = await open();
    act(() => result.current.setHandsFree(true));
    act(() => result.current.start());
    await act(async () => finish(true));
    expect(result.current.phase).toBe("speaking");
    const oldSignal = wire.play.mock.calls[0]![1] as AbortSignal;
    const interrupt = result.current.interrupt;
    act(interrupt);
    expect(oldSignal.aborted).toBe(true);
    expect(result.current.phase).toBe("listening");
    expect(result.current.handsFree).toBe(false);
    act(interrupt);
    await act(async () => played.resolve(true));
    expect(wire.capture).toHaveBeenCalledTimes(2);
    expect(wire.capture.mock.calls[1]![0].audio).toBeUndefined();
    expect(wire.capture.mock.calls[1]![0].signal.aborted).toBe(false);
    await act(async () => finish(true));
    expect(result.current.phase).toBe("review");
    expect(wire.send).toHaveBeenCalledTimes(1);
    expect(wire.close).toHaveBeenCalledTimes(1);
  });

  it("Finish still reviews in hands-free mode and a changed bot blocks a confirmed send", async () => {
    const { result } = await open();
    act(() => result.current.setHandsFree(true));
    act(() => result.current.start());
    await act(async () => result.current.finish());
    expect(result.current.phase).toBe("review");
    wire.get.mockResolvedValue({ ...live, providerId: "other" });
    await act(async () => result.current.submit());
    expect(wire.send).not.toHaveBeenCalled();
    expect(result.current.draft).toBe("Draft");
    expect(result.current.phase).toBe("review");
    act(() => result.current.discard());
    expect(result.current.draft).toBe("");
    expect(result.current.reply).toBe("");
  });

  it("can choose text replies, which turns off hands-free and never speaks", async () => {
    const { result } = await open();
    act(() => result.current.setHandsFree(true));
    act(() => result.current.setReadAloud(false));
    expect(result.current.handsFree).toBe(false);
    act(() => result.current.start());
    await act(async () => result.current.finish());
    await act(async () => result.current.submit());
    expect(result.current.reply).toBe("Ready.");
    expect(result.current.phase).toBe("paused");
    expect(wire.play).not.toHaveBeenCalled();
  });

  it("does not keep hands-free armed if a local voice disappears", async () => {
    const { result } = await open();
    act(() => result.current.setHandsFree(true));
    wire.voice.mockReturnValue(undefined);
    act(() => { voices.dispatchEvent(new Event("voiceschanged")); });
    expect(result.current.handsFree).toBe(false);
    expect(result.current.speaker).toBe(false);
  });

  it.each(["switch", "background", "cancel"])("drops a delayed transcript after %s", async exit => {
    const pending = defer<{ text: string }>();
    wire.transcribeVoice.mockReturnValue(pending.promise);
    const { result, unmount } = await open();
    act(() => result.current.setHandsFree(true));
    act(() => result.current.start());
    await act(async () => finish(true));
    expect(result.current.phase).toBe("transcribing");
    if (exit === "switch") unmount();
    else if (exit === "background") act(() => { window.dispatchEvent(new Event("pagehide")); });
    else act(() => result.current.pause());
    expect(wire.transcribeVoice.mock.calls[0]?.[0].signal.aborted).toBe(true);
    await act(async () => pending.resolve({ text: "Late" }));
    expect(wire.send).not.toHaveBeenCalled();
    expect(wire.play).not.toHaveBeenCalled();
    expect(wire.close).toHaveBeenCalledTimes(1);
  });

  it.each(["queued", "uncertain"])("does not repeat a %s voice message or speak any reply", async mode => {
    if (mode === "queued") wire.send.mockResolvedValue({ delivery: "queued" });
    else wire.send.mockRejectedValue(new Error("no receipt"));
    const { result } = await open();
    act(() => result.current.setHandsFree(true));
    act(() => result.current.start());
    await act(async () => finish(true));
    expect(result.current.phase).toBe("checkChat");
    expect(wire.send).toHaveBeenCalledTimes(1);
    expect(wire.wait).not.toHaveBeenCalled();
    expect(wire.play).not.toHaveBeenCalled();
    expect(wire.capture).toHaveBeenCalledTimes(1);
  });

  it("stops when audio playback is blocked and leaves Play under user control", async () => {
    wire.play.mockResolvedValueOnce(false);
    const { result } = await open();
    act(() => result.current.setHandsFree(true));
    act(() => result.current.start());
    await act(async () => finish(true));
    expect(result.current.phase).toBe("paused");
    expect(result.current.note).toMatch(/Try Play/);
    await act(async () => result.current.replay());
    expect(wire.play).toHaveBeenCalledTimes(2);
    expect(wire.capture).toHaveBeenCalledTimes(1);
    expect(wire.send).toHaveBeenCalledTimes(1);
  });

  it("explains active work separately from voice configuration and keeps the microphone off", async()=>{
    wire.get.mockResolvedValue({...live,status:"active"});
    const {result}=renderHook(()=>useBotCall(target));
    await waitFor(()=>expect(result.current.phase).toBe("unavailable"));
    expect(result.current.problem).toBe("busy");
    expect(result.current.note).toMatch(/working on a reply/);
    expect(wire.capture).not.toHaveBeenCalled();
  });

  it("refuses to start without BB transcription", async () => {
    wire.config.mockResolvedValue({ voiceTranscriptionEnabled: false });
    const { result } = renderHook(() => useBotCall(target));
    await waitFor(() => expect(result.current.phase).toBe("unavailable"));
    expect(wire.get).not.toHaveBeenCalled();
    expect(wire.capture).not.toHaveBeenCalled();
  });
});
