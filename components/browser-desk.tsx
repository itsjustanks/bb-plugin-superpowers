import { type Ref, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useBbNavigate, useComposer } from "@get-bb/plugin-sdk/app";
import { BROWSER_PATH, browserBrief, routeKey, type BrowserFrame, type BrowserHealth,
  type BrowserRoute, type BrowserRequest, type BrowserSession, type SessionTarget } from "@/lib/browser-routes";
import { ownsDraft, type DraftOwner } from "@/lib/composer-action";
import { Icon } from "./ui/icon";

function target({ threadId,projectId,environmentId }:DraftOwner) {
  return {threadId,projectId,environmentId};
}

async function request<T extends BrowserRequest>(input:T, signal:AbortSignal):
  Promise<T["action"] extends "health" ? BrowserHealth : BrowserFrame> {
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  const timer = setTimeout(cancel, 13_000);
  signal.addEventListener("abort",cancel);
  try {
    if (signal.aborted) throw Error();
    const response = await fetch("/api/v1/plugins/superpowers/http" + BROWSER_PATH, {
      method:"POST", body:JSON.stringify(input), signal:ctrl.signal,
      headers:{"Content-Type":"application/json","X-Superpowers":"browser"},
      credentials:"same-origin",redirect:"error",cache:"no-store",keepalive:input.action === "stop",
    });
    if (!response.ok) throw Error();
    const result = await response.json();
    if (ctrl.signal.aborted) throw Error();
    return result;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort",cancel);
  }
}

const notes:Record<BrowserRoute["kind"],string> = {
  local:"Fresh session on this chat’s machine. Use trusted test pages only. BB runs headless Chrome without its sandbox.",
  bridge:"Browser Bridge uses this signed-in profile. Pause access in the extension. BB’s approval settings still apply.",
  desktop:"Opens a new tab in BB Desktop’s profile. Use Take over in the tab to regain control.",
  ego:"A skill is installed. The agent will check whether Ego is reachable before opening a task space.",
};

const kinds = {local:"Headless", desktop:"BB Desktop", bridge:"Browser Bridge", ego:"Check first"};
const icons = {local:"Globe", desktop:"Laptop", bridge:"Link", ego:"Browser"};

export function BrowserDesk({owner,add,leave,watch}:{
  owner:DraftOwner; add:(text:string)=>void; leave:()=>void; watch:(session:BrowserSession)=>void;
}) {
  const navigate = useBbNavigate();
  const composer = useComposer();
  const job = useRef<AbortController | null>(null);
  const [data, setData] = useState<BrowserHealth>();
  const [busy, setBusy] = useState(true);
  const [selected, select] = useState("");
  const [error, setError] = useState("");
  const picked = data?.choices.find(c => routeKey(c.route) === selected);

  async function load(adding = false) {
    if (job.current || !ownsDraft(composer,owner)) return;
    const ctrl = new AbortController();
    job.current = ctrl;
    const before = composer.text;
    setBusy(true);
    setError("");
    try {
      const next = await request({action:"health",...target(owner)},ctrl.signal);
      if (ctrl.signal.aborted || !ownsDraft(composer,owner)) return;
      setData(next);
      const current = next.choices.find(c => routeKey(c.route) === selected);
      if (!current || current.machine !== picked?.machine || current.label !== picked.label) {
        select("");
        if (selected) setError("This browser changed. Choose a connected browser again.");
      } else if (adding && picked) {
        if (before !== composer.text || composer.isSubmitting) setError("Draft changed. Check it before adding.");
        else add(browserBrief(current.route));
      }
    } catch {
      if (!ctrl.signal.aborted) {
        setData(undefined);
        select("");
        setError("Couldn’t check this chat’s browsers. Try again.");
      }
    } finally {
      if (job.current === ctrl) { job.current = null; setBusy(false); }
    }
  }
  useLayoutEffect(() => {
    void load();
    return () => { job.current?.abort(); job.current = null; };
  },[owner.threadId,owner.key,owner.environmentId,owner.projectId]);

  return <div className="sp-browser-desk" aria-busy={busy}>
    <div className="sp-web-line">
      <strong>{picked ? "Selected browser" : "Available browsers"}</strong>
      <button type="button" disabled={busy} onClick={() => void load()}>Refresh</button>
    </div>
    {busy && <p role="status">{data ? "Checking again…" : "Checking connections…"}</p>}
    {error && <p role="alert">{error}</p>}
    {data && <>
      {!picked && !!data.sessions.length && <section aria-label="Browser sessions" className="sp-web-sessions">
        {data.sessions.map(s => <button type="button" key={s.id} disabled={busy} onClick={() => watch(s)}>
          <span className="sp-web-dot" aria-hidden="true" />
          <span>{kinds[s.backend]} · {new Date(s.createdAt).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"})}
            <small>{data.choices.find(c => c.route.kind !== "ego" && c.route.hostId === s.hostId)?.machine || s.hostId} · {s.id.slice(0,8)}</small>
          </span>
          <strong>{s.backend === "desktop" ? "Status" : "Watch"}</strong>
        </button>)}
      </section>}
      <p>Your chat stays{data.chatMachine ? " on " + data.chatMachine : " here"}.</p>
      <div className="sp-web-list" role="group" aria-label="Browser targets">
        {(picked ? [picked] : data.choices).map(({route,label,machine}) => {
          const key = routeKey(route);
          const duplicate = data.choices.some(c => c.label === label && c.machine === machine && routeKey(c.route) !== key);
          return <button key={key} type="button" disabled={busy} aria-pressed={selected === key}
            onClick={() => {select(picked ? "" : key);setError("");}}>
            <Icon name={icons[route.kind]} className="size-4" />
            <span>{label}<small>{machine}{duplicate && route.kind !== "ego" &&
              " · " + route.hostId + (route.kind === "desktop" ? " / " + route.instanceId.slice(0,8) : "")}</small></span>
            <small>{picked ? "Change" : route.kind === "local" ? "Fresh session" : kinds[route.kind]}</small>
          </button>;
        })}
      </div>
      {picked && <section className="sp-web-detail">
        <p>{notes[picked.route.kind]}</p>
        <button type="button" className="sp-action-primary" disabled={busy} onClick={() => void load(true)}>Add to draft</button>
        <details><summary>Review instructions</summary><p>{browserBrief(picked.route)}</p></details>
      </section>}
      {!data.choices.length && <p>No routes found. Connect a browser or check your chat’s machine.</p>}
      <p>Nothing runs until you submit the draft.</p>
      {!picked && !data.automation && <div className="sp-web-line">
        <p>BB Browser Automation unavailable.</p>
        <button type="button" onClick={() => {leave();navigate.experimental_toSettings({section:"plugins"});}}>Plugin settings</button>
      </div>}
      {!picked && data.bridge !== "connected" && <div className="sp-web-line">
        <p>{data.bridge === "disabled" ? "Bridge is off." : data.bridge === "offline" ?
          "No connected browser profile." : "Browser Bridge unavailable."}</p>
        <button type="button" onClick={() => {
          leave();
          if (data.bridge === "unknown" || !navigate.experimental_toPluginManagement)
            navigate.experimental_toSettings({section:"plugins"});
          else navigate.experimental_toPluginManagement("desktop-browser-agent");
        }}>Bridge settings</button>
      </div>}
    </>}
  </div>;
}

// Owned by one thread composer. Unmounting or hiding never stops the session,
// and no frames are stored. Polling begins only after opening the monitor.
export function BrowserWatch({target: scope, close, closeRef}:{
  target:SessionTarget;close:()=>void;closeRef?:Ref<HTMLButtonElement>;
}) {
  const [status,show] = useState<"loading"|"ready"|"ended"|"error"|"stopping"|"uncertain">("loading");
  const [paused,pause] = useState(false);
  const [confirm,ask] = useState(false);
  const [hidden,hide] = useState(document.hidden);
  const [image,frame] = useState("");
  const stopJob = useRef<AbortController | null>(null);
  const [attempt,refresh] = useState(0);
  const {session} = scope;
  const desktop = session.backend === "desktop";
  const warning = useId();
  const monitor = useRef<HTMLElement>(null);
  const safeAction = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const finished = status === "ended" || status === "uncertain" || status === "stopping";
  function toggleConfirmation(open:boolean) {
    moveFocus.current = true;
    ask(open);
  }
  // The confirmation buttons disappear during Stop. Keep Escape in reach
  // without pulling focus back from a draft when the response arrives.
  useLayoutEffect(() => {
    if (moveFocus.current && !document.hidden) (safeAction.current ?? monitor.current)?.focus();
    moveFocus.current = false;
  },[confirm]);
  useLayoutEffect(() => {
    const visibility = () => { hide(document.hidden); ask(false); if (document.hidden) frame(""); };
    document.addEventListener("visibilitychange",visibility);
    // A confirmed stop belongs to the selected session even when the pane
    // closes. Only the subscription to preview frames follows the component.
    return () => document.removeEventListener("visibilitychange",visibility);
  },[]);
  useEffect(() => {
    if (paused || hidden || finished) return;
    const ctrl = new AbortController();
    let timer:ReturnType<typeof setTimeout> | undefined;
    let after = 0;
    async function update() {
      try {
        const next = await request({...scope,action:"watch",after},ctrl.signal);
        if (ctrl.signal.aborted || stopJob.current) return;
        show(next.state);
        if (next.state === "ended") { frame(""); ask(false); return; }
        if (next.frame) {
          after = next.frame.sequence;
          frame("data:image/jpeg;base64," + next.frame.data);
        }
        timer = setTimeout(update, session.backend === "local" ? 2000 : 8000);
      } catch {
        if (!ctrl.signal.aborted && !stopJob.current) {show("error"); frame(""); ask(false);}
      }
    }
    void update();
    return () => { ctrl.abort(); clearTimeout(timer); };
  },[scope,session.backend,paused,hidden,finished,attempt]);

  async function stop() {
    if (!confirm || hidden || finished || stopJob.current) return;
    const ctrl = new AbortController();
    stopJob.current = ctrl;
    frame(""); toggleConfirmation(false); show("stopping");
    try {
      const result = await request({...scope,action:"stop"},ctrl.signal);
      if (!ctrl.signal.aborted) show(result.state === "ended" ? "ended" : "uncertain");
    } catch { if (!ctrl.signal.aborted) show("uncertain"); }
  }

  return <aside ref={monitor} className="sp-browser-watch" tabIndex={-1} aria-label="Browser activity"
    aria-describedby={warning} onKeyDown={event => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || status === "stopping") return;
    if (confirm) toggleConfirmation(false);
    else close();
  }}>
    <div className="sp-web-line">
      <strong>{kinds[session.backend]} · {session.id.slice(0,8)}</strong>
      <button ref={closeRef} type="button" disabled={status==="stopping"} aria-label="Close monitor" onClick={close}><Icon name="X" className="size-4" /></button>
    </div>
    <small>{session.hostId}</small>
    {image && !desktop && !confirm && !paused && !hidden && <img src={image} alt="Current browser thumbnail" />}
    <p role="status" id={warning}>{confirm ? "Stop this session and cancel its browser work? It can’t resume." :
      status === "uncertain" ? "Stop unconfirmed. Check BB before trying again." :
      status === "ended" ? "Session ended." : status === "stopping" ? "Stopping session…" :
      status === "error" ? "Monitor unavailable." : paused ? "Updates paused. Work continues." :
      status === "loading" ? "Checking session…" : desktop ?
      "Active. Choose Take over in the BB Desktop tab." : image ? "Live preview" : "Waiting for a frame…"}</p>
    {!finished && (confirm ?
      <div className="sp-web-line">
        <button ref={safeAction} type="button" aria-describedby={warning} onClick={()=>toggleConfirmation(false)}>Cancel</button>
        <button type="button" aria-describedby={warning} onClick={() => void stop()}>Stop session</button>
      </div>
    : <div className="sp-web-line">
      {status === "error" ? <button type="button" onClick={()=>{show("loading");refresh(n=>n+1);}}>Retry monitor</button> :
        <button type="button" onClick={()=>{frame(""); pause(!paused);}}>
          {desktop ? (paused ? "Resume updates" : "Pause updates") : (paused ? "Resume view" : "Pause view")}
        </button>}
      <button ref={safeAction} type="button" onClick={()=>toggleConfirmation(true)}>Stop…</button>
    </div>)}
  </aside>;
}
