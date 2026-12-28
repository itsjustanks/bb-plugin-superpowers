import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { registerProjectGuides } from "../lib/project-guide-store";
import { PROJECT_GUIDES, previewTarget } from "../lib/project-guides";
import { blocks, display, formatSpan, fromTextarea, patch, replaceSpan, splitBlock, validLink } from "../lib/guide-markdown";

const source={projectId:"proj_a",environmentId:"env_edit",hostId:"host_work",root:"/workspace/example",branch:"main"};
const revision="a".repeat(64);
const save={source,file:"README.md",action:"save",text:"New",revision};
const cleanup:Array<()=>unknown>=[];
afterEach(async()=>{for(const dispose of cleanup.splice(0))await dispose();});

function setup(){
  const get=vi.fn(async()=>({...source,id:source.environmentId,path:source.root,branchName:source.branch,
    status:"ready",hostLifecycle:"active",lifecycle:{phase:"active"}}));
  const write=vi.fn(async()=>({outcome:"written",sha256:"b".repeat(64)}));
  const read=vi.fn(async()=>({content:"Old",contentEncoding:"utf8",path:source.root+"/README.md",sizeBytes:3,sha256:revision}));
  const {bb,harness}=createFakePluginHost({pluginId:"superpowers",sdk:{environments:{get},files:{write,read}} as never});
  cleanup.push(()=>harness.lifecycle.dispose());
  registerProjectGuides(bb);
  const post=(body:unknown,owner=true)=>harness.behavior.fetchHttp("POST",PROJECT_GUIDES,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"machine",hostId:"host_foreign"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  return {post,get,write,read};
}

it("checks the owner and rejects unexpected paths and fields before any host calls",async()=>{
  const {get,post}=setup();
  for(const body of [save,{source,action:"list",folder:"",query:""},{source,action:"open",file:save.file},
    {source,action:"preview",path:"notes.txt"}])expect((await post(body,false)).status).toBe(403);
  for(const body of [{...save,file:"other.md"},{...save,revision:""},{...save,editable:true},{...save,text:" "},
    {source,action:"list",folder:"../outside",query:""},{source,action:"preview",path:".env.local"}])
    expect((await post(body)).status).toBe(400);
  expect(get).not.toHaveBeenCalled();
});

it("binds reads and saves to the checked checkout, file and digest including create-only",async()=>{
  const {post,write,read}=setup();
  for(const change of [{hostId:"other"},{projectId:"proj_b"},{branch:"other"},{root:"/different"}]){
    expect((await post({...save,source:{...source,...change}})).status).toBe(409);
  }
  expect(write).not.toHaveBeenCalled();
  const opened=await post({source,action:"open",file:save.file});
  expect(opened.headers.get("cache-control")).toBe("no-store");
  expect(await opened.json()).toMatchObject({source,revision,text:"Old",file:save.file});
  expect(read).toHaveBeenCalledTimes(1);
  for(const expectedSha256 of [revision,null]){
    expect((await post({...save,revision:expectedSha256})).status).toBe(200);
    expect(write).toHaveBeenLastCalledWith(expect.objectContaining({expectedSha256,hostId:source.hostId,
      path:source.root+"/README.md",rootPath:source.root,createParents:false,content:save.text}));
  }
  write.mockResolvedValueOnce({outcome:"conflict",sha256:revision});
  expect((await post(save)).status).toBe(409);
  expect(write).toHaveBeenCalledTimes(3);
});

it("resolves native preview targets without giving extra folders or sensitive paths a route",()=>{
  expect(previewTarget(source,"src/docs.txt")).toEqual({kind:"workspace",environmentId:source.environmentId,path:"src/docs.txt"});
  expect(previewTarget({...source,environmentId:null,root:"D:\\project"},"src/file")).toEqual({
    kind:"host",hostId:source.hostId,path:"D:\\project\\src\\file",
  });
  for(const path of ["../secret","/.env","src/.git/config","src/file:stream","src/.env.prod","src/.git /file"])
    expect(()=>previewTarget(source,path)).toThrow();
});

it("patches only the visual selection, preserving BOM, mixed endings, whitespace and complex Markdown",()=>{
  const text="\ufeff---\r\nname: Sample\n---\n# Title  \r\n\r\n+ __one__ and *two*\n~~~html\r\n# literal\r\n~~~\n|a|b|";
  const rows=blocks(text)!;
  expect(rows.map(row=>row.kind)).toEqual(["source","h1","paragraph","bullet","source"]);
  const row=rows[3]!;
  expect(display(row)).toBe("one and two");
  expect(patch(text,row,replaceSpan(row,{from:1,to:3},"ld"))).toBe(text.replace("one","old"));
  expect(fromTextarea(text,text.replace(/\r\n/g,"\n").replace("Title","New"))).toBe(text.replace("Title","New"));
  expect(fromTextarea(text,text.replace(/\r\n/g,"\n"))).toBe(text);
  expect(blocks("a\n".repeat(700))).toBeNull();
});

it("formats simple text and retains literal source for unsafe links and complex blocks",()=>{
  const row=blocks("2. Read docs")![0]!;
  const span={from:5,to:9};
  for(const [kind,expected] of [["bold","**docs**"],["italic","*docs*"],["code","`docs`"],["link","[docs](./notes.md)"]] as const){
    const raw=formatSpan(row,span,kind,kind==="link"?"./notes.md":undefined);
    expect(raw).toBe("2. Read "+expected);
    expect(display(blocks(raw!)![0]!)).toBe("Read docs");
    expect(formatSpan(blocks(raw!)![0]!,span,kind)).toBe(row.raw);
  }
  expect(splitBlock(row,{from:5,to:5},"\r\n")).toBe("2. Read \r\n3. docs");
  for(const url of ["javascript:alert","//example.invalid","data:text/html,abc","https://a\nb","a)b"])
    expect(validLink(url)).toBe(false);
  expect(blocks("<script>alert(1)</script>")![0]?.kind).toBe("source");
});

it("retains style at the start of a replacement and appends spaces outside the marker",()=>{
  const row=blocks("Read **more**")![0]!;
  expect(replaceSpan(row,{from:5,to:9},"this")).toBe("Read **this**");
  expect(replaceSpan(row,{from:9,to:9}," ")).toBe("Read **more** ");
  expect(replaceSpan(row,{from:3,to:7},"-")).toBe("Rea-**re**");
});

it("distinguishes an unreadable file in the same checkout from a stale checkout",async()=>{
  const {post,read}=setup();
  const input={action:"open",source,file:save.file};
  read.mockRejectedValueOnce(Error("unavailable"));
  expect(await (await post(input)).json()).toMatchObject({...input,unreadable:true});
  expect((await post({...input,source:{...source,branch:"elsewhere"}})).status).toBe(409);
  expect(read).toHaveBeenCalledTimes(1);
});
