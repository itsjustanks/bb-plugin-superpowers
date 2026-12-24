import { useEffect, useRef, useState } from "react";
import type { PluginPendingInteractionProps } from "@get-bb/plugin-sdk/app";
import { reviewPayload } from "@/lib/browser-review";
import { Icon } from "./ui/icon";

export function BrowserApproval(props:PluginPendingInteractionProps) {
  return <Proposal key={props.interaction.id} {...props} />;
}

function Proposal({interaction,submit,cancel}:PluginPendingInteractionProps) {
  const request = reviewPayload(interaction.payload);
  const sent = useRef(false);
  const [busy,setBusy] = useState(false);
  const [elapsed,expire] = useState(false);
  const step = request?.step;
  const expires = interaction.expiresAt;
  useEffect(() => {
    if (expires == null) return;
    const timer = setTimeout(()=>expire(true), Math.max(0,expires-Date.now()));
    return () => clearTimeout(timer);
  },[expires]);
  const expired = () => elapsed || (expires != null && Date.now() >= expires);
  async function decide(ok:boolean) {
    if (sent.current || (ok && (!request || expired()))) return;
    sent.current = true;
    setBusy(true);
    try {
      if (ok && request) await submit(request.id);
      else await cancel();
    } catch { sent.current = false; setBusy(false); } // BB displays the error.
  }

  return <section className="sp-browser-approval" aria-label="Browser action">
    {step && !expired() ? <>
      <strong><Icon name="Globe" className="size-4" /> <bdi>{step.site}</bdi></strong>
      <p>{step.kind === "click" ? "Click" : "Type in"} <bdi>{step.label}</bdi></p>
      {step.kind === "type" && <pre dir="auto">{step.text}</pre>}
      <small>The agent proposed this step. BB may still ask for permission.</small>
    </> : <p role="alert">This proposal can’t be verified. Dismiss it to stop.</p>}
    <div className="sp-web-line">
      <button type="button" disabled={busy} onClick={() => void decide(false)}>Decline</button>
      {step && !expired() && <button type="button" className="sp-web-primary" disabled={busy}
        onClick={() => void decide(true)}>Approve once</button>}
    </div>
  </section>;
}
