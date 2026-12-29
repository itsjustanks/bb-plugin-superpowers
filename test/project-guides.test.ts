import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import type { Checkout } from "../lib/project-context";
import { registerProjectGuides } from "../lib/project-guide-store";
import { PROJECT_GUIDES, previewTarget } from "../lib/project-guides";
import { blocks, display, formatSpan, fromTextarea, patch, replaceSpan, splitBlock, validLink } from "../lib/guide-markdown";

const source={projectId:"proj_a",environmentId:"env_edit",hostId:"host_work",root:"/workspace/example",branch:"main"};
const revision="a".repeat(64);
const mainSource={...source,environmentId:null,branch:null};
const save={source,file:"README.md",action:"save",text:"New",revision,binding:"0".repeat(64)};
const cleanup:Array<()=>unknown>=[];
afterEach(async()=>{for(const dispose of cleanup.splice(0))await dispose();});

function setup(){
  const env={...source,id:source.environmentId,path:source.root,branchName:source.branch as string|null,
    status:"ready",hostLifecycle:"active",lifecycle:{phase:"active"},isGitRepo:true,isWorktree:false};
  const get=vi.fn(async()=>({...env}));
  const list=vi.fn(async()=>[{...env}]);
  const git={branch:"main",head:"1".repeat(40)};
  const callRpc=vi.fn(async()=>({outcome:"available",workspace:{
    checkout:{kind:"branch",branchName:git.branch,headSha:git.head},branch:{currentBranch:git.branch},
  }}));
  const pathsExist=vi.fn(async()=>({existence:{[source.root+"/.git"]:false}}));
  const project={id:source.projectId,kind:"standard",sources:[{...source,path:source.root,isDefault:true}]};
  const write=vi.fn(async()=>({outcome:"written",sha256:"b".repeat(64)}));
  const read=vi.fn(async()=>({content:"Old",contentEncoding:"utf8",path:source.root+"/README.md",sizeBytes:3,sha256:revision}));
  const {bb,harness}=createFakePluginHost({pluginId:"superpowers",sdk:{
    projects:{get:async()=>project},environments:{get,list},files:{write,read},plugins:{callRpc},hosts:{pathsExist},
  } as never});
  cleanup.push(()=>harness.lifecycle.dispose());
  registerProjectGuides(bb);
  const post=(body:unknown,owner=true)=>harness.behavior.fetchHttp("POST",PROJECT_GUIDES,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"machine",hostId:"host_foreign"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  async function open(selected:Checkout=source,missing=false){
    if(missing)read.mockRejectedValueOnce(Error("missing"));
    const response=await post({action:"open",source:selected,file:save.file});
    expect(response.status).toBe(200);
    const {binding,revision}=await response.json();
    return {...save,source:selected,binding,revision};
  }
  return {post,get,write,read,git,list,callRpc,env,pathsExist,open};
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
  const {post,write,read,open}=setup();
  for(const change of [{hostId:"other"},{projectId:"proj_b"},{branch:"other"},{root:"/different"}]){
    expect((await post({...save,source:{...source,...change}})).status).toBe(409);
  }
  expect(write).not.toHaveBeenCalled();
  const opened=await post({source,action:"open",file:save.file});
  expect(opened.headers.get("cache-control")).toBe("no-store");
  const doc=await opened.json();
  expect(doc).toMatchObject({source,revision,text:"Old",file:save.file,editable:true,branch:"main"});
  const edit={...save,binding:doc.binding};
  expect(read).toHaveBeenCalledTimes(1);
  for(const spoof of [{revision:null},{revision:"c".repeat(64)},{file:"AGENTS.md"},{source:mainSource}])
    expect((await post({...edit,...spoof})).status).toBe(409);
  expect(write).not.toHaveBeenCalled();
  for(const request of [edit,await open(source,true)]){
    const expectedSha256=request.revision;
    expect((await post(request)).status).toBe(200);
    expect(write).toHaveBeenLastCalledWith(expect.objectContaining({expectedSha256,hostId:source.hostId,
      path:source.root+"/README.md",rootPath:source.root,createParents:false,content:save.text}));
  }
  write.mockResolvedValueOnce({outcome:"conflict",sha256:revision});
  expect((await post(edit)).status).toBe(409);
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
  expect(await (await post(input)).json()).toMatchObject({...input,revision:null,text:null,editable:true});
  expect((await post({...input,source:{...source,branch:"elsewhere"}})).status).toBe(409);
  expect(read).toHaveBeenCalledTimes(1);
});

for(const origin of [mainSource,source]){
  const label=origin.environmentId?"environment":"project source";
  for(const missing of [false,true]){
    const file=missing?"missing":"unchanged";
    it("blocks a branch switch at the same commit before saving the "+file+" guide in the "+label,async()=>{
      const {open,post,git,write,callRpc,list}=setup();
      const request=await open(origin,missing);
      expect(request.binding).toMatch(/^[a-f0-9]{64}$/);
      expect(request.revision).toBe(missing?null:revision);
      expect(callRpc).toHaveBeenCalledWith(expect.objectContaining({
        pluginId:"bb--git",method:"workspaceStatus",input:{environmentId:source.environmentId},
      }));
      if(!origin.environmentId)expect(list).toHaveBeenCalledWith(expect.objectContaining({
        projectId:source.projectId,hostId:source.hostId,path:source.root,status:"ready",limit:2,
      }));
      git.branch="another";
      expect((await post(request)).status).toBe(409);
      expect(write).not.toHaveBeenCalled();
    });

    it("reports an ambiguous "+file+" guide write after a branch switch in the "+label,async()=>{
      const {open,post,git,write}=setup();
      const request=await open(origin,missing);
      write.mockImplementationOnce(async()=>{
        git.branch="another";
        return {outcome:"written",sha256:"b".repeat(64)};
      });
      expect((await post(request)).status).toBe(502);
      expect(write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({expectedSha256:missing?null:revision}));
    });
  }

  it("supports a confirmed ordinary directory in the "+label+" until it becomes a repository",async()=>{
    const {env,pathsExist,open,post,write,callRpc}=setup();
    env.isGitRepo=false;
    env.branchName=null;
    const request=await open(origin.environmentId?{...origin,branch:null}:origin);
    expect((await post(request)).status).toBe(200);
    expect(callRpc).not.toHaveBeenCalled();
    pathsExist.mockResolvedValue({existence:{[source.root+"/.git"]:true}});
    expect((await post(request)).status).toBe(409);
    expect(write).toHaveBeenCalledTimes(1);
  });
}

it("leaves unverified project sources readable and never upgrades a read to a write",async()=>{
  const {post,list,callRpc,env,write}=setup();
  const input={source:mainSource,file:save.file,action:"open"};
  for(const matches of [[],[env,env],[{...env,path:"/other"}],[{...env,projectId:"proj_other"}]]){
    list.mockResolvedValueOnce(matches);
    expect(await (await post(input)).json()).toMatchObject({editable:false,text:"Old",binding:null});
  }
  expect(callRpc).not.toHaveBeenCalled();
  callRpc.mockRejectedValue(Error("disabled"));
  expect(await (await post(input)).json()).toMatchObject({editable:false,text:"Old",binding:null});
  expect((await post({...save,source:mainSource})).status).toBe(409);
  expect(write).not.toHaveBeenCalled();
});

it("rejects a branch switch during open, a changed tip before saving and lost post-write verification",async()=>{
  const {post,read,git,open,write,callRpc}=setup();
  read.mockImplementationOnce(async()=>{
    git.branch="new";
    return {content:"Old",contentEncoding:"utf8",path:source.root+"/README.md",sizeBytes:3,sha256:revision};
  });
  expect((await post({source:mainSource,file:save.file,action:"open"})).status).toBe(409);
  const request=await open(mainSource);
  git.head="2".repeat(40);
  expect((await post(request)).status).toBe(409);
  const fresh=await open(mainSource);
  write.mockImplementationOnce(async()=>{
    callRpc.mockRejectedValueOnce(Error("offline"));
    return {outcome:"written",sha256:"b".repeat(64)};
  });
  expect((await post(fresh)).status).toBe(502);
  expect(write).toHaveBeenCalledTimes(1);
});

it("shows BB workspace instructions only on an owner read and never issues a write binding",async()=>{
  const {post,read,write}=setup();
  const file=".bb/AGENTS.md",path=source.root+"/"+file;
  expect((await post({action:"open",source,file},false)).status).toBe(403);
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce({path,content:"Old",contentEncoding:"utf8",sizeBytes:3,sha256:revision});
  const response=await post({action:"open",source,file});
  expect(await response.json()).toMatchObject({file,revision,text:"Old",binding:null,editable:false});
  expect(read).toHaveBeenCalledWith(expect.objectContaining({rootPath:source.root,path,hostId:source.hostId}));
  expect((await post({...save,file})).status).toBe(400);
  expect((await post({...save,file,revision:null})).status).toBe(400);
  expect((await post({action:"open",source,file:".bb/../AGENTS.md"})).status).toBe(400);
  expect(write).not.toHaveBeenCalled();
});

it.each(["DESIGN.md","SECURITY.md"])("binds %s to its root and prevents cross-guide writes",async file=>{
  const {post,read,write}=setup();
  const path=source.root+"/"+file;
  read.mockResolvedValue({content:"Old",contentEncoding:"utf8",path,sizeBytes:3,sha256:revision});
  for(const other of ["docs/"+file,file.toLowerCase(),".bb/"+file,"../"+file]){
    expect((await post({...save,file:other})).status).toBe(400);
  }
  const opened=await post({source,action:"open",file});
  const doc=await opened.json();
  expect(doc).toMatchObject({file,source,revision,editable:true,text:"Old"});
  expect((await post({...save,binding:doc.binding})).status).toBe(409);
  expect(write).not.toHaveBeenCalled();
  expect((await post({...save,file,binding:doc.binding})).status).toBe(200);
  expect(write).toHaveBeenCalledWith(expect.objectContaining({path,rootPath:source.root,expectedSha256:revision}));
});
