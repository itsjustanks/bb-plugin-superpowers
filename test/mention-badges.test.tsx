// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceSettings } from "../components/device-settings";
import { MentionBadges } from "../components/mention-badges";

function row(id: string, providerId: string, changes = {}) {
  return { id, providerId, visibility: "visible", deletedAt: null, pinnedAt: null, archivedAt: null, ...changes };
}
const rows = new Map<string, ReturnType<typeof row>>();
const lookup = vi.fn((id: string) => ({ thread: rows.get(id) ?? null }));

vi.mock("@get-bb/plugin-sdk/app", () => ({
  experimental_Icon: () => null,
  useSettings: () => ({ values: { density: "Comfortable" } }),
  experimental_useThread: (id: string) => lookup(id),
  experimental_useProviders: () => ({
    providers: [
      { id: "review", displayName: "Review AI" },
      { id: "claude-code", displayName: "Claude Code" },
    ],
  }),
  experimental_readPromptMentionClipboard: (el: HTMLElement) => {
    try {
      return { mention: JSON.parse(el.dataset.promptMentionResource ?? "") };
    } catch {
      return null;
    }
  },
}));

function chip(id: string, kind = "thread") {
  const el = document.createElement("span");
  el.className = "prompt-mention-pill";
  el.dataset.promptMention = "true";
  el.dataset.promptMentionResource = JSON.stringify({ kind, threadId: id, label: "Same name" });
  el.dataset.promptMentionSerializedText = "@thread:" + id;
  el.setAttribute("aria-label", "Open Thread: Same name");
  el.textContent = "Same name";
  return el;
}

// The two components and the row key mirror BB 0.52's stock suggestion list.
function Button({ choose }: { choose: () => void }) {
  return (
    <button type="button" title="Same name" onMouseDown={choose}>
      Same name
    </button>
  );
}
function Option({ choose }: { choose: () => void }) {
  return <Button choose={choose} />;
}
function Picker({
  ids,
  choose,
  owner = "bb--composer",
}: {
  ids: string[];
  choose: (id: string) => void;
  owner?: string;
}) {
  return (
    <div data-bb-plugin={owner}>
      <div className="@container/mention-menu">
        {ids.map((id) => (
          <Option key={JSON.stringify(["thread", id])} choose={() => choose(id)} />
        ))}
        <Option key={'["path","thr_a"]'} choose={() => choose("file")} />
        <Option key={'["plugin","thr_b"]'} choose={() => choose("plugin")} />
        <Option key="unknown" choose={() => choose("unknown")} />
      </div>
    </div>
  );
}

let fixture: HTMLDivElement;
beforeEach(() => {
  fixture = document.createElement("div");
  document.body.append(fixture);
  rows.set("thr_a", row("thr_a", "codex", { pinnedAt: 1 }));
  rows.set("thr_b", row("thr_b", "claude-code"));
  rows.set("thr_c", row("thr_c", "review", { archivedAt: 1 }));
  lookup.mockClear();
});
afterEach(() => {
  cleanup();
  fixture.remove();
  localStorage.clear();
  rows.clear();
  vi.unstubAllGlobals();
});

describe("BB thread mention badges", () => {
  it("lets a device hide the badges, release subscriptions and show an archived pin again", () => {
    rows.set("thr_a", row("thr_a", "codex", { archivedAt: 45, pinnedAt: 2 }));
    const subject = chip("thr_a");
    fixture.append(subject);
    const view = render(
      <>
        <DeviceSettings />
        <MentionBadges />
      </>,
    );
    expect(subject.getAttribute("aria-description")).toBe("Archived, pinned, Codex");
    const toggle = view.getByRole("switch", { name: "Thread mention badges" });
    fireEvent.click(toggle);
    expect(subject.hasAttribute("data-sp-mention")).toBe(false);
    expect(localStorage.getItem("superpowers/thread-mention-badges")).toBe("off");
    lookup.mockClear();
    fixture.append(chip("thr_b"));
    expect(lookup).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(subject.dataset.spMentionState).toBe("archived");
    expect(lookup.mock.calls).toEqual([["thr_a"], ["thr_b"]]);
  });

  it("keeps same-title results distinct across ranking changes and preserves BB's mouse handler", async () => {
    const choose = vi.fn();
    const view = render(<Picker ids={["thr_a", "thr_b"]} choose={choose} />);
    render(<MentionBadges />);
    const labels = () => Array.from(view.container.querySelectorAll("button"), (b) => b.dataset.spMention);
    expect(labels()).toEqual(["Pinned · Codex", "Open · Claude", undefined, undefined, undefined]);
    view.rerender(<Picker ids={["thr_b", "thr_a"]} choose={choose} />);
    await waitFor(() => expect(labels().slice(0, 2)).toEqual(["Open · Claude", "Pinned · Codex"]));
    const first = view.getAllByRole("button")[0]!;
    expect(first.getAttribute("aria-description")).toBe("Open, not pinned, Claude Code");
    fireEvent.mouseDown(first);
    expect(choose.mock.calls).toEqual([["thr_b"]]);
  });

  it("doesn't treat another plugin's menu, an unkeyed button or a file as a thread", () => {
    render(<Picker ids={["thr_a"]} choose={() => {}} owner="custom" />);
    fixture.append(chip("thr_b", "path"), chip("thr_a", "project"), chip("thr_a", "plugin"));
    fixture.insertAdjacentHTML(
      "beforeend",
      '<div class="@container/mention-menu"><button type="button" title="Same name">Same name</button></div>',
    );
    render(<MentionBadges />);
    expect(lookup).not.toHaveBeenCalled();
    expect(document.querySelector("[data-sp-mention]")).toBeNull();
  });

  it("updates the same draft and historical reference without changing their text or opening a chat", () => {
    const draft = chip("thr_a");
    const history = chip("thr_a");
    draft.setAttribute("aria-description", "Original");
    fixture.append(draft, history);
    const original = fixture.innerHTML;
    const view = render(<MentionBadges />);
    expect(lookup.mock.calls).toEqual([["thr_a"]]);
    expect(draft.dataset.spMention).toBe("Pinned · Codex");
    expect(history.dataset.spMention).toBe("Pinned · Codex");
    expect(draft.getAttribute("aria-description")).toBe("Original. Open, pinned, Codex");
    expect(draft.getAttribute("aria-label")).toBe("Open Thread: Same name");
    expect(draft.dataset.promptMentionSerializedText).toBe("@thread:thr_a");
    expect(draft.textContent).toBe("Same name");
    rows.set("thr_a", row("thr_a", "codex", { archivedAt: 2 }));
    view.rerender(<MentionBadges />);
    expect(draft.dataset.spMention).toBe("Archived · Codex");
    expect(history.dataset.spMentionState).toBe("archived");
    rows.set("thr_a", row("thr_a", "review"));
    view.rerender(<MentionBadges />);
    expect(draft.dataset.spMention).toBe("Open · Review AI");
    view.unmount();
    expect(fixture.innerHTML).toBe(original);
  });

  it("tracks inserted, retargeted and removed nodes, even if the label never changes", async () => {
    const view = render(<MentionBadges />);
    const draft = chip("thr_b");
    fixture.append(draft);
    await waitFor(() => expect(draft.dataset.spMention).toBe("Open · Claude"));
    draft.dataset.promptMentionResource = chip("thr_c").dataset.promptMentionResource;
    await waitFor(() => expect(draft.dataset.spMention).toBe("Archived · Review AI"));
    draft.dataset.promptMentionResource = "{";
    await waitFor(() => expect(draft.dataset.spMention).toBeUndefined());
    draft.dataset.promptMentionResource = chip("thr_a").dataset.promptMentionResource;
    await waitFor(() => expect(draft.dataset.spMention).toBe("Pinned · Codex"));
    draft.remove();
    await waitFor(() => expect(draft.dataset.spMention).toBeUndefined());
    expect(draft.hasAttribute("aria-description")).toBe(false);
    view.unmount();
  });

  it("recognises only BB's own relative message references", async () => {
    const links = [
      "/projects/proj_a/threads/thr_a#msg=15",
      "/threads/thr_b#msg=1",
      "https://example.org/threads/thr_b#msg=2",
      "/threads/thr_a#msg=bad",
      "/threads/thr_b",
    ];
    for (const href of links) {
      const link = document.createElement("a");
      link.setAttribute("href", href);
      link.className = "prompt-mention-pill";
      fixture.append(link);
    }
    render(<MentionBadges />);
    expect(lookup.mock.calls).toEqual([["thr_a"], ["thr_b"]]);
    const first = fixture.querySelector("a")!;
    first.href = "/threads/thr_c#msg=2";
    await waitFor(() => expect(first.dataset.spMention).toBe("Archived · Review AI"));
  });

  it("leaves hidden, unknown, deleted, malformed or mismatched targets unlabelled", () => {
    rows.set("thr_hide", row("thr_hide", "review", { visibility: "hidden" }));
    rows.set("thr_del", row("thr_del", "review", { deletedAt: 12 }));
    rows.set("thr_other", row("thr_b", "review"));
    for (const id of ["thr_hide", "thr_del", "thr_missing", "thr_other", "bad:id", "thr_x/path"])
      fixture.append(chip(id));
    render(<MentionBadges />);
    expect(lookup.mock.calls).toHaveLength(4);
    expect(fixture.querySelector("[data-sp-mention]")).toBeNull();
  });

  it("defers off-screen history, ignores late visibility callbacks, and disconnects on reload", () => {
    const disconnect = vi.fn();
    let show!: (el: Element, visible: boolean) => void;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: (events: { target: Element; isIntersecting: boolean }[]) => void) {
          show = (target, isIntersecting) => callback([{ target, isIntersecting }]);
        }
        observe() {}
        unobserve() {}
        disconnect = disconnect;
      },
    );
    const historic = chip("thr_c");
    fixture.append(historic);
    const view = render(<MentionBadges />);
    expect(lookup).not.toHaveBeenCalled();
    act(() => show(historic, true));
    expect(historic.dataset.spMention).toBe("Archived · Review AI");
    act(() => show(historic, false));
    expect(historic.dataset.spMention).toBe("Archived · Review AI");
    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
    act(() => show(historic, true));
    expect(historic.dataset.spMention).toBeUndefined();
  });
});
