// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { guideKey, guideScript, parseStep, readGuides, type GuideStep } from "../lib/browser-workflow";
import { publicOrigin } from "../lib/browser-review";

const site = "https://example.org";
const id = "4".repeat(32);
const post = vi.fn();
let world:Record<string,unknown>;
let address:URL;
let control:HTMLElement;
let click:ReturnType<typeof vi.fn>;
const rect = () => new DOMRect(4,10,110,32);

function button(name = "Library",tag = "button") {
  const el = document.createElement(tag);
  Object.defineProperty(el,"innerText",{value:name,configurable:true});
  el.getBoundingClientRect = rect;
  document.body.appendChild(el);
  return el;
}

// Execute exactly the expression given to BB, with deliberately separate
// page and isolated globals. No real page, tab, extension or network.
function evaluate(operation:Parameters<typeof guideScript>[2],nonce = id) {
  const expression = guideScript(site,nonce,operation);
  const run = new Function("bb","globalThis","window","document","crypto","location","innerWidth",
    "innerHeight","HTMLElement","AbortController","TextEncoder","return " + expression);
  return run({postMessage:post},world,window,document,webcrypto,address,800,600,HTMLElement,AbortController,TextEncoder);
}

async function listen() {
  const events = vi.spyOn(window,"addEventListener");
  expect(await evaluate({op:"learn",until:Date.now()+90000})).toBe("learning");
  const listener = events.mock.calls.find(([name])=>name==="click")?.[1] as EventListener;
  events.mockRestore();
  return (target:HTMLElement,extra:Record<string,unknown>={}) => listener({
    isTrusted:true,target,button:0,...extra,
  } as unknown as Event);
}

async function learn() {
  const record = await listen();
  record(control);
  await vi.waitFor(()=>expect(post).toHaveBeenCalledTimes(1));
  const step = parseStep(post.mock.calls[0]?.[0]?.step);
  expect(step).toBeDefined();
  await evaluate({op:"clear"});
  return step as GuideStep;
}

beforeEach(()=>{
  world={crypto:webcrypto};
  address=new URL(site + "/reports?token=never-save-this");
  post.mockReset();
  click=vi.fn();
  control=button();
  control.addEventListener("click",()=>click());
  Object.defineProperty(document,"elementFromPoint",{value:()=>control,configurable:true});
});
afterEach(async()=>{
  await evaluate({op:"clear"});
  document.body.replaceChildren();
  Reflect.deleteProperty(document,"elementFromPoint");
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("BB Desktop click workflow",()=>{
  it("saves only display labels and a binding digest, previews and clicks the same node once",async()=>{
    const step = await learn();
    expect(step).toEqual({kind:"button",name:"Library",match:expect.stringMatching(/^[a-f0-9]{64}$/)});
    expect(JSON.stringify(post.mock.calls)).not.toContain("never-save-this");
    expect(await evaluate({op:"preview",step})).toBe("preview");
    expect(click).not.toHaveBeenCalled();
    expect(await evaluate({op:"confirm"},"7".repeat(32))).toBe("blocked");
    expect(await evaluate({op:"confirm"})).toBe("clicked");
    expect(await evaluate({op:"confirm"})).toBe("blocked");
    expect(click).toHaveBeenCalledTimes(1);
    expect(Object.keys(world)).toEqual(["crypto"]);
  });
  it.each(["duplicate","replace","cover","movement","url","form","hidden","disabled","text","user","clear"])(
    "does not act after %s",async what=>{
      const step = await learn();
      expect(await evaluate({op:"preview",step})).toBe("preview");
      switch (what) {
        case "duplicate":button();break;
        case "replace":control.remove();control=button();break;
        case "cover":Object.defineProperty(document,"elementFromPoint",{value:()=>document.body});break;
        case "movement":control.getBoundingClientRect=()=>new DOMRect(12,12,110,32);break;
        case "url":address.hash="#moved";break;
        case "form":button("owner","form").append(control);break;
        case "hidden":control.hidden=true;break;
        case "disabled":control.setAttribute("disabled","");break;
        case "text":Object.defineProperty(control,"innerText",{value:"Delete"});break;
        case "user":window.dispatchEvent(new Event("pointerdown"));break;
        default:await evaluate({op:"clear"});
      }
      expect(await evaluate({op:"confirm"})).toBe("blocked");
      expect(click).not.toHaveBeenCalled();
    });
  it("ignores input, credentials, modifiers, cross-site links and synthetic clicks",async()=>{
    const record = await listen();
    record(control,{isTrusted:false});
    record(control,{ctrlKey:true});
    record(button("Login","input"));
    expect(post).not.toHaveBeenCalled();
    for (const name of ["Delete account","Password","Log in","123456","Send","Payment card"]) record(button(name));
    const a=button("Elsewhere","a");
    a.setAttribute("href","https://another.example.org/path");
    record(a);
    expect(post.mock.calls).toHaveLength(7);
    expect(post.mock.calls.every(([m])=>m.type==="skipped" && m.step===null)).toBe(true);
  });
  it("will not repeat a label across a changed query, fragment, path or origin",async()=>{
    const step=await learn();
    address.search="?account=other";
    expect(await evaluate({op:"preview",step})).toBe("blocked");
    address.search="?token=never-save-this";
    address.hash="#another";
    expect(await evaluate({op:"preview",step})).toBe("blocked");
    address.hash="";
    address.pathname="/different";
    expect(await evaluate({op:"preview",step})).toBe("blocked");
    address=new URL("https://elsewhere.example.org/reports");
    expect(await evaluate({op:"preview",step})).toBe("blocked");
  });
  it("rejects changed same-label destinations",async()=>{
    control.remove();
    control = button("Overview","a");
    control.setAttribute("href","https://example.org/welcome");
    const step=await learn();
    control.setAttribute("href","https://example.org/wrong");
    expect(await evaluate({op:"preview",step})).toBe("blocked");
  });
  it("does not inject names or persist arbitrary scripts from saved data",async()=>{
    const key=guideKey("thr_example",site)!;
    expect(guideKey("page-id",site)).toBeUndefined();
    expect(guideKey("thr_example","https://user@example.org")).toBeUndefined();
    expect(publicOrigin("file:///etc")).toBeUndefined();
    expect(publicOrigin("http://localhost:3000/demo")).toBe("http://localhost:3000");
    const step=await learn();
    localStorage.setItem(key,JSON.stringify([{id,title:"Tour",steps:[{...step,script:"untrusted"}]}]));
    expect(readGuides(key)[0]?.steps[0]).toEqual(step);
    expect(readGuides(guideKey("thr_other",site)!)).toEqual([]);
    expect(await evaluate({op:"preview",step:{...step,name:'"); globalThis.test = 1; ("'}})).toBe("blocked");
    expect(world.test).toBeUndefined();
    localStorage.setItem(key,JSON.stringify([{id,title:"Broken",steps:[{kind:"script"}]}]));
    expect(()=>readGuides(key)).toThrow();
  });
});
