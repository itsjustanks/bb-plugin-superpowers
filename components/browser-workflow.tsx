import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ExperimentalPluginBrowserToolbarActionProps } from "@get-bb/plugin-sdk/app";
import { guideScript, maxGuides, maxSteps, parseStep, readGuides, type Guide, type GuideStep } from "@/lib/browser-workflow";
import { readableLabel } from "@/lib/browser-review";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { Icon } from "./ui/icon";

type Page = NonNullable<ExperimentalPluginBrowserToolbarActionProps["experimental_page"]>;
type Phase = "library"|"learning"|"edit"|"ready"|"preview"|"busy"|"done"|"uncertain";
type Token = { id: string; dispose:()=>void };

function nonce() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),v => v.toString(16).padStart(2,"0")).join("");
}

export function BrowserWorkflow({page,origin,storageKey,active}:{
  page:Page; origin:string; storageKey:string; active:()=>boolean;
}) {
  const portal = usePortalScopeProps();
  const [open,toggle] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [phase,stage] = useState<Phase>("library");
  const [library,list] = useState<Guide[]>([]);
  const [steps,setSteps] = useState<GuideStep[]>([]);
  const [name,rename] = useState("");
  const [index,move] = useState(0);
  const [note,say] = useState("");
  const [remove,confirmRemove] = useState("");
  const binding = useRef<Token | null>(null);
  const context = useRef({active,page});
  context.current = {active,page};
  const step = steps[index];
  const replay = phase === "ready" || phase === "preview";
  const recording = phase === "learning";
  // BB Desktop positions a native web view in the remaining flex space.
  // A fixed HTML popover can end up behind it. Use this tab's own column,
  // keeping its height stable while previewing and confirming a click.
  const dock = open && button.current?.closest<HTMLElement>("[data-app-browser]");

  function release() {
    const prior = binding.current;
    binding.current = null;
    prior?.dispose();
  }

  function reset() {
    release();
    move(0); stage("library"); say(""); rename(""); setSteps([]); confirmRemove("");
  }

  function close() {
    if (binding.current?.id === "") {
      release();
      stage("uncertain");
      say("Click already requested. Its outcome is unknown. Check the page before continuing.");
      return;
    }
    reset(); toggle(false);
    button.current?.focus({preventScroll:true});
  }

  useLayoutEffect(() => () => release(),[]);
  useLayoutEffect(() => {
    if (sheet.current) sheet.current.scrollTop = 0;
  },[phase]);
  useLayoutEffect(() => {
    if (!open) return;
    const escape = (e:KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault(); e.stopPropagation(); close();
    };
    const hide = () => {
      if (!document.hidden || !binding.current) return;
      if (binding.current.id === "") { close(); return; }
      release();
      stage(p => p === "learning" || p === "busy" ? "edit" : "ready");
      say("Paused while hidden. Check the page before continuing.");
    };
    document.addEventListener("keydown",escape,true);
    document.addEventListener("visibilitychange",hide);
    sheet.current?.focus({preventScroll:true});
    return () => {
      document.removeEventListener("keydown",escape,true);
      document.removeEventListener("visibilitychange",hide);
    };
  },[open]);

  function load() {
    reset();
    try { list(readGuides(storageKey)); }
    catch { list([]); say("Can’t read saved workflows on this device. You can still learn a sequence."); }
  }

  function update(saved:Guide[], info:string) {
    try {
      if (JSON.stringify(readGuides(storageKey)) !== JSON.stringify(library)) {
        say("Saved workflows changed. Reopen the list before saving."); return;
      }
      if (saved.length) localStorage.setItem(storageKey,JSON.stringify(saved));
      else localStorage.removeItem(storageKey);
      reset(); list(saved); say(info);
    } catch { say("Storage unavailable. This list hasn’t been saved."); }
  }

  async function attach(action:"learn"|"preview") {
    if (binding.current || document.hidden || !context.current.active()) return;
    if (action === "preview" && !step) return;
    const id = nonce();
    const op = action === "learn" ? {op:action,until:Date.now()+120000} : {op:action,step:step!};
    const call = (operation:Parameters<typeof guideScript>[2]) =>
      page.evaluate(guideScript(origin,id,operation),{world:"isolated"});
    const valid = () => binding.current?.id === id;
    const finish = (why:string) => {
      if (!valid()) return;
      release(); stage(action === "learn" ? "edit" : "ready"); say(why);
    };
    let timer:number | undefined;
    let unsubscribe:(()=>void) | undefined;
    let count = 0;
    const token = {id,dispose() {
      window.clearTimeout(timer);
      unsubscribe?.();
      void call({op:"clear"}).catch(()=>{});
    }};
    binding.current = token;
    stage("busy"); say("");
    try {
      unsubscribe = page.onMessage(data => {
        if (!valid() || !data || typeof data !== "object" || Array.isArray(data) || data.id !== id) return;
        if (data.type === "ended") {
          finish(action === "learn" ? "Learning stopped. Review what was captured." : "Preview ended. Check the page again.");
        } else if (action === "learn" && data.type === "skipped") {
          say("Skipped a private, ambiguous or unsupported control.");
        } else if (action === "learn" && data.type === "step") {
          const added = parseStep(data.step);
          if (!added || count >= maxSteps) return;
          count++;
          setSteps(prior => [...prior,added]); say("");
          if (count === maxSteps) finish("Reached the step limit. Review before saving.");
        }
      });
      timer = window.setTimeout(()=>finish("Session timed out."),action === "learn" ? 121000 : 31000);
      const result = await call(op);
      if (!valid()) { void call({op:"clear"}).catch(()=>{}); return; }
      if (document.hidden || !context.current.active()) { finish("Tab changed. Check the page."); return; }
      if (result !== (action === "learn" ? "learning" : "preview")) {
        finish(result === "busy" ? "A workflow already owns this page." :
          action === "learn" ? "Learning isn’t available here." : "No unique visible match. Check the page or take over.");
        return;
      }
      stage(action === "learn" ? "learning" : "preview");
    } catch { finish("Can’t reach this tab. Nothing was clicked."); }
  }

  async function approve() {
    const token = binding.current;
    if (!token?.id || phase !== "preview" || !context.current.active() || document.hidden) return;
    // Consume the UI capability before dispatch. The page independently
    // consumes the one-use preview before it emits a click.
    stage("busy"); say("");
    const timeout = window.setTimeout(() => {
      if (binding.current === pending) close();
    }, 15000);
    const pending:Token = {id:"",dispose() {
      window.clearTimeout(timeout);
      token.dispose();
    }};
    binding.current = pending;
    try {
      const result = await context.current.page.evaluate(guideScript(origin,token.id,{op:"confirm"}),{world:"isolated"});
      if (binding.current !== pending) return;
      if (result === "blocked") { stage("ready"); say("The target changed. Nothing was clicked."); return; }
      if (result !== "clicked") { close(); return; }
      move(index+1); stage(index+1 < steps.length ? "ready" : "done");
      say("Click sent. Check what changed on the page.");
    } catch {
      if (binding.current === pending) {
        stage("uncertain"); say("Click outcome unknown. Check the page before continuing. No retry was sent.");
      }
    } finally { if (binding.current === pending) release(); }
  }

  return <>
    <button ref={button} type="button" title="Browser workflows" aria-label="Browser workflows"
      aria-expanded={open} onClick={()=>{ if(open) close(); else {load();toggle(true);} }}>
      <Icon name="ListTodo" className="size-4" />
    </button>
    {open && createPortal(<div {...portal} data-bb-portaled-overlay={dock ? undefined : ""}
      style={dock ? {display:"block",minHeight:0,flex:"0 0 clamp(10.5rem,22%,11.5rem)",maxHeight:"45%",order:1} : undefined}>
      <div ref={sheet} tabIndex={-1} role="region" aria-label="Browser workflows" className="sp-web-sheet"
        data-docked={dock ? "" : undefined}>
        <div className="sp-web-line">
          <strong>{recording ? "Learning" : phase === "done" ? "Steps complete" : phase === "edit" ? "Review steps" :
            replay ? "Step " + (index+1) + " of " + steps.length : "Browser workflows"}</strong>
          <small><bdi>{origin}</bdi></small>
          <button type="button" aria-label="Close workflows" onClick={close}><Icon name="X" className="size-4" /></button>
        </div>
        <div className="sp-web-steps" data-phase={phase}>
        {note && <p role="status">{note}</p>}
        {phase === "library" && <>
          <p>Learn clicks for two minutes. Typing and forms are skipped. Use public labels only.</p>
          <button className="sp-web-primary" type="button" onClick={()=>void attach("learn")}>Learn clicks</button>
          {!!library.length && <h4>Saved on this device</h4>}
          {library.map(item => <div className="sp-web-line" key={item.id}>
            {remove === item.id ? <>
              <button type="button" onClick={()=>confirmRemove("")}>Cancel</button>
              <button type="button" onClick={()=>update(library.filter(g=>g.id!==item.id),"Workflow deleted.")}>Delete workflow</button>
            </> : <>
              <button type="button" onClick={()=>{setSteps(item.steps);stage("ready");say("");confirmRemove("");}}>
                {item.title} · {item.steps.length}
              </button>
              <button type="button" aria-label={"Delete " + item.title} onClick={()=>confirmRemove(item.id)}>
                <Icon name="Trash2" className="size-4" />
              </button>
            </>}
          </div>)}
        </>}
        {recording && <>
          <p role="status">{steps.length ? steps.length + " · " + steps.at(-1)?.name : "Click a named button, tab or link."}</p>
          <button type="button" className="sp-web-primary" onClick={()=>{release();stage("edit");}}>Stop learning</button>
        </>}
        {phase === "edit" && <>
          {!steps.length ? <p>No supported clicks recorded.</p> : <>
            <ol>{steps.map((s,i)=><li key={i}>{s.name} <small>({s.kind})</small></li>)}</ol>
            <label>Workflow name<input value={name} maxLength={60} onChange={e=>rename(e.target.value)} /></label>
            <small>Stores this site, labels and step fingerprints in this browser for this chat.</small>
            {library.length >= maxGuides && <p>Remove a saved workflow to make space.</p>}
            <button type="button" disabled={library.length >= maxGuides || !readableLabel(name.trim(),60)}
              onClick={()=>update([...library,{id:nonce(),title:name.trim(),steps}],"Saved on this device.")}>Save on device</button>
            <button type="button" onClick={()=>{stage("ready");say("");}}>Review without saving</button>
          </>}
          <button type="button" onClick={reset}>Discard</button>
        </>}
        {phase === "busy" && <p role="status">Checking this tab…</p>}
        {replay && step && <>
          <p>Click {step.kind} <strong><bdi>{step.name}</bdi></strong></p>
          {phase === "preview" ? <>
            <small>Check the highlighted control. Clicking can change data.</small>
            <button className="sp-web-primary" type="button" onClick={()=>void approve()}>Click once</button>
            <button type="button" onClick={()=>{release();stage("ready");say("Paused. No click pending.");}}>Pause</button>
          </> : <button className="sp-web-primary" type="button" onClick={()=>void attach("preview")}>Show target</button>}
        </>}
        {(replay || recording || phase === "busy" || phase === "uncertain") &&
          <button type="button" onClick={close}>Take over</button>}
        {phase === "done" && <button type="button" onClick={reset}>Back to workflows</button>}
        </div>
      </div></div>,dock || document.body)}
  </>;
}
