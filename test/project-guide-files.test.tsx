// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectContext } from "../components/project-context";
import { project } from "./fixtures";

const preview=vi.fn();
const current=project("proj_a","Workspace");
const root="/workspace/example";
vi.mock("@get-bb/plugin-sdk/app",()=>({
  experimental_Icon:()=>null,
  experimental_FilePreview:({target}:{target:{path:string}})=><div>Embedded {target.path}</div>,
  useBbNavigate:()=>({experimental_openFilePreview:preview}),
  useSdk:()=>({projects:{get:async()=>({id:current.id,kind:"standard",sources:[
    {projectId:current.id,hostId:"host_one",path:root,isDefault:true},
  ]})}}),
}));
vi.mock("../components/project-notes",()=>({ProjectNotes:()=>null}));
vi.mock("../components/project-knowledge",()=>({ProjectKnowledge:()=>null}));
vi.mock("../components/project-rename",()=>({ProjectRename:()=>null}));

afterEach(()=>{cleanup();vi.unstubAllGlobals();preview.mockReset();});
const props={project:current,threads:[],inChat:false,select:vi.fn()};
function setup(delay?:Promise<void>){
  const fetch=vi.fn(async (_url:string,options:RequestInit)=>{
    const body=JSON.parse(String(options.body));
    if(body.action==="preview")await delay;
    return Response.json({...body,rows:[{path:"notes.txt",name:"notes.txt",kind:"file"}],truncated:false});
  });
  vi.stubGlobal("fetch",fetch);
  const view=render(<ProjectContext {...props} tab="files"/>);
  return {fetch,view};
}

it("uses the BB side panel first, then an embedded preview with focus restoration on decline",async()=>{
  preview.mockReturnValueOnce(true).mockReturnValueOnce(false);
  const {fetch}=setup();
  const file=await screen.findByRole("button",{name:"notes.txt"});
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(preview).not.toHaveBeenCalled();
  fireEvent.click(file);
  await waitFor(()=>expect(preview).toHaveBeenCalledWith({
    target:{kind:"host",hostId:"host_one",path:root+"/notes.txt"},location:null,
  }));
  expect(screen.queryByText(/Embedded/)).toBeNull();
  fireEvent.click(file);
  await screen.findByText("Embedded "+root+"/notes.txt");
  fireEvent.click(screen.getByRole("button",{name:"Files"}));
  expect(document.activeElement).toBe(screen.getByRole("button",{name:"notes.txt"}));
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("previews a large checkout report inside Files when the panel declines it",async()=>{
  preview.mockReturnValue(false);
  const path="report.html";
  const fetch=vi.fn(async (_url:string,options:RequestInit)=>{
    if (options.method==="HEAD") return new Response(null,{headers:{
      "content-length":"5648266","content-type":"text/html","content-security-policy":"sandbox allow-scripts",
    }});
    const body=JSON.parse(String(options.body));
    return Response.json({...body,rows:[{path,name:path,kind:"file"}],truncated:false});
  });
  vi.stubGlobal("fetch",fetch);
  render(<ProjectContext {...props} tab="files"/>);
  fireEvent.click(await screen.findByRole("button",{name:path}));
  const frame=await screen.findByTitle("Preview of report.html");
  expect(frame.getAttribute("src")).toBe("/api/v1/hosts/host_one/files/workspace/example/report.html");
  fireEvent.click(screen.getByRole("button",{name:"Source"}));
  expect(await screen.findByText("Embedded /workspace/example/report.html")).toBeTruthy();
});

it("cancels a pending preview and stops browsing when leaving Files",async()=>{
  let release!:()=>void;
  const {fetch,view}=setup(new Promise<void>(done=>{release=done;}));
  fireEvent.click(await screen.findByRole("button",{name:"notes.txt"}));
  const signal=fetch.mock.calls[1]![1].signal!;
  view.rerender(<ProjectContext {...props} tab={null}/>);
  expect(signal.aborted).toBe(true);
  release();
  await fetch.mock.results[1]!.value;
  expect(preview).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(2);
});
