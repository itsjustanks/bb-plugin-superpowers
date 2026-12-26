// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { ContextSection, LessonDirective, rememberSelection, ReviewSelection } from "../components/context-entry";
import { ThreadContext } from "../components/thread-context";
import { askForLessons, emptyGuidance, guidanceText, type ContextBook } from "../lib/thread-context";

const chat = {threadId:"thr_chat",projectId:"proj_demo"};
const scope = {kind:"thread" as const,...chat,environmentId:null};
const note = {...emptyGuidance,doing:"Use window light",revision:"r1",changedAt:1000};
const root:ContextBook = {revisions:[note],canContribute:true,offered:null};
const ok = (value:unknown) => ({ok:true,json:async()=>value});
const requests = vi.fn(async (_url:string,_options:RequestInit) => ok(root));
const data = (index:number) => JSON.parse(requests.mock.calls[index]?.[1]?.body as string);
const button = (name:string) => screen.getByRole("button",{name});
const field = (name:string) => screen.getByRole("textbox",{name}) as HTMLTextAreaElement;
const load = () => screen.findByDisplayValue("Use window light");
beforeEach(() => { requests.mockReset(); vi.stubGlobal("fetch",requests); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Chat context", () => {
  it("has no effect until opened from the BB context card or a proposal",async () => {
    const view = renderSlot({component:ContextSection},chat,{composer:{scope}});
    expect(requests).not.toHaveBeenCalled();
    fireEvent.click(button("Preferences, memory & usage"));
    await load();
    expect(requests).toHaveBeenCalledTimes(1);
    expect(data(0)).toEqual({...chat,action:"read"});
    view.unmount();
  });
  it("never writes on proposal render or review, appends without replacing existing decisions",async () => {
    const attributes = {do:"Tighter crop",avoid:"HDR"};
    const message = {...chat,id:"a",turnId:"1"};
    renderSlot({component:LessonDirective},{message,attributes,source:"",openWorkspaceFile:null},{composer:{scope}});
    expect(requests).not.toHaveBeenCalled();
    fireEvent.click(button("Review preferences"));
    await load();
    fireEvent.click(button("Add to notes for review"));
    expect(field("Do").value).toBe("Use window light\nTighter crop");
    expect(field("Avoid").value).toBe("HDR");
    expect(requests).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Save notes"));
    await waitFor(()=>expect(requests).toHaveBeenCalledTimes(2));
    expect(data(1)).toEqual({...chat,action:"save",expected:"r1",doing:"Use window light\nTighter crop",avoid:"HDR",enabled:false});
  });
  it("rejects a directive that smuggles activation or credentials",() => {
    const common = {message:{...chat,id:"a",turnId:"1"},source:"",openWorkspaceFile:null};
    const view = render(<LessonDirective {...common} attributes={{do:"Test",enabled:"true"}}/>);
    expect(screen.queryByRole("button")).toBeNull();
    view.rerender(<LessonDirective {...common} attributes={{avoid:"password=placeholder"}}/>);
    expect(screen.queryByRole("button")).toBeNull();
    expect(requests).not.toHaveBeenCalled();
  });
  it("treats a highlight from a settled message as an editable suggestion only",async () => {
    const composer = {key:"draft",scope,text:"Before"};
    const input = {message:{threadId:chat.threadId,role:"assistant",experimental_settled:true,experimental_messageSeq:84},composer,selection:{text:"No glow"}};
    const item = () => rememberSelection.experimental_selectionItem!(input as never);
    input.message.experimental_settled = false;
    expect(item()).toBeNull();
    input.message.experimental_settled = true;
    renderSlot({component:ReviewSelection},chat,{composer:{scope}});
    const menu = item()!;
    act(() => { void menu.run({} as never); });
    await load();
    fireEvent.click(button("Add to Avoid"));
    expect(field("Avoid").value).toBe("No glow");
    expect(requests).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Save notes"));
    await waitFor(()=>expect(data(1).fromMessage).toBe(84));
  });
  it("drafts prompts without saving or submitting, and keeps drafts bound to the selected chat",async () => {
    const add = vi.fn();
    render(<ThreadContext {...chat} add={add}/>);
    await load();
    fireEvent.click(button("Ask what changed"));
    expect(add).toHaveBeenCalledWith(askForLessons);
    fireEvent.click(button("Use in draft"));
    expect(add).toHaveBeenCalledWith(guidanceText(note));
    expect(requests).toHaveBeenCalledTimes(1);
  });
  it("reads Memory only on demand, preserves unsaved edits and reports missing usage honestly",async () => {
    render(<ThreadContext {...chat}/>);
    await load();
    fireEvent.change(field("Avoid"),{target:{value:"No new props"}});
    requests.mockResolvedValueOnce(ok({counts:{here:0,project:1,global:0},rows:[]}));
    fireEvent.click(button("Memory"));
    await screen.findByText(/No shared memories/);
    expect(data(1)).toEqual({...chat,action:"memory",scope:"here",offset:0});
    requests.mockResolvedValueOnce(ok(null));
    fireEvent.click(button("Usage"));
    await screen.findByText(/No usage reported/);
    expect(data(2)).toEqual({...chat,action:"usage"});
    fireEvent.click(screen.getByRole("button",{name:/^Preferences/}));
    expect(field("Avoid").value).toBe("No new props");
    expect(requests).toHaveBeenCalledTimes(3);
  });
  it("flags duplicate guidance without changing either field or saving a version",async () => {
    render(<ThreadContext {...chat}/>);
    await load();
    fireEvent.change(field("Avoid"),{target:{value:"Use window light."}});
    await screen.findByText(/same line appears/);
    expect(field("Avoid").value).toBe("Use window light.");
    expect(requests).toHaveBeenCalledTimes(1);
  });
  it("uses explicit opt-in, preserves edits on stale writes, and requires a second click for clearing",async () => {
    render(<ThreadContext {...chat}/>);
    await load();
    fireEvent.click(screen.getByRole("checkbox"));
    requests.mockResolvedValueOnce({ok:false,status:409} as never);
    fireEvent.click(button("Save & include"));
    await screen.findByText(/changed elsewhere/);
    expect(data(1).enabled).toBe(true);
    fireEvent.click(button("Discard edits and reload"));
    await load();
    fireEvent.click(button("Clear notes and history"));
    expect(requests).toHaveBeenCalledTimes(3);
    requests.mockResolvedValueOnce(ok({...root,revisions:[]}));
    fireEvent.click(button("Clear permanently"));
    await screen.findByText("Notes and history cleared.");
    expect(data(3)).toEqual({...chat,action:"clear",expected:"r1"});
  });
  it("ignores late preference reads after switching chats",async () => {
    let done!:(response:ReturnType<typeof ok>)=>void;
    requests.mockReturnValueOnce(new Promise(resolve => { done=resolve; }));
    const view = render(<ThreadContext {...chat}/>);
    view.rerender(<ThreadContext {...chat} threadId="thr_new"/>);
    await load();
    done(ok({...root,revisions:[{...note,doing:"Other thread"}]}));
    await waitFor(()=>expect(requests.mock.calls[0]![1].signal?.aborted).toBe(true));
    expect(field("Do").value).toBe("Use window light");
  });
});
