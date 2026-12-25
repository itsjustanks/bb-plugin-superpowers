import { useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";

const id = "cli-manager";
export const cliManagerRepo = "https://github.com/itsjustanks/bb-plugin-cli-manager";
export const cliManagerSource = "git:" + cliManagerRepo + ".git@>=0.1.0 <1.0.0";

type State = "checking" | "running" | "disabled" | "stopped" | "missing" | "unknown";
type Step = "idle" | "review" | "installing" | "uncertain";
const lines: Record<State, string> = {
  checking: "Checking CLI Manager…",
  missing: "Optional companion · CLI Manager",
  running: "CLI Manager is running.",
  disabled: "CLI Manager is installed but disabled.",
  stopped: "CLI Manager needs attention in Plugins.",
  unknown: "Couldn’t check CLI Manager.",
};

/** Offers CLI Manager. Only a click here installs it, and always from the fixed source above. */
export function CliManagerCompanion({ state, refresh: checkAgain }: { state: State; refresh: () => void }) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [step, setStep] = useState<Step>("idle");
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const cancelled = useRef(false);

  // The button that was pressed is gone in each case, so keep the keyboard in place.
  useLayoutEffect(() => {
    if (step === "review") heading.current?.focus();
    if (step === "idle" && cancelled.current) trigger.current?.focus();
    cancelled.current = false;
  }, [step]);
  function cancel() {
    cancelled.current = true;
    setStep("idle");
  }

  function refresh() {
    setStep("idle");
    checkAgain();
  }
  async function install() {
    setStep("installing");
    try {
      // Another tab may have installed it since this one looked.
      const { plugins: all } = await sdk.plugins.list();
      if (!all.some(plugin => plugin.id === id)) await sdk.plugins.install({ source: cliManagerSource });
      refresh();
    } catch {
      // BB may have accepted the install before the reply was lost, so don't offer it again yet.
      setStep("uncertain");
    }
  }

  const isPresent = state === "running" || state === "disabled" || state === "stopped";
  const isReviewing = state === "missing" && (step === "review" || step === "installing");
  return <section aria-label="CLI Manager companion" className="sp-companion">
    <strong role="status">{lines[state]}</strong>
    <p>Turn an app’s MCP server into one command. Tool lists stay out of your chats, and you approve anything that may cost money, contact people or change something.</p>
    <div className="sp-setup-actions">
      {state === "missing" && step === "idle" &&
        <button type="button" ref={trigger} onClick={() => setStep("review")}>Review CLI Manager install</button>}
      {step === "uncertain" && <p role="alert">Couldn’t confirm installation. Refresh the status or check Plugins before trying again.</p>}
      {isReviewing && <div className="sp-genui-review">
        <h4 tabIndex={-1} ref={heading}>Install CLI Manager?</h4>
        <p>By the author of Superpowers. It runs with full access to your BB server. BB hasn’t reviewed its code. The latest release comes from this repository.</p>
        <a href={cliManagerRepo} target="_blank" rel="noopener noreferrer">itsjustanks/bb-plugin-cli-manager</a>
        <div className="sp-setup-actions">
          <button type="button" onClick={install} disabled={step === "installing"}>
            {step === "installing" ? "Installing…" : "Install CLI Manager"}
          </button>
          <button type="button" onClick={cancel} disabled={step === "installing"}>Cancel</button>
        </div>
      </div>}
      {isPresent && <button type="button" onClick={() => navigate.experimental_toPluginManagement
        ? navigate.experimental_toPluginManagement(id) : navigate.experimental_toSettings({ section: "plugins" })}>Manage CLI Manager</button>}
      <button type="button" aria-label="Check CLI Manager again" aria-disabled={state === "checking" || step === "installing"}
        onClick={() => { if (state !== "checking" && step !== "installing") refresh(); }}>Refresh</button>
    </div>
  </section>;
}
