// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeviceSettings } from "../components/device-settings";
import { mountHistoryLoading } from "../components/history-loading";

// The adaptive row preview reads the shared BB density even on the history settings page.
vi.mock("@get-bb/plugin-sdk/app", () => ({
  experimental_Icon: () => null,
  useSettings: () => ({ values: { density: "Compact" } }),
}));

let mounted: AbortController;
function mount() {
  mounted = new AbortController();
  return mountHistoryLoading({ signal: mounted.signal });
}

afterEach(() => {
  mounted?.abort();
  cleanup();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
});

// BB 0.52's timeline image preview puts a display:contents div between the
// marker and the row container. It has no layout box, but affects selectors.
function page({ attached = true, retry = false, level = "top-level", boundary = "contents" } = {}) {
  const rows = <div className="relative"><div data-timeline-row-list={level} /></div>;
  const view = render(
    <div data-thread-window="">
      <div data-page-scroll-viewport="">
        <div className="min-h-full">
          <div className="min-w-0" data-scroll-attached={attached ? "" : undefined}>
            <div className="flex flex-1">
              <div className="flex justify-center pt-2 mb-3">
                {retry ? <button type="button">Load older messages</button> :
                  <span role="status" aria-live="polite">Loading older messages…</span>}
              </div>
              {boundary ? <div className={boundary}>{rows}</div> : rows}
            </div>
          </div>
        </div>
      </div>
    </div>,
  );
  const contents = view.container.querySelector(".min-w-0")!;
  const marker = view.container.querySelector(".justify-center")!;
  return { contents, marker, status: marker.firstElementChild!, root: contents.parentElement! };
}

describe("history loading", () => {
  it.each(["contents", ""])("gates only the attached timeline with boundary %j and restores on scroll", boundary => {
    mount();
    const pinned = page({ boundary });
    const reading = page({ attached: false, boundary });
    const offset = (el: Element) => getComputedStyle(el).translate;
    expect(offset(pinned.marker)).toContain("--sp-history-distance");
    expect(offset(pinned.status)).toContain("--sp-history-distance");
    expect(pinned.status.getAttribute("aria-live")).toBe("polite");
    expect(pinned.status.textContent).toBe("Loading older messages…");
    expect(offset(reading.marker)).toBe("none");
    pinned.contents.removeAttribute("data-scroll-attached");
    expect(offset(pinned.marker)).toBe("none");
    expect(offset(pinned.status)).toBe("none");
    pinned.contents.setAttribute("data-scroll-attached", "");
    expect(offset(pinned.marker)).toContain("--sp-history-distance");
  });

  it("leaves enough room to scroll up in short chats, even while reading", () => {
    mount();
    for (const attached of [true, false]) {
      const { root, marker } = page({ attached });
      expect(getComputedStyle(root).minHeight).toContain("100% +");
      expect(getComputedStyle(marker).marginBlockStart).toBe("auto");
    }
  });

  it("never moves BB's retry button, a nested list or an unrelated status", () => {
    mount();
    const retry = page({ retry: true });
    const nested = page({ level: "bundle" });
    const unrelated = page({ boundary: "unrelated" });
    const unknown = page();
    unknown.status.removeAttribute("aria-live");
    for (const el of [retry.marker, retry.status, nested.marker, nested.status, unknown.marker, unrelated.marker]) {
      expect(getComputedStyle(el).translate).toBe("none");
    }
    const normalHeight = getComputedStyle(document.body).minHeight;
    expect(getComputedStyle(nested.root).minHeight).toBe(normalHeight);
    expect(getComputedStyle(unknown.root).minHeight).toBe(normalHeight);
    expect(getComputedStyle(unrelated.root).minHeight).toBe(normalHeight);
    expect(getComputedStyle(retry.root).minHeight).toContain("100% +");
  });

  it("responds to the device switch and cleans up on reload", () => {
    const style = () => document.querySelector('style[data-superpowers="history-loading"]');
    const dispose = mount();
    const view = render(<DeviceSettings />);
    expect(view.container.querySelector(".sp-layout-sample")?.getAttribute("data-size")).toBe("compact");
    const setting = view.getByRole("switch", { name: "Load older messages on scroll" });
    expect(style()).not.toBeNull();
    fireEvent.click(setting);
    expect(style()).toBeNull();
    expect(localStorage.getItem("superpowers/history-loading")).toBe("off");
    dispose?.();
    mount();
    expect(style()).toBeNull();
    fireEvent.click(setting);
    expect(document.querySelectorAll('style[data-superpowers="history-loading"]')).toHaveLength(1);
    mounted.abort();
    expect(style()).toBeNull();
    fireEvent.click(setting);
    fireEvent.click(setting);
    expect(style()).toBeNull();
  });
});
