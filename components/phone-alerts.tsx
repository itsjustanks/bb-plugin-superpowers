import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { callbackRequest } from "@/hooks/use-bot-callbacks";
import type { PhoneStatus, TestAlert } from "@/lib/callback-contract";

function title(phone?: PhoneStatus) {
  if (!phone) return "Checking registration…";
  if (phone.state === "off") return "Mobile notifications off";
  if (phone.state !== "enabled") return "Can’t check registration";
  if (!phone.ios && !phone.android) return "No device registered";
  return [phone.ios && phone.ios + " iOS", phone.android && phone.android + " Android"]
    .filter(Boolean).join(" · ") + " registered";
}

// Watch only while the user is setting up a phone. A native permission
// prompt can background BB. Recheck on return without touching settings.
function usePhoneStatus(watching: boolean) {
  const [phone, setPhone] = useState<PhoneStatus>();
  const [checking, setChecking] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let remaining = 12;
    function cancel() {
      clearTimeout(timer);
      current?.abort();
    }
    async function check() {
      cancel();
      if (document.hidden) return;
      const job = current = new AbortController();
      setChecking(true);
      const result = await callbackRequest({action:"phone-status"}, job.signal)
        .catch(() => ({state:"unavailable"} as const));
      if (job.signal.aborted) return;
      setPhone(result);
      setChecking(false);
      if (watching && result.state === "enabled" && !result.ios && !result.android && remaining-- > 0)
        timer = setTimeout(check, 8_000);
    }
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    void check();
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [watching, revision]);
  return {phone, checking, refresh: () => setRevision(n => n + 1)};
}

const outcomes: Record<TestAlert["state"],string> = {
  accepted: "BB’s push service accepted the test. Check your phone’s Lock Screen.",
  unavailable: "No available mobile registration. Check setup and try again.",
  unconfirmed: "Mobile delivery couldn’t be confirmed. Check notification permissions on the phone.",
  cooldown: "Wait 30 seconds between tests.",
};

function TestButton() {
  const hint = useId();
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<string>();
  const job = useRef<AbortController | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => job.current?.abort(), []);
  async function send() {
    if (!confirm || job.current) return;
    const controller = job.current = new AbortController();
    setBusy(true);
    const response = await callbackRequest({ action:"test-alert", confirm:"all-enabled-devices" }, controller.signal)
      .catch(() => ({state:"unconfirmed"} as const));
    if (controller.signal.aborted) return;
    job.current = null;
    setBusy(false);
    setConfirm(false);
    setResult(outcomes[response.state] || outcomes.unconfirmed);
    if (document.activeElement === sendButton.current) button.current?.focus({preventScroll:true});
  }
  return <>
    {confirm && <p id={hint}>This sends one generic test to all enabled BB devices. No chat details are included.</p>}
    <div className="sp-phone-buttons">
      <button type="button" ref={button} disabled={busy} aria-expanded={confirm} onClick={() => {
        setConfirm(!confirm); setResult(undefined);
        button.current?.focus({preventScroll:true});
      }}>{confirm ? "Cancel" : "Test alert"}</button>
      {confirm && <button type="button" ref={sendButton} aria-disabled={busy} aria-describedby={hint}
        onClick={send}>{busy ? "Sending…" : "Send to all devices"}</button>}
    </div>
    {result && <p role="status">{result}</p>}
  </>;
}

export function PhoneAlerts({ settings = false, openSettings, openPush }: {
  settings?: boolean; openSettings?: () => void; openPush?: () => void;
}) {
  const [expanded, setExpanded] = useState(settings);
  const {phone, checking, refresh} = usePhoneStatus(expanded);
  const region = useId();
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (expanded && !settings) container.current?.scrollIntoView?.({block:"nearest",inline:"nearest"});
  }, [expanded, settings]);
  const registered = phone?.state === "enabled" && (phone.ios > 0 || phone.android > 0);
  const native = phone?.state === "enabled";
  return <div ref={container} className="sp-phone-alerts" data-settings={settings || undefined}>
    {settings ? <strong role="status">{title(phone)}</strong> :
      <button className="sp-phone-summary" type="button" aria-expanded={expanded} aria-controls={region}
        onClick={() => setExpanded(old => !old)}>
        <span>Phone alerts</span><small>{title(phone)}</small>
        <svg aria-hidden viewBox="0 0 16 16" width="15" height="15" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5"/></svg>
      </button>}
    <section id={region} hidden={!expanded} aria-label="Phone alert setup">
      {expanded && <>
        {native && (registered ? <>
          <p>Lock your phone and send a test from another device to check delivery.</p>
          <TestButton key={title(phone)} />
          <details><summary>Set up another phone or troubleshoot</summary><Instructions /></details>
        </> : <>
          <p>For Lock Screen alerts, register the BB mobile app with this server. Browser notifications are separate.</p>
          <Instructions />
        </>)}
        {phone?.state === "off" && <p>In BB Settings → Push notifications, turn on <b>Mobile notifications</b> for this server.</p>}
        {phone?.state === "unavailable" && <p>Check that BB’s <b>Push notifications</b> plugin is enabled and connected. In-app callbacks still work.</p>}
        <div className="sp-phone-buttons">
          {native && openSettings && <button type="button" onClick={openSettings}>Mobile settings</button>}
          {phone && !native && openPush && <button type="button" onClick={openPush}>Push settings</button>}
          <button type="button" aria-disabled={checking} onClick={() => { if (!checking) refresh(); }}>
            {checking ? "Checking…" : "Check registration"}
          </button>
        </div>
        {registered && <p>Choose <b>Also notify my devices</b> when requesting a callback. The alert opens the chat.</p>}
      </>}
    </section>
  </div>;
}

function Instructions() {
  return <ol>
    <li>Need to pair first? Open <b>Settings → Mobile</b> on a computer and scan the code in the BB app.</li>
    <li>In the app, open <b>Settings → This device → Notifications</b>. Turn on <b>Push notifications</b> for this server and allow notifications.</li>
    <li>On iPhone, open <b>Settings → Notifications → BB</b> and enable <b>Lock Screen</b>. Check Focus if alerts arrive late.</li>
  </ol>;
}

export function CallPhoneAlerts({ close, inCall }: {close?: () => void; inCall?: boolean}) {
  const navigate = useBbNavigate();
  return <PhoneAlerts settings={!close}
    openSettings={inCall || !navigate.experimental_toSettings ? undefined : () => {
      close?.();
      navigate.experimental_toSettings({section:"mobile"});
    }}
    openPush={inCall || !navigate.experimental_toPluginManagement ? undefined : () => {
      close?.();
      navigate.experimental_toPluginManagement("push-notifications");
    }} />;
}

export function MobileCallbacks() {
  return <CallPhoneAlerts />;
}
