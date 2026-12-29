// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectProgress } from "../components/project-progress";
import { thread } from "./fixtures";

const chat=thread("thr_trail",{title:"Trail guide",experimental_statusChangedAt:42});
const other=thread("thr_map",{title:"Trail guide",experimental_statusChangedAt:12});
const props={projectId:chat.projectId,threads:[chat,other],leadId:other.id};
const row={id:chat.id,at:42,source:"reply",text:"Marked the new route."};
const reply={projectId:chat.projectId,rows:[row,{id:other.id,at:12,source:"recap",text:"Corrected the scale."}]};
const toggle=()=>fireEvent.click(screen.getByRole("button",{name:/Work so far/}));
const mount=()=>renderSlot({component:ProjectProgress},props);
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it("counts actual updates when only one recent chat has text",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({...reply,rows:[row]})));
  mount();
  expect(screen.getByText("2 recent threads")).toBeTruthy();
  toggle();
  expect(await screen.findByText("1 update")).toBeTruthy();
  toggle();
  expect(screen.getByText("2 recent threads")).toBeTruthy();
});

it("reads only on expansion, shows provenance, navigates by ID and discards on close",async()=>{
  const fetch=vi.fn(async()=>Response.json(reply));
  vi.stubGlobal("fetch",fetch);
  const view=mount();
  expect(fetch).not.toHaveBeenCalled();
  toggle();
  fireEvent.click(await screen.findByRole("button",{name:/Corrected the scale.*Project orchestrator \(Trail guide\)/}));
  expect(screen.getByText("Trail guide").closest("button")?.textContent).toContain(row.text);
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/v1/plugins/superpowers/http/project-progress",
    expect.objectContaining({method:"POST",cache:"no-store",credentials:"same-origin",
      body:JSON.stringify({projectId:chat.projectId,chats:[{id:chat.id,at:42},{id:other.id,at:12}]})}));
  expect(screen.getByText(/Last reply/)).toBeTruthy();
  expect(screen.getByText(/Saved recap/)).toBeTruthy();
  expect(view.inspection.navigateCalls).toMatchObject([{method:"toThread",threadId:other.id}]);
  toggle();
  expect(screen.queryByText(row.text)).toBeNull();
});

it("closes on scope changes, cancels late responses and never auto-reads another selection",async()=>{
  let finish!:(r:Response)=>void;
  const fetch=vi.fn((_url:string,_init:RequestInit)=>new Promise<Response>(resolve=>{finish=resolve;}));
  vi.stubGlobal("fetch",fetch);
  const view=mount();
  toggle();
  view.rerender(<ProjectProgress {...props} leadId={chat.id}/>);
  expect(fetch.mock.calls[0]![1].signal?.aborted).toBe(true);
  await act(async()=>finish(Response.json(reply)));
  expect(screen.queryByText(row.text)).toBeNull();
  toggle();
  await act(async()=>finish(Response.json(reply)));
  expect(await screen.findByText(row.text)).toBeTruthy();
  view.rerender(<ProjectProgress {...props} leadId={chat.id} threads={[{...chat,latestAttentionAt:43},other]}/>);
  expect(screen.queryByText(row.text)).toBeNull();
  view.rerender(<ProjectProgress {...props} projectId="proj_elsewhere"/>);
  expect(screen.queryByRole("button")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("never displays mismatched projects, revisions or unrequested chats",async()=>{
  const fetch=vi.fn();
  vi.stubGlobal("fetch",fetch);
  mount();
  for (const data of [{...reply,projectId:"proj_elsewhere"},{...reply,rows:[{...row,id:"thr_elsewhere"}]},
    {...reply,rows:[{...row,at:41}]}]) {
    fetch.mockResolvedValueOnce(Response.json(data));
    toggle();
    await screen.findByText(/Updates unavailable/);
    expect(screen.queryByText(row.text)).toBeNull();
    toggle();
  }
});
