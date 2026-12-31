// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import app from "../app";
import { HtmlOpener } from "../components/html-preview";
import { autoHtmlLimit, htmlOpener, htmlRoute, nativeHtmlLimit } from "../lib/html-preview";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const source = { kind:"thread-storage" as const, threadId:"thr_report", projectId:null, environmentId:"env_abc" };
const path = "board/sample/simulator.html";
const url = "/api/v1/threads/thr_report/thread-storage/files/" + path;
const Original = () => <p>BB original</p>;
const headers = (size:number, type="text/html; charset=utf-8", policy="sandbox allow-scripts") =>
  new Response(null, {headers:{"content-type":type, "content-length":String(size), "content-security-policy":policy}});

it("registers both live HTML extensions separately from Media review", async () => {
  const { fileOpeners } = await loadPluginApp(app);
  expect(fileOpeners.find(o => o.id === htmlOpener)).toMatchObject({ extensions:["html","htm"] });
});

it("binds each URL to its own file source and encodes every segment", () => {
  expect(htmlRoute(path, source)).toBe(url);
  expect(htmlRoute("a #?/t% ü.HTML", {kind:"workspace",environmentId:"env_x",path:"a #?/t% ü.HTML"}))
    .toBe("/api/v1/environments/env_x/files/a%20%23%3F/t%25%20%C3%BC.HTML");
  expect(htmlRoute("demo.htm",{...source,kind:"workspace",environmentId:null,projectId:"proj_n",experimental_hostId:"host_1"}))
    .toBe("/api/v1/projects/proj_n/hosts/host_1/files/demo.htm");
  expect(htmlRoute("/a/foo.html",{...source,kind:"host"})).toBe("/api/v1/threads/thr_report/host-files/a/foo.html");
  expect(htmlRoute("C:\\dev\\foo.htm",{kind:"host",hostId:"host_x",path:"C:\\dev\\foo.htm"}))
    .toBe("/api/v1/hosts/host_x/files/C%3A/dev/foo.htm");
});

it.each(["//example.org/x.html", "/etc/file.html", "../file.html", "a//x.html", "a/./x.html",
  "https://example.org/file.html", "hi.txt", "doc.html:18", "foo%2f../x.html", "x/%2e%2e/a.html",
  "bad\ud800.html", "foo\\bar.html", "a\u0000b.html"])("rejects non-file or ambiguous path %#", bad => {
  expect(htmlRoute(bad, source)).toBeUndefined();
});

it("never guesses the source of a snapshot, missing ID or unknown host", () => {
  expect(htmlRoute(path,{...source,threadId:null})).toBeUndefined();
  expect(htmlRoute(path,{...source,threadId:"../thr_other"})).toBeUndefined();
  expect(htmlRoute(path,{kind:"workspace", environmentId:"env_a", path,experimental_ref:"HEAD"})).toBeUndefined();
  expect(htmlRoute("/foo.html",{...source,kind:"host",threadId:null})).toBeUndefined();
});

it("streams oversized reports in BB's script-only sandbox, with refresh and source on demand",async()=>{
  const fetch=vi.fn().mockResolvedValue(headers(5648266));
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:HtmlOpener},{path,source,Original},{tabVisible:true});
  const frame=await screen.findByTitle("Preview of simulator.html");
  expect(frame.getAttribute("src")).toBe(url);
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(url,expect.objectContaining({method:"HEAD",mode:"same-origin",redirect:"error"}));
  fireEvent.click(screen.getByRole("button",{name:"Source"}));
  expect(screen.getByText("BB original")).toBeTruthy();
  expect(frame.isConnected).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"Preview"}));
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(headers(1350));
  fireEvent.click(screen.getByRole("button",{name:"Refresh preview"}));
  expect(await screen.findByText("BB original")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([headers(nativeHtmlLimit),headers(nativeHtmlLimit+1,"text/plain"),
  headers(nativeHtmlLimit+1,"text/html","sandbox allow-same-origin allow-scripts"),
  new Response(null,{status:403}),new Response(null,{status:404})])("delegates native files and unsupported responses to BB", async response=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(response));
  renderSlot({component:HtmlOpener},{path,source,Original});
  expect(await screen.findByText("BB original")).toBeTruthy();
  expect(document.querySelector("iframe")).toBeNull();
});

it("defers very large files until explicitly loaded",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(headers(autoHtmlLimit+1)));
  renderSlot({component:HtmlOpener},{path,source,Original});
  const load=await screen.findByRole("button",{name:"Load preview"});
  expect(document.querySelector("iframe")).toBeNull();
  fireEvent.click(load);
  expect(await screen.findByTitle("Preview of simulator.html")).toBeTruthy();
});

it("uses a one-byte range when a proxy strips the HEAD length",async()=>{
  const partial = new Response("x",{status:206,headers:{
    "content-range":"bytes 0-0/5648266","content-type":"text/html","content-security-policy":"sandbox allow-scripts",
  }});
  const fetch=vi.fn().mockResolvedValueOnce(new Response()).mockResolvedValueOnce(partial);
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:HtmlOpener},{path,source,Original});
  expect(await screen.findByTitle("Preview of simulator.html")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith(url,expect.objectContaining({headers:{Range:"bytes=0-0"}}));
  expect(partial.bodyUsed).toBe(true);
});

it("does not probe a hidden tab or a link to specific source lines",()=>{
  const fetch=vi.fn();
  vi.stubGlobal("fetch",fetch);
  renderSlot({component:HtmlOpener},{path,source,Original},{tabVisible:false});
  renderSlot({component:HtmlOpener},{path,source,Original,experimental_lineRange:{startLineNumber:2,endLineNumber:4}});
  expect(screen.getByText("BB original")).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
});

it("drops stale replies when a tab is reused for another thread",async()=>{
  let finish!:(res:Response)=>void;
  const fetch=vi.fn().mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve;}))
    .mockResolvedValue(headers(240));
  vi.stubGlobal("fetch",fetch);
  let switchTo!:()=>void;
  function Pane(){
    const [threadId,set]=useState(source.threadId);
    switchTo=()=>set("thr_switched");
    return <HtmlOpener {...{path,source:{...source,threadId},Original}}/>;
  }
  renderSlot({component:Pane},{});
  await waitFor(()=>expect(fetch).toHaveBeenCalledOnce());
  act(switchTo);
  expect(fetch.mock.calls[0]![1].signal.aborted).toBe(true);
  await act(async()=>finish(headers(nativeHtmlLimit+1)));
  expect(await screen.findByText("BB original")).toBeTruthy();
  expect(document.querySelector("iframe")).toBeNull();
});
