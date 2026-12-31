import { describe,expect,it,vi } from "vitest";
import { storageReview, classifyWorkingFile, formatSize } from "../lib/artifact-review";
import { readUsage, registerArtifactStorage } from "../lib/artifact-storage";
const id="thr_first";
const projectId="proj_a";
const sample={threadId:id,projectId,title:"Never share",hidden:false,archivedAt:null,sizeBytes:2291000,heldWorkspace:{path:"internal"}};
const report={hostId:"host_a",scannedAt:1723000190000,largestThreads:[sample],externalWorktrees:["private"]};
function setup(usage:unknown={hosts:[{hostId:report.hostId,report}]}){
  const list=vi.fn(async()=>[{id,projectId,visibility:"visible",archivedAt:null,deletedAt:null}]);
  const callRpc=vi.fn(async({input,method,outputSchema})=>{
    expect(input).toBeNull();
    if (method==="hosts") return outputSchema.parse(usage);
    if (method==="state") return outputSchema.parse({policy:{archiveAfterDays:null,coldStoreAfterDays:90,deleteAfterDays:null,deleteStorageOnArchive:false}});
    throw Error("Unexpected call");
  });
  const sdk={threads:{list},plugins:{callRpc}} as never;
  return {sdk,list,callRpc,read:(threadId?:string)=>readUsage(sdk,{threadId,archived:false},new AbortController().signal)};
}
describe("Artifact storage review",()=>{
  it("uses only cached measures in the requested scope, returning no path, title or unrelated identity",async()=>{
    const h=setup({hosts:[{hostId:report.hostId,report:{...report,largestThreads:[sample,
      {...sample,threadId:"thr_other"}, {...sample,threadId:"thr_hidden",hidden:true},
      {...sample,threadId:"thr_archived",archivedAt:2}]}}]});
    const result=await h.read(id);
    expect(result.sizes).toEqual([{threadId:id,projectId,hostId:"host_a",bytes:sample.sizeBytes,scannedAt:report.scannedAt}]);
    expect(result.policy?.coldStoreAfterDays).toBe(90);
    expect(JSON.stringify(result)).not.toMatch(/Never share|private|internal|other|hidden|archived/);
    expect(h.list.mock.calls[0]).toEqual([expect.objectContaining({threadIds:[id],archived:false,includeHidden:false})]);
    expect(h.callRpc.mock.calls.map(([a])=>a.method).sort()).toEqual(["hosts","state"]);
  });
  it("does not identify a thread after a project, visibility or lifecycle change",async()=>{
    for(const change of [{projectId:"other"},{visibility:"hidden"},{deletedAt:12},{archivedAt:8}]){
      const h=setup();
      h.list.mockResolvedValueOnce([{id,projectId,visibility:"visible",deletedAt:null,archivedAt:null,...change}] as never);
      expect((await h.read()).sizes).toEqual([]);
    }
    const other=setup({hosts:[{hostId:"other",report}]});
    expect((await other.read()).sizes).toEqual([]);
    expect(other.list).not.toHaveBeenCalled();
  });
  it("requires a local owner and has no retention writes, scans or blanket file enumeration",async()=>{
    const h=setup();
    const route=vi.fn();
    const caller=vi.fn(()=>({kind:"guest"}));
    registerArtifactStorage({sdk:h.sdk,http:{route,experimental_caller:caller}} as never);
    expect(route).toHaveBeenCalledExactlyOnceWith("GET","/artifact-storage",expect.any(Function),{auth:"local"});
    const handler=route.mock.calls[0]![2];
    const request=(s="")=>handler({req:{raw:new Request("http://local/artifact-storage"+s)}});
    expect((await request()).status).toBe(403);
    expect(h.callRpc).not.toHaveBeenCalled();
    caller.mockReturnValue({kind:"owner"});
    expect((await request("?threadId=bad")).status).toBe(400);
    expect((await request("?projectId=bad")).status).toBe(400);
    expect((await request("?projectId=proj_b&projectId=proj_a")).status).toBe(400);
    expect((await (await request("?projectId=proj_b")).json()).sizes).toEqual([]);
    expect(h.list).not.toHaveBeenCalled();
    expect((await (await request("?projectId=proj_a")).json()).sizes).toHaveLength(1);
    const ok=await request("?threadId="+id);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toContain("no-store");
    expect((await ok.json()).sizes).toHaveLength(1);
  });
  it("separates suggested outputs from scratch work and skips hidden and sensitive names",()=>{
    for(const name of ["report.pdf","exports/Time sheet.xlsx","delivery/new-cut.mp4","report.docx","board/example/simulator.html","report.HTM"])
      expect(classifyWorkingFile(name)).toBe("output");
    for(const name of ["tmp/test.pdf","build/logs.pdf","captures/home.png","node_modules/index.js","artifacts/preview.json","check.log","coverage/index.html"])
      expect(classifyWorkingFile(name)).toBe("work");
    for(const name of ["../bad",".hidden/key.txt","artifacts/weekly.html","credentials.json","secrets/export.pdf",
      "test.env","id_rsa","/run/file","key.p12","bad\\file","index.html","foo/\u202ereal.pdf"])
      expect(classifyWorkingFile(name)).toBeNull();
    expect(storageReview).toMatch(/read.only/i);
    expect(storageReview).toMatch(/do not delete/i);
    expect(formatSize(0)).toBe("0 B");
    expect(formatSize(1.25*1024**3)).toBe("1.25 GiB");
  });
});
