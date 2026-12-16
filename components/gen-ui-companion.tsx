import { useEffect, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";

type State = "checking" | "running" | "disabled" | "stopped" | "missing" | "unknown";
const lines: Record<State, string> = {
  checking: "Checking Generative UI…",
  running: "Generative UI is running.",
  disabled: "Generative UI is installed but disabled.",
  stopped: "Generative UI needs attention in Plugins.",
  missing: "Recommended companion · Generative UI",
  unknown: "Couldn’t check Generative UI.",
};

// Never navigate away from an unsaved assistant editor or request installation
// from a chat. BB's Plugins page owns installation, permissions and updates.
export function GenUiCompanion({ inline = false }: { inline?: boolean }) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [state, setState] = useState<State>("checking");
  const [generation, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      setState("checking");
      try {
        const { plugins } = await sdk.plugins.list({ signal });
        if (signal.aborted) return;
        const match = plugins.find(p => p.id === "genui");
        setState(!match || match.status === "missing" ? "missing"
          : !match.enabled ? "disabled" : match.status === "running" ? "running" : "stopped");
      } catch {
        if (!signal.aborted) setState("unknown");
      }
    }
    void check();
    return () => controller.abort();
  }, [sdk, generation]);

  const installed = state === "running" || state === "disabled" || state === "stopped";
  const guide = state === "missing" ? "In Settings → Plugins, search for Generative UI by ComicBit."
    : state === "running" ? "New sessions can show inline cards."
    : state === "checking" ? "" : "Check Settings → Plugins. Plain text still works.";
  if (inline) return <small role="status" className="sp-companion-note">{lines[state]} {guide}</small>;
  return <section aria-label="Optional companion" className="sp-companion">
    <strong role="status">{lines[state]}</strong>
    <p>Compare options, check progress and review images directly in chat. {guide}</p>
    <div className="sp-setup-actions">
      <button type="button" onClick={() => installed && navigate.experimental_toPluginManagement
        ? navigate.experimental_toPluginManagement("genui") : navigate.experimental_toSettings({section:"plugins"})}>
        {installed ? "Manage Generative UI" : "Open Plugins"}
      </button>
      <button type="button" aria-label="Check Generative UI again" aria-disabled={state === "checking"}
        onClick={() => { if (state !== "checking") refresh(previous => previous + 1); }}>Refresh</button>
    </div>
  </section>;
}
