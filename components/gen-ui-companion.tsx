import { useEffect, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";

type State = "checking" | "running" | "disabled" | "stopped" | "missing" | "unknown";
const optional = [
  { id:"bb-recap", label:"Recap", purpose:"Saved summaries when you return" },
  { id:"memory", label:"Memory", purpose:"Shared notes written from a bot chat" },
  { id:"automations", label:"Automations", purpose:"Bot schedules and child archive checks" },
  { id:"bb--mcp-gateway", label:"MCP connections", purpose:"Connected apps and chat access" },
] as const;
const labels: Record<State, string> = {
  running:"Running", checking:"Checking…", stopped:"Check plugin", disabled:"Disabled", missing:"Find in Plugins", unknown:"Check Plugins",
};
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
  const [states, setStates] = useState<Map<string, State> | "checking" | "unknown">("checking");
  const statusOf = (id: string) => typeof states === "string" ? states : states.get(id) ?? "missing";
  const state = statusOf("genui");
  const [generation, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      setStates("checking");
      try {
        const { plugins } = await sdk.plugins.list({ signal });
        if (signal.aborted) return;
        const known = new Map<string, State>();
        for (const id of inline ? ["genui"] : ["genui", ...optional.map(p => p.id)]) {
          const match = plugins.find(p => p.id === id);
          if (match && match.status !== "missing") known.set(id,
            !match.enabled ? "disabled" : match.status === "running" ? "running" : "stopped");
        }
        setStates(known);
      } catch {
        if (!signal.aborted) setStates("unknown");
      }
    }
    void check();
    return () => controller.abort();
  }, [sdk, generation, inline]);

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
    <div className="sp-companions">
      {optional.map(({id, label, purpose}) => {
        const value = statusOf(id);
        const manage = value === "running" || value === "disabled" || value === "stopped";
        return <button key={id} type="button" disabled={value === "checking"}
          aria-label={label + " · " + labels[value]}
          onClick={() => manage && navigate.experimental_toPluginManagement ?
            navigate.experimental_toPluginManagement(id) : navigate.experimental_toSettings({section:"plugins"})}>
          <span>{label}<small>{purpose}</small></span>
          <span data-running={value === "running" || undefined}>{labels[value]}</span>
        </button>;
      })}
    </div>
  </section>;
}
