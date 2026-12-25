import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { CliManagerCompanion } from "./cli-manager-companion";
import { genUiRepo, installGenUi, reviewGenUi, type GenUiReview } from "@/lib/gen-ui-install";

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

function GenUiInstall({ refresh }: { refresh: () => void }) {
  const { plugins } = useSdk();
  const [plan, show] = useState<GenUiReview | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "installing" | "unavailable" | "uncertain">("idle");
  const request = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restore = useRef(false);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    if (plan) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.parentElement?.scrollIntoView?.({ block: "nearest" });
    } else if (restore.current) trigger.current?.focus();
    restore.current = false;
  }, [plan]);
  async function review() {
    if (request.current || plan) return;
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    const match = await reviewGenUi(plugins, controller.signal).catch(() => null);
    if (controller.signal.aborted) return;
    request.current = null;
    setStatus(match ? "idle" : "unavailable");
    show(match);
  }
  async function install() {
    if (request.current || !plan || status !== "idle") return;
    const controller = new AbortController();
    request.current = controller;
    setStatus("installing");
    try {
      await installGenUi(plugins, plan, controller.signal);
      if (!controller.signal.aborted) refresh();
    } catch {
      // The reply may have been lost after BB accepted the installation.
      // Discard the confirmation and require an explicit status refresh.
      if (!controller.signal.aborted) {
        show(null);
        setStatus("uncertain");
      }
    }
  }
  if (status === "uncertain") return <p role="alert">Couldn’t confirm installation. Refresh the status or check Plugins before trying again.</p>;
  if (!plan) return <>
    <button type="button" ref={trigger} aria-disabled={status === "loading"} onClick={review}>
      {status === "loading" ? "Checking source…" : "Review GenUI install"}
    </button>
    {status === "unavailable" && <p role="alert">Couldn’t verify a compatible ComicBit release. Check BB Community in Plugins.</p>}
  </>;
  return <div className="sp-genui-review">
    <h4 tabIndex={-1} ref={heading}>Install Generative UI {plan.tag}?</h4>
    <p>ComicBit · BB Community. This community plugin runs with full access to your BB server. BB hasn’t reviewed its code.</p>
    <a href={genUiRepo + "/tree/" + plan.commit} target="_blank" rel="noopener noreferrer">
      ComicBit/bb-plugin-genui <code>{plan.commit}</code>
    </a>
    <div className="sp-setup-actions">
      <button type="button" onClick={install} disabled={status === "installing"}>
        {status === "installing" ? "Installing…" : "Install Generative UI"}
      </button>
      <button type="button" disabled={status === "installing"}
        onClick={() => { restore.current = true; show(null); }}>Cancel</button>
    </div>
  </div>;
}

// The bot editor only reports status. Never install or navigate from a chat.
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
        for (const id of inline ? ["genui"] : ["genui", "cli-manager", ...optional.map(p => p.id)]) {
          const match = plugins.find(p => p.id === id);
          if (match) known.set(id, match.status === "missing" ? "stopped" :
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
  const guide = state === "missing" ? (inline ? "Review the install in Superpowers → Sidebar setup." : "Optional plugin by ComicBit.")
    : state === "running" ? "Use + → Inline brief in a new session."
    : state === "checking" ? "" : "Check Settings → Plugins. Plain text still works.";
  if (inline) return <small role="status" className="sp-companion-note">{lines[state]} {guide}</small>;
  return <section aria-label="Optional companion" className="sp-companion">
    <strong role="status">{lines[state]}</strong>
    <p>Compare options, check progress and review images directly in chat. {guide}</p>
    <div className="sp-setup-actions">
      {state === "missing" && <GenUiInstall key={generation} refresh={() => refresh(n => n + 1)} />}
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
    <CliManagerCompanion state={statusOf("cli-manager")} refresh={() => refresh(n => n + 1)} />
  </section>;
}
