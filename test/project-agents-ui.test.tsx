// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectDelegations } from "../components/project-delegations";
import { thread } from "./fixtures";

const parent = thread("thr_parent",{ title:"Planning chat" });
const other = thread("thr_other",{ title:"Delivery chat" });
const close = vi.fn();
function view(threads = [parent, other], selected = parent) {
  return renderSlot({ component:ProjectDelegations }, {
    threads, parent:selected, projectId:parent.projectId, close,
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  close.mockClear();
});

it("groups visible child chats by their immediate parent, sorts by status and navigates in BB", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch",fetch);
  const child = (id:string, overrides:Parameters<typeof thread>[1] = {}) =>
    thread("thr_" + id,{parentThreadId:parent.id,...overrides});
  const working = child("working",{ title:"Build draft", status:"active", runtimeStatus:"active" });
  const idle = child("idle",{ title:"Collect notes" });
  const needsInput = child("input",{title:"Resolve choice", hasPendingInteraction:true});
  const delegated = child("background",{ title:"Follow-up research", parentThreadId:null,
    lifecycleOwnerThreadId:other.id, indicator:"background-agent" });
  const visible = [parent, other, idle, needsInput, working, delegated];
  const hidden = child("hidden",{ isHidden:true });
  const archivedParent = thread("thr_archived",{ isArchived:true });
  const cycle = child("cycle",{ parentThreadId:"thr_loop" });
  const slot = view([...visible, hidden, archivedParent, cycle, child("loop",{lifecycleOwnerThreadId:cycle.id,parentThreadId:null}),
    child("fork",{ originKind:"fork", sourceThreadId:parent.id }), child("foreign",{ projectId:"proj_other" }),
    child("foreign_parent",{ parentThreadId:"thr_outside" }), thread("thr_outside",{projectId:"proj_other"}),
    child("missing",{parentThreadId:"thr_missing"}), child("archived",{parentThreadId:archivedParent.id}),
    child("hidden_branch",{parentThreadId:hidden.id}), child("self",{parentThreadId:"thr_self"}),
  ]);
  const section = within(screen.getByRole("region",{name:"Delegated work"}));
  expect(section.getByText("4 child chats")).toBeTruthy();
  const parents=within(section.getByRole("group",{name:"Parent threads"}));
  expect(parents.getByRole("button",{name:/Planning chat.*1 to review.*1 working/}).getAttribute("aria-pressed")).toBe("true");
  const items=section.getAllByRole("listitem");
  expect(items.map(el=>within(el).getByRole("button").getAttribute("aria-label"))).toEqual([
    "Resolve choice Needs input","Build draft Working","Collect notes Idle",
  ]);
  expect(section.queryByText("Follow-up research")).toBeNull();
  fireEvent.click(parents.getByRole("button",{name:/Delivery chat/}));
  expect(section.getByRole("button",{name:"Follow-up research Background agent"})).toBeTruthy();
  expect(section.queryByText("Build draft")).toBeNull();
  fireEvent.click(parents.getByRole("button",{name:/Planning chat/}));
  fireEvent.click(section.getByRole("button",{name:"Build draft Working"}));
  expect(slot.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:working.id}]);
  expect(close).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps large lists short and renders nothing for a project without eligible work or review", () => {
  const children = Array.from({length:12}, (_, index) =>
    thread("thr_child" + index, {parentThreadId:parent.id}));
  const slot = view([parent,...children]);
  const section = within(screen.getByRole("region",{name:"Delegated work"}));
  expect(section.getAllByRole("listitem")).toHaveLength(6);
  fireEvent.click(section.getByRole("button",{name:"Show more child chats"}));
  expect(section.getAllByRole("listitem")).toHaveLength(12);
  fireEvent.click(section.getByRole("button",{name:"Show fewer child chats"}));
  expect(section.getAllByRole("listitem")).toHaveLength(6);
  slot.rerender(<ProjectDelegations projectId="proj_empty" threads={[parent,...children]}/>);
  expect(screen.queryByRole("region",{name:"Delegated work"})).toBeNull();
});

it("opens a private review explicitly, aborts when the selected chat changes and ignores a late response", async () => {
  let resolve: (value:unknown) => void = () => {};
  const fetch = vi.fn().mockImplementationOnce(() => new Promise(done => { resolve = done; }))
    .mockResolvedValueOnce({ok:true,json:async () => ({
      projectId:other.projectId, threadId:other.id, truncated:true,
      agents:[{label:"Background agent",status:"pending"}],
    })});
  vi.stubGlobal("fetch",fetch);
  const slot = view();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Review provider agents"}));
  expect(screen.getByRole("status").textContent).toMatch(/Reading/);
  const init = fetch.mock.calls[0]![1] as RequestInit;
  expect(JSON.parse(String(init.body))).toEqual({ action:"agents", projectId:parent.projectId, threadId:parent.id });
  expect(init.cache).toBe("no-store");
  slot.rerender(<ProjectDelegations projectId={other.projectId} parent={other} threads={[parent,other]}/>);
  expect(init.signal?.aborted).toBe(true);
  await act(async () => {
    resolve({ok:true,json:async () => ({
      projectId:parent.projectId, threadId:parent.id, truncated:false,
      agents:[{ label:"Old agent", status:"completed" }],
    })});
  });
  expect(screen.queryByText("Old agent")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button",{name:"Review provider agents"}));
  await screen.findByText("Background agent");
  expect(screen.getByText("Pending")).toBeTruthy();
  expect(screen.getByText(/Only a recent slice/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Hide provider agents"}));
  expect(screen.queryByText("Background agent")).toBeNull();
});

it("rejects a mismatched reply and allows a fresh explicit review", async () => {
  const response = (threadId:string) => ({ok:true,json:async () => ({
    projectId:parent.projectId, threadId, truncated:false, agents:[],
  })});
  const fetch = vi.fn().mockResolvedValueOnce(response(other.id)).mockResolvedValueOnce(response(parent.id));
  vi.stubGlobal("fetch",fetch);
  view();
  fireEvent.click(screen.getByRole("button",{name:"Review provider agents"}));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button",{name:"Retry provider review"}));
  await screen.findByText("No delegation activity in the recent timeline.");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps the chosen parent visible when the fleet is shortened and scopes agent reads to that choice",async()=>{
  const fetch=vi.fn().mockResolvedValue({ok:true,json:async()=>({
    threadId:"thr_parent4",projectId:parent.projectId,truncated:false,agents:[],
  })});
  vi.stubGlobal("fetch",fetch);
  const chats=Array.from({length:5},(_,i)=>[
    thread("thr_parent"+i),thread("worker"+i,{parentThreadId:"thr_parent"+i,updatedAt:10-i}),
  ]).flat();
  view(chats,chats[0]);
  fireEvent.click(screen.getByText("Show all 5 parents"));
  fireEvent.click(screen.getByRole("button",{name:/^thr_parent4 .*child chat/}));
  fireEvent.click(screen.getByText("Show fewer parents"));
  expect(screen.getByRole("button",{name:/^thr_parent4 .*child chat/}).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("worker4")).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Review provider agents"));
  expect(JSON.parse(fetch.mock.calls[0]![1].body).threadId).toBe("thr_parent4");
  await screen.findByText("No delegation activity in the recent timeline.");
});
