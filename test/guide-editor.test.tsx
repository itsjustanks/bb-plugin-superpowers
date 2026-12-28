// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectGuide } from "../components/project-guide";

vi.mock("@get-bb/plugin-sdk/app",()=>({experimental_Icon:()=>null}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const button=(name:string)=>screen.getByRole("button",{name});
const source={projectId:"proj_a",environmentId:"env_edit",hostId:"host_work",root:"/workspace/example",branch:"main"};
const props={source,active:true,current:true,back:"Context",close:vi.fn(),file:"AGENTS.md" as const};
const revision="a".repeat(64);
const text="# Guide\r\n\nUse **care** and `code`.\n<img src=x>\n";
function fixture(conflict=false) {
  const fetch=vi.fn(async (_:string,options:RequestInit)=>{
    const input=JSON.parse(String(options.body));
    if(conflict && input.action==="save")return new Response(null,{status:409});
    return Response.json({...input,text:input.text??text,revision,editable:true});
  });
  vi.stubGlobal("fetch",fetch);
  return fetch;
}

it("renders literal Markdown safely, formats in place and sends the reviewed bytes only after Save",async()=>{
  const fetch=fixture();
  const view=render(<ProjectGuide {...props}/>);
  const title=await screen.findByRole("textbox",{name:"Heading 1 1"});
  expect(title.textContent).toBe("Guide");
  expect(view.container.querySelector("strong")?.textContent).toBe("care");
  expect(view.container.querySelector("img")).toBeNull();
  expect(screen.getByText("<img src=x>")).toBeTruthy();
  const range=document.createRange();
  range.selectNodeContents(title);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  fireEvent.pointerUp(title);
  fireEvent.click(button("Bold"));
  expect(title.querySelector("strong")?.textContent).toBe("Guide");
  fireEvent.click(button("Source"));
  const sourceText=screen.getByLabelText("Markdown source") as HTMLTextAreaElement;
  expect(sourceText.value).toContain("# **Guide**");
  fireEvent.change(sourceText,{target:{value:sourceText.value.replace("care","caution")}});
  fireEvent.click(button("Review changes"));
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Save changes"));
  await screen.findByText("Saved to this checkout.");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(fetch.mock.calls[1]![1].body))).toEqual({
    action:"save",source,file:props.file,revision,text:text.replace("Guide","**Guide**").replace("care","caution"),
  });
});

it("retains drafts through tab switches and refuses stale writes or accidental discard",async()=>{
  const fetch=fixture();
  const view=render(<ProjectGuide {...props}/>);
  const title=await screen.findByRole("textbox",{name:"Heading 1 1"});
  title.textContent="Updated";
  fireEvent.input(title);
  fireEvent.click(button("Context"));
  expect(props.close).not.toHaveBeenCalled();
  fireEvent.click(button("Keep editing"));
  view.rerender(<ProjectGuide {...props} active={false}/>);
  view.rerender(<ProjectGuide {...props} current={false}/>);
  expect(screen.queryByText("Review changes")).toBeNull();
  expect((screen.getByLabelText("Unsaved Markdown") as HTMLTextAreaElement).value).toContain("# Updated");
  fireEvent.click(button("Context"));
  fireEvent.click(button("Discard edits"));
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("ignores a late open after selection changes",async()=>{
  let resolve!:(response:Response)=>void;
  const fetch=vi.fn(()=>new Promise<Response>(done=>{resolve=done;}));
  vi.stubGlobal("fetch",fetch);
  const view=render(<ProjectGuide {...props}/>);
  await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(1));
  view.rerender(<ProjectGuide {...props} current={false}/>);
  resolve(Response.json({source,file:props.file,action:"open",revision,editable:true,text:"late"}));
  await screen.findByRole("alert");
  expect(screen.queryByText("late")).toBeNull();
});

it("keeps conflict text available and recovers only after reopening the same checkout",async()=>{
  const fetch=fixture(true);
  const view=render(<ProjectGuide {...props}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Source"}));
  fireEvent.change(screen.getByLabelText("Markdown source"),{target:{value:"A local draft"}});
  fireEvent.click(button("Review changes"));
  fireEvent.click(button("Save changes"));
  await screen.findByRole("alert");
  expect((screen.getByLabelText("Unsaved Markdown") as HTMLTextAreaElement).value).toBe("A local draft");
  view.unmount();
  const other=render(<ProjectGuide {...props} source={{...source,hostId:"another"}}/>);
  await screen.findByText("Guide");
  expect(screen.queryByText("A local draft")).toBeNull();
  other.unmount();
  render(<ProjectGuide {...props}/>);
  await screen.findByText("Recovered an unsaved draft.");
  expect(screen.getByText("A local draft")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(4);
  fireEvent.click(button("Discard"));
  fireEvent.click(button("Discard edits"));
});

it("resets the document and creation precondition when a reused surface changes checkout",async()=>{
  const fetch=fixture();
  const view=render(<ProjectGuide {...props}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Source"}));
  fireEvent.change(screen.getByLabelText("Markdown source"),{target:{value:"Unsaved original"}});
  fireEvent.click(button("Review changes"));
  view.rerender(<ProjectGuide {...props} source={{...source,root:"/another"}}/>);
  expect(screen.queryByText("Save changes")).toBeNull();
  await screen.findByText("Guide");
  expect(screen.queryByText("Unsaved original")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
  view.rerender(<ProjectGuide {...props}/>);
  await screen.findByText("Recovered an unsaved draft.");
  fireEvent.click(button("Discard"));
  fireEvent.click(button("Discard edits"));
});

it("creates a missing file with an explicit null digest after review",async()=>{
  const fetch=fixture();
  fetch.mockResolvedValueOnce(Response.json({source,action:"open",file:props.file,unreadable:true}));
  render(<ProjectGuide {...props}/>);
  fireEvent.click(await screen.findByRole("button",{name:"New AGENTS.md"}));
  const line=screen.getByRole("textbox",{name:"Paragraph 1"});
  fireEvent.change(screen.getByLabelText("Block style"),{target:{value:"h1"}});
  line.textContent="Start";
  fireEvent.input(line);
  fireEvent.click(button("Review changes"));
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Create file"));
  await screen.findByText("Saved to this checkout.");
  expect(JSON.parse(String(fetch.mock.calls[1]![1].body))).toEqual({
    action:"save",source,file:props.file,revision:null,text:"# Start",
  });
});
