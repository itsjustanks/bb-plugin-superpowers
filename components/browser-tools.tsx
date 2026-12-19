import { useLayoutEffect, useRef } from "react";
import {
  experimental_useAppPanel as useAppPanel,
  experimental_usePanelTabs as usePanelTabs,
  type ExperimentalPluginBrowserToolbarActionProps,
} from "@get-bb/plugin-sdk/app";
import { activeBrowser, followBrowser, leaveBrowser } from "@/lib/browser-layout";
import { browserWide } from "@/lib/device-toggle";
import { useDeviceToggle } from "./device-settings";
import { Icon } from "./ui/icon";

export function BrowserTools({ threadId, tabId, isCompactViewport }: ExperimentalPluginBrowserToolbarActionProps) {
  const wide = useDeviceToggle(browserWide);
  const marker = useRef<HTMLSpanElement>(null);
  const panel = useAppPanel();
  const tabs = usePanelTabs();
  // BB passes an opaque panel key on New thread and plugin pages. The
  // controller above is already scoped to that surface.
  const tab = activeBrowser(tabs, tabId);
  const back = threadId.startsWith("thr_") ? "Back to chat" : "Return";
  const enabled = !!tab && wide;
  useLayoutEffect(() => {
    if (!marker.current || !enabled) return;
    return followBrowser(marker.current, tabId, () => !!activeBrowser(panel.getTabs(), tabId));
  }, [enabled, panel, tabId, threadId]);

  if (!tab) return null;
  function leave(close: boolean) {
    const current = activeBrowser(panel.getTabs(), tabId);
    if (!marker.current || !current || (close && !current.closable)) return;
    leaveBrowser(marker.current, tabId);
    if (close) panel.closeTab(tabId);
    else panel.close();
  }
  return <span ref={marker} className="sp-browser-tools">
    <button type="button" title={back + " · Keep this page open"} aria-label={back}
      onClick={() => leave(false)}>
      <Icon name="MessageSquare" className="size-4" />
      {!isCompactViewport && <span>{back}</span>}
    </button>
    {tab.closable && <button type="button" title="Close browser tab" aria-label="Close browser tab"
      onClick={() => leave(true)}><Icon name="X" className="size-4" /></button>}
  </span>;
}
