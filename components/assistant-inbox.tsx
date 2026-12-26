import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRealtimeConnectionState, useRpc } from "@get-bb/plugin-sdk/app";
import {
  CONTROL_PATH, INBOX_CHANNEL, INBOX_PATH, MAX_EVENTS, type InboxAction, type InboxView,
} from "@/lib/assistant-events";
import { BotMail } from "./bot-mail";
import type { rpcContract } from "@/lib/rpc";

const base = "/api/v1/plugins/superpowers/http";
function ownerRequest(input: unknown, signal: AbortSignal) {
  return fetch(base + CONTROL_PATH, {
    method: "POST", headers: { "Content-Type": "application/json" },
    cache: "no-store", credentials: "same-origin", redirect: "error", body: JSON.stringify(input), signal,
  });
}
const actions = {
  rotate: ["Rotate key", "Replace the URL and key? Pending references stay here. Update your sender before it posts again."],
  revoke: ["Disconnect", "Delete this URL, its signing key and every pending reference?"],
  clear: ["Clear inbox", "Dismiss all pending references? This leaves the original records alone."],
} as const;

export function useInboxCounts(saved: string[]) {
  const api = useRpc<typeof rpcContract>();
  const rpc = useRef(api);
  rpc.current = api;
  const [counts, set] = useState(new Map<string, number>());
  const [refresh, bump] = useState(0);
  const connection = useRealtimeConnectionState();
  useRealtime(INBOX_CHANNEL, useCallback((event: unknown) => {
    if (saved.includes((event as { threadId?: string })?.threadId ?? "")) bump(n => n + 1);
  }, [saved]));
  useEffect(() => {
    if (!saved.length) return;
    let alive = true;
    async function read() {
      try {
        const rows = await rpc.current.call("assistant_inboxes", null);
        if (alive && Array.isArray(rows)) set(new Map(rows.filter(r => saved.includes(r.threadId)).map(r => [r.threadId, r.count])));
      } catch { if (alive) set(new Map()); }
    }
    void read();
    return () => { alive = false; };
  }, [saved, connection, refresh]);
  return counts;
}

const webOrigin = () => {
  const { origin, hostname, protocol } = window.location;
  return protocol === "https:" || (protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname))
    ? origin : null;
};

type Confirm = { action: keyof typeof actions; revision: number; endpoint: string };
type Copy = { endpoint: string; value: string };

export function AssistantInbox({ threadId, dirty, enabled, goToRules }: {
  threadId: string; dirty: boolean; enabled: boolean; goToRules: () => void;
}) {
  const connection = useRealtimeConnectionState();
  const [refresh, bump] = useState(0);
  const reload = useCallback(() => bump(n => n + 1), []);
  const [data, show] = useState<InboxView | null>(null);
  const [error, fail] = useState("");
  const [notice, announce] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const signingKey = useRef<Copy | null>(null);
  const request = useRef<AbortController | null>(null);
  const origin = webOrigin();
  useRealtime(INBOX_CHANNEL, useCallback((event: unknown) => {
    if ((event as { threadId?: string })?.threadId === threadId) reload();
  }, [threadId, reload]));
  useEffect(() => {
    if (!origin || !enabled || dirty || busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await ownerRequest({action:"view",threadId}, signal);
        if (!response.ok) throw Error();
        const result = await response.json() as InboxView;
        if (signal.aborted) return;
        if (result?.threadId !== threadId || !Array.isArray(result.events)) throw Error();
        if (result.endpoint !== signingKey.current?.endpoint) signingKey.current = null;
        show(result);
      } catch {
        if (signal.aborted) return;
        show(null);
        fail("Couldn’t read this inbox. Check that you’re signed in as the BB owner.");
      }
    }
    void load();
    return () => controller.abort();
  }, [threadId, refresh, connection, enabled, dirty, busy, origin]);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
    signingKey.current = null;
  }, [threadId]);
  const inbox = data?.threadId === threadId ? data : null;
  const pending = confirm && inbox && confirm.revision === inbox.revision && confirm.endpoint === inbox.endpoint
    ? confirm.action : null;
  useEffect(() => {
    if (confirm && !pending) {
      setConfirm(null);
      announce("Inbox changed. Check the latest events before continuing.");
    }
  }, [confirm, pending]);
  const locked = dirty || !origin || !inbox?.enabled || !enabled;
  async function run(action: InboxAction) {
    if (!inbox || locked || request.current || (action !== "create" && pending !== action)) return;
    const controller = new AbortController();
    request.current = controller;
    const { endpoint, revision } = inbox;
    setBusy(true);
    setConfirm(null);
    fail("");
    announce("");
    try {
      const res = await ownerRequest({threadId, action, revision, endpoint}, controller.signal);
      if (!res.ok) {
        if (!controller.signal.aborted) fail(res.status === 409 ? "Inbox changed. Review it and try again." :
          res.status === 403 ? "Only the BB owner can change a connected bot." : "Couldn’t update the webhook.");
        return;
      }
      const result = await res.json();
      if (controller.signal.aborted) return;
      if (!result?.ok) throw Error();
      if (action === "create" || action === "rotate") {
        if (!/^[a-f0-9]{40}$/.test(result.endpoint) || !/^whsec_[\w+/]{43}=$/.test(result.signingKey)) throw Error();
        signingKey.current = { endpoint: result.endpoint, value: result.signingKey };
        announce("Webhook ready. Copy the signing key before leaving this tab.");
      } else if (action === "revoke") {
        signingKey.current = null;
        announce("Webhook disconnected.");
      } else announce("Inbox cleared.");
    } catch {
      if (!controller.signal.aborted) fail("Couldn’t confirm the change. Refresh the inbox before retrying.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
        reload();
      }
    }
  }
  async function copy(key: boolean) {
    if (!origin || !inbox?.endpoint || locked) return;
    const secret = signingKey.current;
    if (key && secret?.endpoint !== inbox.endpoint) return;
    try {
      await navigator.clipboard.writeText(key ? secret!.value : origin + base + INBOX_PATH + "?inbox=" + inbox.endpoint);
      announce(key ? "Signing key copied. Store it privately." : "Webhook URL copied.");
    } catch { fail("Clipboard unavailable. Allow clipboard access and try again."); }
  }
  return <section className="sp-inbox" aria-label="Bot inbox" aria-busy={busy}>
    {origin && enabled && !dirty && <BotMail key={threadId} threadId={threadId} />}
    <div>
      <h3>Webhook inbox</h3>
      <p>Receive signed references for this bot. Ask it to check the inbox when you’re ready. Incoming events never start a turn.</p>
    </div>
    {error && <div role="alert">{error} <button type="button" onClick={() => { fail(""); reload(); }}>Refresh</button></div>}
    {notice && <div role="status">{notice}</div>}
    {!enabled ? <div>Turn on bot rules and save to connect an inbox.
      <button type="button" onClick={goToRules}>Open rules</button></div>
    : dirty ? <p>Save your bot changes before managing this inbox.</p>
    : !origin ? <p>Open BB over HTTPS or localhost to manage email and webhooks.</p>
    : !inbox ? !error && <p role="status">Loading inbox…</p>
    : !inbox.enabled ? <p>This chat needs a pinned bot shortcut and a host with webhook support.</p>
    : <>
      <fieldset disabled={busy}>
        {pending ? <div className="sp-inbox-confirm">
          <p>{actions[pending][1]}</p>
          <button type="button" onClick={() => setConfirm(null)}>Go back</button>
          <button type="button" onClick={() => void run(pending)}>{actions[pending][0]}</button>
        </div> : !inbox.endpoint ? <button type="button" onClick={() => void run("create")}>Create webhook</button> :
          <div className="sp-inbox-controls">
            <button type="button" onClick={() => void copy(false)}>Copy webhook URL</button>
            {signingKey.current?.endpoint === inbox.endpoint && <button type="button" onClick={() => void copy(true)}>Copy signing key</button>}
            {(["rotate","revoke"] as const).map(action => <button type="button" key={action}
              onClick={() => setConfirm({action, revision: inbox.revision, endpoint: inbox.endpoint!})}>{actions[action][0]}</button>)}
          </div>}
      </fieldset>
      <details>
        <summary>Sender requirements</summary>
        <p>Send a signed JSON POST using Standard Webhooks v1. Use an event type and a short record ID only.</p>
        <code>{'{"type":"ticket.opened","reference":"1234"}'}</code>
        <p>The sender needs access to this BB address. Use HTTPS for external senders. Keep the key private. Removing the shortcut or disabling rules disconnects the inbox and clears its references.</p>
      </details>
      {!!inbox.endpoint && <div>
        <h3>{inbox.events.length} of {MAX_EVENTS} pending</h3>
        {inbox.events.length === MAX_EVENTS && <p role="alert">Inbox full. Clear reviewed references to receive more.</p>}
        {!inbox.events.length ? <p>New references will appear here.</p> : <>
          <ol>{inbox.events.map((event, i) => <li key={event.receivedAt + "-" + i}>
            <span>{event.type} · {event.reference}</span>
            <small>{new Date(event.receivedAt).toLocaleString()}</small>
          </li>)}</ol>
          {!pending && <button type="button" disabled={busy}
            onClick={() => setConfirm({action:"clear", revision: inbox.revision, endpoint: inbox.endpoint!})}>Clear inbox</button>}
        </>}
      </div>}
      <small>Webhook changes take effect immediately. BB adds inbox access when it next starts the bot’s provider session.</small>
    </>}
  </section>;
}
