// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { project, thread } from "./fixtures";
import { REPLY_BATCH } from "../lib/chat-activity";

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const reply = (ready: string[]) => ({available:true, ready, generating:[]});
async function mount({
  pending = true, phone = false, channels = false, draftIds = ["note"], extra = 0,
  get = async (_: { ids: string[] }) => reply(["ready", "stale"]),
  positions = [{ id:"z", index:0, pinnedAt:3 }],
} = {}) {
  const loaded = await loadPluginApp(app);
  const read = vi.fn(get);
  const settings = vi.fn();
  const setPlaces = vi.fn(async (input: unknown) => ({...(input as object), revision:3,ok:true}));
  const rows = [thread(channels?"thr_ready":"ready",{title:"Next step",isUnread:true,indicator:"unread-success"}),
    thread("note",{title:"My note",isUnread:true,indicator:"unread-success"}),
    thread("decision",{title:"Permission",hasPendingInteraction:pending}),
    thread("a",{title:"Atlas",isPinned:true,pinnedAt:1}),
    thread("z",{title:"Zebra",isPinned:true,pinnedAt:3}),
    thread("stale",{title:"Busy",status:"active"}),
    ...Array.from({length:extra},(_,i) => thread("other"+i))];
  const list = renderSlot(loaded.threadLists[0]!, {
    activeThreadId:channels?"thr_ready":"ready",activeProjectId:null,onNavigate:vi.fn(),isCompactViewport:phone,
    experimental_scrollElement:document.createElement("div"),
  }, {
    settings:{language:"English",alphabeticalPins:true,...(channels?{projects:"Project channels"}:{})},
    sidebarDraftThreadIds:draftIds,
    sidebarThreads:{status:"ready",threads:rows,projects:[project("proj_a","Design")],sections:[]},
    rpc:{project_leads_get:()=>({revision:0,replacements:[],picks:[{projectId:"proj_a",threadId:"thr_ready"}]}),folders_get:()=>({layout:null,revision:0}), reply_status:input => read(input as {ids:string[]}), settings_set:settings,
      pin_places_get:()=>({revision:2,places:positions}), pin_places_set:setPlaces},
  });
  return { read, list, settings, setPlaces };
}
const row = (id: string) => document.querySelector<HTMLElement>('[data-chat-row="'+id+'"]')!;
const needs = () => screen.getByRole("button",{name:/Needs you/});

describe("Sidebar suggestions", () => {
  it.each([true,false])("links the exact optional follow-up below real requests on phone=%s",async phone => {
    const { list, read } = await mount({phone});
    await waitFor(() => expect(row("ready").textContent).toContain("Suggested reply"));
    expect(row("ready").textContent).not.toContain("Done");
    expect(row("note").textContent).toContain("Draft");
    expect(read.mock.calls[0]![0].ids).not.toContain("note");
    expect(needs().getAttribute("aria-label")).toBe("Needs you 1");
    expect(needs().hasAttribute("data-optional")).toBe(false);
    fireEvent.click(needs());
    const tab = within(screen.getByRole("region",{name:"Needs you"}));
    const toggle = tab.getByRole("button", {name:/Optional follow-ups/});
    expect(toggle.textContent).toContain("1 draft · 1 suggested reply");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(tab.getAllByRole("link").map(el => el.dataset.reason)).toEqual(["reply","draft","suggestion"]);
    fireEvent.click(toggle);
    expect(tab.queryByRole("link",{name:/Suggested reply/})).toBeNull();
    fireEvent.click(toggle);
    fireEvent.click(tab.getByRole("link",{name:/Suggested reply/}));
    expect(list.inspection.navigateCalls).toMatchObject([{threadId:"ready"}]);
  });
  it("keeps optional items discoverable without suggesting a block", async () => {
    await mount({pending:false});
    await waitFor(() => expect(needs().getAttribute("aria-description")).toBe("Optional follow-ups · 2"));
    expect(needs().querySelector("b")).toBeNull();
    expect(needs().hasAttribute("data-optional")).toBe(true);
    fireEvent.click(needs());
    const tab = within(screen.getByRole("region", {name:"Needs you"}));
    expect(tab.queryByText("Nothing needs your attention")).toBeNull();
    expect(tab.getAllByRole("link")).toHaveLength(2);
  });
  it("shows a suggested reply on the active orchestrator and opens the exact chat from the phone picker", async () => {
    const {list, settings} = await mount({phone:true,channels:true,get:async()=>reply(["thr_ready"])});
    await waitFor(()=>expect(document.querySelector(".sp-channel-meta")?.textContent).toContain("Suggested reply"));
    const channel = screen.getByRole("button",{name:"Open Design project"});
    expect(channel.getAttribute("aria-current")).toBe("page");
    expect(channel.closest("[data-lead-active]")).toBeTruthy();
    expect(channel.textContent).toContain("Needs you");
    const picker=screen.getByRole("combobox",{name:"Chat views"});
    fireEvent.change(picker,{target:{value:"needs"}});
    const tab=within(screen.getByRole("region",{name:"Needs you"}));
    fireEvent.click(tab.getByRole("link",{name:/Suggested reply/}));
    expect(list.inspection.navigateCalls).toMatchObject([{threadId:"thr_ready"}]);
    expect(settings).not.toHaveBeenCalled();
  });
  it("removes a dismissed prediction without mutating its draft or the user's settings", async () => {
    let ready = true;
    const { settings } = await mount({get:async()=>reply(ready ? ["ready"] : [])});
    await waitFor(() => expect(row("ready").textContent).toContain("Suggested reply"));
    ready = false;
    fireEvent.keyUp(window,{key:"Escape"});
    await waitFor(() => expect(needs().getAttribute("aria-description")).toBe("Optional follow-ups · 1"));
    expect(row("ready").textContent).toContain("Done");
    expect(settings).not.toHaveBeenCalled();
  });
  it("bounds reads, ignores data for an unrelated chat, and checks more only on opening the tab", async () => {
    const { read } = await mount({extra:160,get:async()=>reply(["other151"])});
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(read.mock.calls[0]![0].ids).toHaveLength(REPLY_BATCH);
    fireEvent.click(needs());
    await waitFor(() => expect(read).toHaveBeenCalledTimes(5));
    const scanned = read.mock.calls.flatMap(([{ids}]) => ids);
    expect(new Set(scanned).size).toBe(REPLY_BATCH * 4);
    expect(scanned.length).toBe(REPLY_BATCH * 4 + 1);
    fireEvent.click(screen.getByRole("button", {name:"All"}));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(6));
    expect(read.mock.calls[5]![0].ids).toEqual(["ready"]);
    expect(needs().getAttribute("aria-label")).toBe("Needs you 1");
  });
  it("keeps local drafts and real decisions available without Composer Predictions", async () => {
    const { read } = await mount({ get:async()=>{ throw Error("missing"); } });
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(needs().getAttribute("aria-label")).toBe("Needs you 1");
    expect(row("note").textContent).toContain("Draft");
  });
  it("offers both grips immediately in A–Z and honors a saved slot without opening View options", async () => {
    const { settings, setPlaces } = await mount();
    await waitFor(() => expect(row("z").hasAttribute("data-sp-placed")).toBe(true));
    expect(Array.from(document.querySelectorAll(".sp-pin-grip")).map(el => el.closest("li")?.dataset.chatRow)).toEqual(["z","a"]);
    expect(screen.queryByRole("group",{name:"Pinned chats"})).toBeNull();
    expect(settings).not.toHaveBeenCalled();
    expect(setPlaces).not.toHaveBeenCalled();
    fireEvent.click(row("z").querySelector("[data-chat-anchor]")!);
  });
});
