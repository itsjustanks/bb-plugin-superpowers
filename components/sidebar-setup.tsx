import { useBbNavigate, useSdk, useSettings } from "@get-bb/plugin-sdk/app";
import { useEffect, useState } from "react";
import { parseSettings } from "@/lib/settings";
import { GenUiCompanion } from "./gen-ui-companion";
import { VisualShortcuts } from "./visual-shortcuts";

type Pick = { label: string; selected: boolean };
type Choices = { list: Pick; navigation: Pick };

// Automatic is a preference, not a guarantee about the resolved plugin.
// Keep just the two labels. Never retain settings for unrelated surfaces.
function choice(value: unknown, expected: string): Pick {
  if (value === expected) return { label: "Superpowers", selected: true };
  const known: Record<string, string> = {
    "__automatic__": "Automatic",
    "chat-sidebar/chats": "Chat Sidebar",
    "thread-list/thread-list": "BB thread list",
    "navigation/top-list": "Top list",
    "navigation/rail": "Icon rail",
  };
  if (typeof value !== "string" || !value) return { label: "Unavailable", selected: false };
  return { label: Object.hasOwn(known, value) ? known[value]! : "Another plugin", selected: false };
}

export function SidebarSetup() {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const { values } = useSettings();
  const { foldChildren, expandChildren } = parseSettings(values);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [busy, setBusy] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      setBusy(true);
      try {
        const { preferences } = await sdk.system.uiPreferences.list({ signal });
        if (!signal.aborted) setChoices({
          list: choice(preferences["sidebar.threadListProvider"]?.value, "superpowers/chats"),
          navigation: choice(preferences["sidebar.navigationProvider"]?.value, "superpowers/adaptive"),
        });
      } catch {
        if (!signal.aborted) setChoices(null);
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }
    void read();
    return () => controller.abort();
  }, [sdk, refresh]);

  const complete = choices?.list.selected && choices.navigation.selected;
  return <div className="sp-setup">
    <div aria-live="polite" aria-busy={busy}>
      {choices ? <dl>
        <div><dt>Sidebar thread list</dt><dd data-selected={choices.list.selected}>{choices.list.label}</dd></div>
        <div><dt>Navigation</dt><dd data-selected={choices.navigation.selected}>{choices.navigation.label}</dd></div>
      </dl> : <p>{busy ? "Checking sidebar settings…" : "Couldn’t read sidebar settings. Open Appearance to check them."}</p>}
      {choices && <p>{complete
        ? "Both choices are set to Superpowers. You can change either one at any time."
        : choices.list.selected
          ? "Choose Superpowers for Navigation to add quick access on phones, or keep your current layout."
          : "In Appearance, set Sidebar thread list to Superpowers. Navigation is optional."}</p>}
    </div>
    {choices?.list.selected && (!foldChildren || !expandChildren) && (
      <p>To browse children in the sidebar, turn on{" "}
        {!foldChildren && <strong>Fold sub-agents into their parent chat</strong>}
        {!foldChildren && !expandChildren && " and "}
        {!expandChildren && <strong>Expandable sub-agents</strong>}
        {" "}in Superpowers settings.
      </p>
    )}
    <div className="sp-setup-actions">
      <button type="button" onClick={() => navigate.experimental_toSettings({section: "appearance"})}>
        Open Appearance
      </button>
      <button type="button" aria-label="Refresh sidebar settings" aria-disabled={busy}
        onClick={() => { if (!busy) setRefresh(n => n + 1); }}>Refresh</button>
    </div>
    <details className="sp-setup-guide">
      <summary>Get started in three steps</summary>
      <ol>
        <li><b>Choose a layout.</b> Open This device to preview row sizes. View options in the sidebar opens your folders.</li>
        <li><b>Pin a bot.</b> Use a top-level chat’s menu, then its avatar to set a purpose, rules and apps.</li>
        <li><b>Find your next action.</b> Needs you goes straight to the waiting chat. Chat tools in the composer can add context to a draft.</li>
      </ol>
    </details>
    <GenUiCompanion />
    <VisualShortcuts />
  </div>;
}
