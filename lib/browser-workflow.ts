import { publicOrigin, readableLabel } from "./browser-review";

// The device copy never holds selectors, DOM text outside a short button name,
// destinations, field values, or an executable script.
export const maxSteps = 16;
export const maxGuides = 8;
export type GuideStep = { kind:"link"|"button"|"tab"; name:string; match:string };
export type Guide = { id:string; title:string; steps:GuideStep[] };

export function parseStep(value:unknown): GuideStep | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const {kind,name,match} = value as Record<string,unknown>;
  if (typeof kind !== "string" || !["link","button","tab"].includes(kind) ||
    !readableLabel(name,64) || typeof match !== "string" || !/^[a-f0-9]{64}$/.test(match)) return;
  return { kind:kind as GuideStep["kind"],name,match };
}

export function guideKey(owner:string, origin:string) {
  if (!/^thr_[\w-]{1,145}$/.test(owner) || publicOrigin(origin) !== origin) return;
  return "superpowers.workflow.1:" + owner + ":" + origin;
}

export function readGuides(key:string):Guide[] {
  const raw = localStorage.getItem(key);
  if (!raw) return [];
  if (raw.length > 64000) throw Error("Bad collection");
  const rows:unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length > maxGuides) throw Error("Bad collection");
  const seen = new Set<string>();
  return rows.map(row => {
    if (typeof row?.id !== "string" || !/^[a-f0-9]{32}$/.test(row.id) || seen.has(row.id) ||
        !readableLabel(row.title,60) || !Array.isArray(row.steps) || !row.steps.length || row.steps.length > maxSteps)
      throw Error("Bad guide");
    seen.add(row.id);
    return {id:row.id,title:row.title,steps:row.steps.map((v:unknown) => {
      const step = parseStep(v);
      if (!step) throw Error("Bad step");
      return step;
    })};
  });
}

type Operation =
  | {op:"learn";until:number}
  | {op:"preview";step:GuideStep}
  | {op:"clear"|"confirm"};

// Keep the installed program fixed. The only varying part is a JSON argument
// passed to this isolated world. No main-world global, keyboard, input value,
// iframe or persistent page storage is accessed.
export function guideScript(origin:string,nonce:string,operation:Operation) {
  if (publicOrigin(origin) !== origin || typeof nonce !== "string" || !/^[a-f0-9]{32}$/.test(nonce))
    throw Error("Bad context");
  const args = JSON.stringify({...operation,origin,nonce});
  return program + "(" + args + ")";
}

const program = String.raw`(async function(c) {
  "use strict";
  const key = "__bbSuperpowersStepV1";
  const previous = globalThis[key];
  if (c.op === "clear") {
    if (previous?.id === c.nonce) previous.clear();
    return "cleared";
  }
  if (window.top !== window || location.origin !== c.origin || location.username || location.password ||
      document.hidden || !globalThis.crypto?.subtle) return "blocked";
  if (c.op === "confirm") {
    if (previous?.id !== c.nonce || !previous.run) return "blocked";
    return previous.run();
  }
  if (previous) return "busy";

  const query = 'button, [role="tab"], a[href]';
  const sensitive = /(?:\b(?:buy|checkout|pay|delete|remove|cancel|drop|reset|delete|confirm|send|submit|post|upload|save|publish|approve|grant|allow|install|download|sign|log|order|share|invite|password|token|secret|billing|card|transfer|purchase|accept|connect|disconnect|archive|erase|revoke|apply|create|edit|unsubscribe|subscribe|login|logout|authorize|deploy|merge|start|stop)\b)|@|\d{4,}|[\p{C}]|[\w+/=-]{24,}/iu;
  function visible(node) {
    const r = node.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2;
    if (r.width < 3 || r.height < 3 || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
    if (node.checkVisibility && !node.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
    return node.contains(document.elementFromPoint(x,y));
  }
  function identify(node) {
    if (!(node instanceof HTMLElement) || !node.isConnected ||
        node.closest('form, [contenteditable], [inert], [hidden], [aria-hidden="true"], [aria-disabled="true"], [aria-haspopup="dialog"], [download]') ||
        node.matches(':disabled, [form], [formaction], [type="submit"], [type="reset"]') ||
        node.querySelector('input,textarea,select,[contenteditable]')) return;
    const title = (node.innerText || "").trim().replace(/\s+/g," ");
    const aria = node.getAttribute("aria-label");
    if (!title || title.length > 64 || sensitive.test(title) || (aria && aria !== title)) return;
    if (node.matches("a")) {
      const href = new URL(node.href);
      if (node.hasAttribute("ping") || (node.target && node.target !== "_self") ||
          !/^https?:$/.test(href.protocol) || href.origin !== c.origin || href.username || href.password ||
          href.search || href.hash || sensitive.test(href.pathname)) return;
      return {kind:"link",name:title,path:href.pathname};
    }
    if (!node.matches("button") && node.getAttribute("role") !== "tab") return;
    return {kind:node.getAttribute("role") === "tab" ? "tab" : "button",name:title,path:""};
  }
  function find(step) {
    const all = document.querySelectorAll(query);
    if (all.length > 1500) return;
    let found;
    for (const el of all) {
      const details = identify(el);
      if (details?.name !== step.name || details.kind !== step.kind) continue;
      if (found) return;
      found = el;
    }
    return found && visible(found) ? found : undefined;
  }
  async function fingerprint(info) {
    // Equal paths can refer to different records or accounts in a single-page
    // app. Only the digest leaves this isolated world, never the document URL.
    const bytes = new TextEncoder().encode(JSON.stringify([location.href,info]));
    const hash = await crypto.subtle.digest("SHA-256",bytes);
    return [...new Uint8Array(hash)].map(v => v.toString(16).padStart(2,"0")).join("");
  }
  const events = new AbortController();
  let mark, timer;
  const state = {id:c.nonce,clear() {
    events.abort(); clearTimeout(timer); mark?.remove();
    if (globalThis[key] === state) delete globalThis[key];
  }};
  const tell = (type,step) => bb.postMessage({id:c.nonce,type,step:step || null});
  const stop = () => {state.clear();tell("ended")};
  const listen = (type,fn) => window.addEventListener(type,fn,{capture:true,signal:events.signal});
  globalThis[key] = state;
  try {
    listen("pagehide",stop);
    listen("visibilitychange",()=>{if(document.hidden) stop()});
    if (c.op === "learn") {
      const ttl = Math.min(120000,c.until-Date.now());
      if (!(ttl > 0)) {state.clear();return "ended"}
      timer = setTimeout(stop,ttl);
      let count = 0, queue = Promise.resolve();
      listen("click",e=>{
        if (!e.isTrusted || e.button !== 0 || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || document.hidden) return;
        const node = e.target?.closest?.(query);
        if (!node) return;
        try {
          const info = identify(node);
          if (!info || find(info) !== node) {tell("skipped");return}
          if (++count > 16) {stop();return}
          const hash = fingerprint(info);
          queue = queue.then(async()=>{
            const match = await hash;
            if (!events.signal.aborted) tell("step",{kind:info.kind,name:info.name,match});
          }).catch(stop);
        } catch {tell("skipped")}
      });
      return "learning";
    }
    if (c.op !== "preview") {state.clear();return "blocked"}
    const url = location.href;
    const node = find(c.step);
    const info = node && identify(node);
    const deadline = Date.now()+30000;
    const owned = () => globalThis[key] === state && !events.signal.aborted && !document.hidden;
    timer = setTimeout(stop,30000);
    for (const name of ["pointerdown","keydown","wheel","input","scroll","resize","popstate","hashchange"])
      listen(name,stop);
    if (!info || (await fingerprint(info)) !== c.step.match || !owned() ||
        url !== location.href || find(c.step) !== node) {state.clear();return "blocked"}
    const r = node.getBoundingClientRect();
    mark = document.createElement("div");
    mark.setAttribute("aria-hidden","true");
    mark.style.cssText = "position:fixed!important;pointer-events:none!important;z-index:2147483647!important;box-sizing:border-box!important;border-radius:8px!important;outline:3px solid #328aff!important;background:#328aff1c!important;left:"+r.x+"px!important;top:"+r.y+"px!important;width:"+r.width+"px!important;height:"+r.height+"px!important";
    document.documentElement.appendChild(mark);
    state.run = () => {
      const now = node.getBoundingClientRect();
      const ok = owned() && Date.now()<deadline && url === location.href && mark.isConnected &&
        find(c.step)===node && JSON.stringify(identify(node))===JSON.stringify(info) &&
        ["x","y","width","height"].every(k=>Math.abs(now[k]-r[k])<1);
      state.clear();
      if (!ok) return "blocked";
      node.click();
      return "clicked";
    };
    return "preview";
  } catch {state.clear();return "blocked"}
})`;
