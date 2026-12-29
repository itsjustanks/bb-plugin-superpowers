// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectDirectory } from "../components/project-directory";
import { LeadPicker } from "../components/project-lead";
import { cancelProjectOpen } from "../hooks/use-project-open";
import { projectLeads } from "../lib/project-leads";
import { project, thread } from "./fixtures";

const first=thread("thr_first",{title:"Draft",displayTitle:"Planning",isPinned:true});
const second=thread("thr_second",{title:"Launch"});
const foreign=thread("thr_foreign",{projectId:"proj_b",title:"Design"});
const child=thread("thr_child",{title:"Review",parentThreadId:first.id});
const threads=[first,second,foreign,child];
const saved={revision:1,picks:[{projectId:first.projectId,threadId:second.id}]};
const lead=projectLeads(threads,[],saved,[]).get(first.projectId)!;
const picker=()=>screen.getByRole<HTMLSelectElement>("combobox",{name:"Choose project orchestrator"});
afterEach(()=>{cleanup();cancelProjectOpen();});

it("switches between explicit and automatic parents without navigating or renaming",()=>{
  const choose=vi.fn();
  const view=renderSlot({component:LeadPicker},{lead,choose});
  const select=picker();
  expect(select.value).toBe(second.id);
  expect(select.closest("label")?.title).toBe("Project orchestrator (Launch)");
  expect([...select.options].map(option=>option.value)).toEqual(["",first.id,second.id]);
  expect(select.options[0]?.text).toBe("Automatic · Planning");
  select.focus();
  fireEvent.change(select,{target:{value:""}});
  view.rerender(<LeadPicker lead={{...lead,saved:null,thread:first}} choose={choose}/>);
  expect(document.activeElement).toBe(picker());
  expect(screen.getByText("Change").closest("label")?.title).toBe("Project orchestrator (Planning)");
  fireEvent.change(picker(),{target:{value:first.id}});
  expect(choose.mock.calls).toEqual([[null],[first.id]]);
  expect(view.inspection.navigateCalls).toEqual([]);
  expect(first.title).toBe("Draft");
});

it("keeps equal names distinct and ignores a removed option or a stale project control",()=>{
  const choose=vi.fn();
  const twin=thread("thr_twin",{title:"Launch"});
  const view=renderSlot({component:LeadPicker},{lead:{...lead,candidates:[first,second,twin]},choose});
  const previous=picker();
  expect(previous.options[2]?.text).toContain(second.id);
  expect(previous.options[3]?.text).toContain(twin.id);
  view.rerender(<LeadPicker lead={lead} choose={choose}/>);
  fireEvent.change(picker(),{target:{value:twin.id}});
  const next=projectLeads([foreign],[],{revision:0,picks:[]},[]).get(foreign.projectId)!;
  view.rerender(<LeadPicker lead={{...next,saved:foreign.id}} choose={choose}/>);
  expect(picker().value).toBe(foreign.id);
  fireEvent.change(previous,{target:{value:""}});
  expect(choose).not.toHaveBeenCalled();
  view.rerender(<LeadPicker lead={next} choose={choose}/>);
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByText("Change")).toBeNull();
});

it("finds the saved orchestrator by its real name and keeps the overview destination separate",async()=>{
  const view=renderSlot({component:ProjectDirectory},{},{
    sidebarThreads:{status:"ready",threads,projects:[project("proj_a","Studio"),project("proj_b","Design")],sections:[]},
    rpc:{project_leads_get:()=>({...saved,replacements:[]})},
  });
  const open=await screen.findByRole("button",{name:"Open Studio · Project orchestrator (Launch)"});
  expect(screen.getByRole("button",{name:"View Studio threads"}).textContent).toBe("2 threads");
  expect(screen.getByRole("button",{name:"View Design threads"}).textContent).toBe("0 threads");
  expect(screen.getByRole("button",{name:"Open Design · Project orchestrator"}).textContent?.match(/Design/g)).toHaveLength(1);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"launch"}});
  expect(screen.queryByText("Design")).toBeNull();
  fireEvent.click(open);
  fireEvent.click(screen.getByRole("button",{name:"Open Studio overview"}));
  expect(view.inspection.navigateCalls).toMatchObject([
    {method:"toThread",threadId:second.id},{method:"toPluginPanel",path:"project",options:{subPath:"proj_a"}},
  ]);
});
