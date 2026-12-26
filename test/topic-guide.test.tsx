// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { topicGuide } from "../lib/device-toggle";
import { suggestThread } from "../lib/topic-guide";
import { thread } from "./fixtures";

const topic = "Checkout accessibility";
const history = ["Please fix checkout keyboard navigation", "Check focus on the checkout form"];
const related = "While you’re at it, audit checkout accessibility on tablets as well";
const newTask = "On a different note, can you plan a family holiday in Kyoto?";

it.each([
  [related, "child"], [newTask, "root"],
  ["Also can we build a separate checkout dashboard for the design team?", "child"],
  ["Unrelated, can you draft a checkout reminder for our accountant?", "root"],
  ["Can you book flights and a hotel for our Japan holiday?", "root"],
  ["Nice, and make those buttons bigger as well please", null],
  ["Please run unit tests on the checkout keyboard navigation", null],
  ["Also can you check the focus styling on that form?", null],
  ["Let's do this. Use the other provider.", null],
  ["While you are at it fix that too", null],
  ["Also, please continue testing the checkout as planned.", null],
  ["Continue from @thread:thr_other\n\n" + newTask, null],
  ["/check " + newTask, null], ["> " + newTask, null],
  ["```txt\n" + newTask + "\n```", null],
  ["Here is a quote. On a different note, book some flights and a hotel.", null],
  ["Switching topics", null], ["", null],
] as const)("checks draft topic without changing it — %s", (text, expected) => {
  expect(suggestThread(text, topic, history)).toBe(expected);
});

it("uses recent loaded prompts when the title is vague, and stays quiet without a baseline", () => {
  expect(suggestThread(related, "Server", history)).toBe("child");
  expect(suggestThread(newTask, "", [])).toBeNull();
  expect(suggestThread("Can you book flights and a hotel for our Japan holiday?", topic,
    ["Book a hotel near the airport for our family holiday"])).toBeNull();
  expect(suggestThread(related.repeat(80), topic, history)).toBeNull();
});
const id = "thr_demo";
async function setup(text = related, pin = "", lifecycleOwnerThreadId: string | null = null) {
  const loaded = await loadPluginApp(app);
  const item = loaded.composerCustomizations[0]!.banners!.find(b => b.id === "topic-guide")!;
  const row = { ...thread(id,{title:topic}), archivedAt:null, deletedAt:null, visibility:"visible" as const,
    lifecycleOwnerThreadId, environmentId:null, workEnvironmentIds:[], runtime:{displayStatus:"idle" as const,failure:null} };
  const get = vi.fn(async() => ({...row, canSpawnChild:true}));
  const spawn = vi.fn(async() => ({...row,id:"thr_created",parentThreadId:null}));
  const view = renderSlot({component:item.component}, {}, {
    composer:{text, scope:{kind:"thread", threadId:id, projectId:row.projectId, environmentId:null},
      selection: {providerId:row.providerId,model:"chosen", permissionMode:"auto"}},
    settings:{assistantThreadId:pin},
    threads:{[id]:{status:"ready",thread:row}},
    sdk:{threads:{get,spawn}} as never,
  });
  return {view, get, spawn};
}
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage",{key:null}));
});
async function pause() { await act(async () => {await vi.advanceTimersByTimeAsync(900);}); }
it("suggests after a pause, never sends on show or dismiss, and leaves the draft alone", async () => {
  vi.useFakeTimers();
  const {view, get, spawn} = await setup();
  expect(view.container.childElementCount).toBe(0);
  await pause();
  expect(screen.getByRole("button",{name:"Send as subthread"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Keep here"}));
  await pause();
  expect(view.container.childElementCount).toBe(0);
  expect(get).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
  expect(view.composer.text).toBe(related);
  expect(view.composer.submits).toEqual([]);
});
it.each([[related,id,null],[related,"","thr_owner"],[newTask,id,null]] as const)(
  "never offers to divert a bot or a lifecycle-owned chat (%s/%s/%s)",async(text,pin,child)=>{
    vi.useFakeTimers();
    const {view}=await setup(text,pin,child);
    await pause();
    expect(view.container.childElementCount).toBe(0);
  });
it("binds the recommendation to this composer, and respects the device switch",async()=>{
  vi.useFakeTimers();
  const {view, spawn}=await setup(newTask);
  await pause();
  expect(screen.getByRole("button",{name:"Send as new chat"})).toBeTruthy();
  act(()=>topicGuide.set(false));
  expect(view.container.childElementCount).toBe(0);
  act(()=>topicGuide.set(true));
  await view.setComposerScope({kind:"thread",threadId:"thr_next",projectId:"proj_a",environmentId:null});
  await pause();
  expect(view.container.childElementCount).toBe(0);
  expect(spawn).not.toHaveBeenCalled();
});

it.each([["child",related,"Send as subthread"],["root",newTask,"Send as new chat"]] as const)(
  "explicitly routes once to a %s without sending to the original chat",async(kind,text,label)=>{
    vi.useFakeTimers();
    const {view, spawn, get}=await setup(text);
    spawn.mockResolvedValue({...await get(), id:"thr_created", parentThreadId:(kind==="child"?id:null) as never});
    get.mockClear();
    await pause();
    expect(get).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
    await act(async()=>{ fireEvent.click(screen.getByRole("button",{name:label})); });
    expect(get).toHaveBeenCalledOnce();
    expect(spawn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      model:"chosen",input:[{type:"text",text,mentions:[]}],
      ...(kind==="child"?{parentThreadId:id}:{}),
    }));
    expect(view.composer.submits).toEqual([]);
  });
