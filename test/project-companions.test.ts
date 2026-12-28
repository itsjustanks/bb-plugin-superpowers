import { expect, it, vi } from "vitest";
import { reviewCompanion,confirmCompanion } from "../lib/project-companions";
type Plugins=Parameters<typeof reviewCompanion>[0];

const installed={id:"tasks",version:"0.1.2",enabled:false,status:"disabled",source:"builtin:tasks",isOrphanedBuiltin:false};
function setup(list:typeof installed[]=[installed]) {
  let rows=list;
  const start=()=>{rows=[{...installed,enabled:true,status:"running"}];};
  const enable=vi.fn(async()=>start());
  const install=vi.fn(async()=>start());
  const inventory=vi.fn(async()=>({plugins:rows}));
  const safe=vi.fn(async()=>({enabled:false}));
  const plugins={list:inventory,experimental_getSafeMode:safe,enable,install} as unknown as Plugins;
  const ctl=new AbortController();
  return {plugins,ctl,review:()=>reviewCompanion(plugins,"tasks"),inventory,enable,install,safe,start};
}
it("requires review and confirmation and rechecks the source of an existing BB plugin",async()=>{
  const {plugins,ctl,review,enable,install,inventory}=setup();
  const plan=await review();
  expect(plan.state).toBe("enable");
  expect(enable).not.toHaveBeenCalled();
  const reply=await confirmCompanion(plugins,plan,ctl.signal);
  expect(enable).toHaveBeenCalledExactlyOnceWith({pluginId:"tasks"});
  expect(install).not.toHaveBeenCalled();
  expect(inventory).toHaveBeenCalledTimes(3);
  expect(reply?.state).toBe("running");
});
it("installs only the exact BB builtin the user reviewed and never chains an enable",async()=>{
  const {plugins,ctl,review,enable,install}=setup([]);
  const plan=await review();
  expect(plan.state).toBe("install");
  expect(install).not.toHaveBeenCalled();
  expect((await confirmCompanion(plugins,plan,ctl.signal))?.state).toBe("running");
  expect(install).toHaveBeenCalledExactlyOnceWith({source:"builtin:tasks"});
  expect(enable).not.toHaveBeenCalled();
});
it.each(["untrusted","orphan","disabled","duplicate","active","changed","cancel","safe","missing"])(
 "declines %s changes after review",async(kind)=>{
  const {plugins,ctl,review,enable,install,inventory,safe,start}=setup();
  const plan=await review();
  if(kind==="safe")safe.mockResolvedValue({enabled:true});
  if(kind==="cancel")ctl.abort();
  if(kind==="active")start();
  if(kind==="changed")inventory.mockResolvedValue({plugins:[{...installed,version:"0.1.3"}]});
  if(kind==="duplicate")inventory.mockResolvedValue({plugins:[installed,installed]});
  if(kind==="untrusted")inventory.mockResolvedValue({plugins:[{...installed,source:"path:test"}]});
  if(kind==="orphan")inventory.mockResolvedValue({plugins:[{...installed,isOrphanedBuiltin:true}]});
  if(kind==="disabled")inventory.mockResolvedValue({plugins:[{...installed,status:"error"}]});
  if(kind==="missing")inventory.mockResolvedValue({plugins:[]});
  expect(await confirmCompanion(plugins,plan,ctl.signal)).toBeUndefined();
  expect(enable).not.toHaveBeenCalled();
  expect(install).not.toHaveBeenCalled();
});
it("handles a lost reply and concurrent confirmation with one write",async()=>{
  const {plugins,ctl,review,enable,start}=setup();
  const plan=await review();
  enable.mockImplementationOnce(async()=>{start();throw Error();});
  const run=()=>confirmCompanion(plugins,plan,ctl.signal);
  const result=await Promise.all([run(),run()]);
  expect(result.map(p=>p?.state)).toEqual(["running",undefined]);
  expect(enable).toHaveBeenCalledOnce();
});
