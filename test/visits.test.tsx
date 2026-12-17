// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { attention, beforeOpen, changedWhileAway, family, markVisit, previousVisit, recentActivity } from "../lib/visits";
import { returnBrief } from "../lib/device-toggle";
import { NOW, project, thread } from "./fixtures";

const row = thread("home", {lastReadAt: NOW - 1000, experimental_statusChangedAt: NOW, title: "Roadmap"});
const reply = {kind:"conversation", role:"assistant", createdAt:NOW, threadId:"home", messageSeq:10,
  text:"The screen is ready."};
const page = {rows:[
  {...reply, role:"user", text:"Do not show"},
  {...reply, createdAt:NOW - 3000, text:"Old reply"},
  {...reply, messageSeq:9, text:"[Screenshot](https://example.invalid/asset.png)"},
  {kind:"turn",status:"completed",threadId:"home",completedAt:NOW,turnId:"turn"},
  {kind:"turn",status:"pending",threadId:"home",completedAt:NOW,turnId:"other"},
  reply, {...reply, threadId:"another",text:"Foreign reply",messageSeq:20},
  {...reply, kind:"work",text:"Private command",messageSeq:21},
],timelinePage:{olderCursor:{}}};
const child = thread("child",{parentThreadId:row.id, title:"Receipt",hasPendingInteraction:true});
afterEach(() => {
  cleanup();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage", {key:null}));
});
async function render(current = row, children = [child], timeline = vi.fn(async (_args: unknown) => page)) {
  const loaded = await loadPluginApp(app);
  const recap = vi.fn(() => ({threadId:"home",projectId:"proj_a",summary:"Verified",generatedAt: NOW-3000}));
  const target = loaded.threadHeaderRows.find(s => s.id === "since-visit")!;
  const view = renderSlot(target,{threadId:current.id,projectId:current.projectId,environment:null},{
    sdk:{threads:{timeline}} as never, rpc:{visit_recap:recap},
    sidebarThreads:{status:"ready",threads:[current,...children],projects:[project("proj_a","Demo")],sections:[]},
  });
  return {view,timeline,recap};
}
const toggle = () => screen.getByRole("button",{name:/Since your last visit/});
describe("Return summary", () => {
  it("captures a native read before navigation and stores only bounded IDs and timestamps", () => {
    beforeOpen({...row,id:"before"}, NOW);
    expect(previousVisit({...row, id:"before", lastReadAt: NOW+100}, NOW+150)).toBe(NOW-1000);
    for (let i=0;i<125;i++) markVisit("home"+i,NOW+i);
    const stored = localStorage.getItem("superpowers/visit-times")!;
    expect(JSON.parse(stored)).toHaveLength(100);
    expect(stored).not.toContain("Roadmap");
    expect(previousVisit({...row, id:"home124",lastReadAt:null}, NOW+125)).toBe(NOW+124);
    localStorage.setItem("superpowers/visit-times","broken");
    expect(previousVisit({...row,lastReadAt:null},NOW)).toBeNull();
  });
  it("ignores ordinary reads, renames, first visits, hidden, archived and foreign children", () => {
    const same = {...row,experimental_statusChangedAt:0,updatedAt:NOW+500};
    const rows = family(same,[same,{...child,isHidden:true},{...child,isArchived:true},{...child,projectId:"other"}]);
    expect(rows).toEqual([same]);
    expect(changedWhileAway(rows,NOW-1,NOW+1000)).toBe(false);
    expect(changedWhileAway([row],null,NOW+1000)).toBe(false);
    expect(changedWhileAway([same,{...child,experimental_statusChangedAt:NOW}],NOW-1,NOW+1)).toBe(true);
    expect(attention([row,child]).map(a=>a.row.id)).toEqual(["child"]);
  });
  it("uses explicit completed turns and exact message evidence only", () => {
    const result = recentActivity(page as never,"home",NOW-1000);
    expect(result).toMatchObject({completed:1,bounded:true,latest:{seq:10,preview:reply.text},evidence:[{seq:9}]});
    expect(JSON.stringify(result)).not.toMatch(/Foreign reply|Do not show|Private command|Old reply/);
  });
  it("reads only on expansion, marks older recaps, and opens the source BB message", async () => {
    beforeOpen(row);
    const {view,timeline,recap} = await render({...row,lastReadAt:Date.now()});
    expect(timeline).not.toHaveBeenCalled();
    expect(recap).not.toHaveBeenCalled();
    fireEvent.click(toggle());
    expect(await screen.findByText("1 turn completed")).toBeTruthy();
    expect(screen.getByText(/Earlier recap/)).toBeTruthy();
    expect(timeline.mock.calls[0]?.[0]).toMatchObject({threadId:"home",segmentLimit:12,includeNestedRows:false,deferContent:true});
    expect(document.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:/Message 9/}));
    expect(view.inspection.navigateCalls).toEqual([{method:"toThread",threadId:"home",options:{messageSeq:9}}]);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });
  it("opens just the waiting child even when recent messages failed", async () => {
    const timeline = vi.fn().mockRejectedValue(new Error("private error"));
    const {view} = await render(row,[child],timeline);
    fireEvent.click(toggle());
    expect(await screen.findByText(/Messages unavailable/)).toBeTruthy();
    expect(screen.queryByText(/private error/)).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:/Needs your reply Receipt/}));
    expect(view.inspection.navigateCalls[0]).toMatchObject({method:"toThread",threadId:"child"});
  });
  it("cancels on Escape and lets the device setting turn off visit tracking", async () => {
    const timeline = vi.fn().mockImplementation(() => new Promise(() => {}));
    await render(row,[],timeline);
    fireEvent.click(toggle());
    const signal = timeline.mock.calls[0]![0].signal;
    fireEvent.keyDown(toggle(),{key:"Escape"});
    expect(signal.aborted).toBe(true);
    expect(document.activeElement).toBe(toggle());
    fireEvent.click(screen.getByLabelText("Dismiss visit summary"));
    expect(screen.queryByText(/Since your last visit/)).toBeNull();
    act(() => returnBrief.set(false));
    localStorage.removeItem("superpowers/visit-times");
    await render();
    expect(localStorage.getItem("superpowers/visit-times")).toBeNull();
    expect(screen.queryByText(/Since your last visit/)).toBeNull();
  });
});
