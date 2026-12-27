// @vitest-environment jsdom
import { SETTINGS } from "../lib/settings";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderHandoff } from "../components/provider-handoff";
import { thread } from "./fixtures";

const source = thread("thr_start", { title: "Review" });
const latest = thread("thr_finish", { providerId: "codex", title: "First generated name" });
const link = { from: source.id, to: latest.id, separate: false };
const marker = "Continue from @thread:" + source.id;
const header = {
  text: marker + "\n\nNext task",
  mentions: [{ kind: "thread", threadId: source.id, from: 14, to: marker.length }],
};
const blank = { text: "", mentions: [] };
const model = (id: string) => ({
  key: id,
  scope: { kind: "thread", threadId: id },
  isSubmitting: false,
  selection: { providerId: "codex" },
  draft: id === source.id ? header : blank,
});
let composer = model(source.id);
let settings = { replaceProviderSwitches: true, groupProviderSwitches: true, foldChildren: true };
const rpc = vi.fn(async () => ({ revision: 2, links: [link] }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@get-bb/plugin-sdk/app", () => ({
  useComposer: () => composer,
  useSettings: () => ({ values: settings }),
  experimental_useSidebarThreads: () => ({ threads: [source, latest] }),
  useRealtime: () => {},
  useRealtimeConnectionState: () => "connected",
  useRpc: () => ({ call: rpc }),
}));

beforeEach(() => {
  composer = model(source.id);
  settings = { replaceProviderSwitches: true, groupProviderSwitches: true, foldChildren: true };
  rpc.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mount() {
  const view = render(<ProviderHandoff />);
  function update(next: Partial<typeof composer>) {
    composer = { ...composer, ...next };
    view.rerender(<ProviderHandoff />);
  }
  return {
    update,
    sending: () => update({ draft: blank, isSubmitting: true }),
    arrive: () => update(model(latest.id)),
  };
}
const accepted = [
  "switch_replace",
  {
    mode: "automatic",
    from: source.id,
    to: latest.id,
    providerId: "codex",
    arrivalTitle: latest.title,
  },
];

describe("BB provider picker", () => {
  it("defaults a verified switch to keeping the previous title and pin, even on a named arrival", async () => {
    settings.replaceProviderSwitches = SETTINGS.replaceProviderSwitches.default;
    const flow = mount();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    flow.sending();
    flow.arrive();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith(...accepted));
  });
  it.each([true, false])(
    "joins a real send to a fresh matching arrival (cleared first %s)",
    async (cleared) => {
      const flow = mount();
      const toggle = screen.getByRole("checkbox", { name: /Replace Claude Code with Codex/ });
      expect((toggle as HTMLInputElement).checked).toBe(true);
      expect(rpc).not.toHaveBeenCalled();
      if (cleared) flow.update({ draft: blank });
      flow.sending();
      expect(rpc).not.toHaveBeenCalled();
      flow.arrive();
      await waitFor(() => expect(rpc).toHaveBeenCalledWith(...accepted));
      flow.update(model(latest.id));
      expect(rpc.mock.calls).toHaveLength(2); // one index read, one transfer
    },
  );
  it("survives a source unmount before the destination mounts", async () => {
    const flow = mount();
    flow.update({ isSubmitting: true });
    cleanup();
    composer = model(latest.id);
    mount();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith(...accepted));
  });
  it("honours BB's single-newline handoff after an edit", async () => {
    composer.draft = { ...header, text: marker + "\nNext task" };
    const flow = mount();
    expect(screen.getByRole("checkbox")).toBeTruthy();
    flow.sending();
    flow.arrive();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith(...accepted));
  });
  it("does not let an existing pane consume a subsequent picker submission", async () => {
    composer = model(latest.id);
    const oldTab = mount();
    composer = model(source.id);
    const sourceTab = mount();
    sourceTab.sending();
    oldTab.update(model(latest.id));
    expect(rpc).not.toHaveBeenCalled();
    sourceTab.arrive();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith(...accepted));
  });
  it("does not replace on a failed send with a restored draft", () => {
    const flow = mount();
    flow.sending();
    flow.update(model(source.id));
    flow.arrive();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("requires an actual submit, even with a selected provider and handoff block", () => {
    const flow = mount();
    flow.arrive();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("respects group-only through a failure and retry", () => {
    const flow = mount();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText(/Group only/)).toBeTruthy();
    flow.sending();
    flow.update(model(source.id));
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    flow.sending();
    flow.arrive();
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["replaceProviderSwitches", "groupProviderSwitches", "foldChildren"] as const)(
    "does nothing when %s is off",
    (key) => {
      settings[key] = false;
      const flow = mount();
      expect(screen.queryByRole("checkbox")).toBeNull();
      flow.sending();
      flow.arrive();
      expect(rpc).not.toHaveBeenCalled();
    },
  );
  it.each([
    { selection: { providerId: source.providerId } },
    { scope: { kind: "new-thread", threadId: source.id } },
    { draft: { ...header, mentions: [] } },
    { draft: { ...header, text: "Please " + marker } },
    { draft: { ...header, mentions: [{ ...header.mentions[0]!, threadId: "thr_other" }] } },
  ])("ignores ordinary mentions, other scopes and same-provider changes (%#)", (state) => {
    Object.assign(composer, state);
    const flow = mount();
    expect(screen.queryByRole("checkbox")).toBeNull();
    flow.sending();
    flow.arrive();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("expires consent even when the destination never opens", () => {
    vi.useFakeTimers();
    const flow = mount();
    flow.sending();
    act(() => vi.advanceTimersByTime(60_001));
    flow.arrive();
    expect(rpc).not.toHaveBeenCalled();
  });
});
