import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, it, vi } from "vitest";
import { FILE_BYTES, FILE_COUNT, LIBRARY_BYTES, PROJECT_KNOWLEDGE, knowledgeIndex, usedBytes } from "../lib/project-knowledge";
import { registerProjectKnowledge } from "../lib/project-knowledge-store";

const projectId="proj_paper",other="proj_clay";
const list={projectId,action:"list"};
const upload={projectId,action:"upload",name:"Sizes.md",text:"Linen · 23 cm 📐"};
const target={projectId,id:"a".repeat(32),digest:"b".repeat(64)};
const cleanup:Array<()=>unknown>=[];
afterEach(async()=>{for(const end of cleanup.splice(0))await end();});

function setup(){
  const get=vi.fn(async({projectId:id}:{projectId:string})=>({id}));
  const {bb,harness}=createFakePluginHost({pluginId:"superpowers",sdk:{projects:{get} as never}});
  cleanup.push(()=>harness.dispose());
  const database=vi.spyOn(bb.storage,"database");
  registerProjectKnowledge(bb);
  const post=(body:unknown,owner=true)=>harness.fetchHttp("POST",PROJECT_KNOWLEDGE,{
    experimental_caller:owner?{kind:"owner",serverHostId:null}:{kind:"machine",hostId:"host_guest"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  async function index(cmd:unknown=list){
    const response=await post(cmd);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    return knowledgeIndex.parse(await response.json()).files;
  }
  return {post,index,get,database};
}

it("requires the owner and current project before opening storage for any operation",async()=>{
  const {get,post,database}=setup();
  for(const cmd of [list,upload,{...target,action:"read"},{...target,action:"remove",confirm:true}]){
    expect((await post(cmd,false)).status).toBe(403);
  }
  expect(get).not.toHaveBeenCalled();
  get.mockResolvedValueOnce({id:other}).mockRejectedValueOnce(Error("unavailable"));
  expect((await post(upload)).status).toBe(404);
  const failed=await post(list);
  expect(failed.status).toBe(503);
  expect(await failed.text()).toBe("");
  expect(database).not.toHaveBeenCalled();
});

it("rejects path-like and sensitive names, binary, malformed and oversized payloads before lookup",async()=>{
  const {post,get}=setup();
  for(const name of ["../x.md","docs/a.txt","C:\\path.txt",".env.md","app.env.local.json","credentials.json",
    "Secrets.txt","api-key.csv","a\u202eb.txt","a\nb.md","a.html","data.pdf","a.txt.exe","x".repeat(130)+".txt"]){
    expect((await post({...upload,name})).status,name).toBe(400);
  }
  for(const text of [""," \n","a\0b","a\x1bb","\ud800","a\u2067b","password=placeholder",
    "é".repeat(FILE_BYTES/2+1),"x".repeat(3*FILE_BYTES)]){
    expect((await post({...upload,text})).status).toBe(400);
  }
  for(const cmd of [{...list,projectId:"../"},{...upload,bytes:0},{...target,action:"remove"},
    {...target,action:"remove",confirm:false},{...target,action:"read",threadId:"thr_elsewhere"}])
    expect((await post(cmd)).status).toBe(400);
  expect(get).not.toHaveBeenCalled();
});

it("returns only metadata until read, and requires a matching project, id and digest for read and removal",async()=>{
  const {index,post}=setup();
  const [file]=await index(upload);
  expect(file).toEqual({id:expect.stringMatching(/^[a-f0-9]{32}$/),digest:expect.stringMatching(/^[a-f0-9]{64}$/),
    name:upload.name,bytes:Buffer.byteLength(upload.text)});
  expect(await index()).toEqual([file]);
  expect(await index({...list,projectId:other})).toEqual([]);
  const [copy]=await index({...upload,projectId:other});
  expect(copy!.digest).toBe(file!.digest);
  expect(copy!.id).not.toBe(file!.id);
  const key={projectId,id:file!.id,digest:file!.digest};
  const read={...key,action:"read"},remove={...key,action:"remove",confirm:true};
  for(const changes of [{projectId:other},{digest:target.digest},{id:copy!.id}]){
    for(const cmd of [read,remove])expect((await post({...cmd,...changes})).status).toBe(404);
  }
  const response=await post(read);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({...file,projectId,text:upload.text});
  expect(await index(remove)).toEqual([]);
  expect((await post(read)).status).toBe(404);
  const [replacement]=await index(upload);
  expect(replacement!.id).not.toBe(file!.id);
  expect((await post(remove)).status).toBe(404);
  expect(await index()).toEqual([replacement]);
  expect(await index({...list,projectId:other})).toEqual([copy]);
});

it("deduplicates concurrent uploads by content and refuses case or Unicode name collisions",async()=>{
  const {index,post}=setup();
  const [a,b]=await Promise.all([post(upload),post({...upload,name:"Copy.txt"})]);
  expect([a.status,b.status].sort()).toEqual([200,409]);
  const [file]=await index();
  expect((await post({...upload,name:file!.name.toUpperCase(),text:"Different"})).status).toBe(409);
  await index({...upload,name:"Café.mdx",text:"Start"});
  expect((await post({...upload,name:"Cafe\u0301.mdx",text:"Finish"})).status).toBe(409);
  expect(await index()).toEqual([expect.objectContaining({name:"Café.mdx"}),file]);
});

it("enforces byte and count caps per project without evicting files",async()=>{
  const {post,index}=setup();
  for(let i=0;i<LIBRARY_BYTES/FILE_BYTES;i++){
    await index({...upload,name:i+".csv",text:String(i)+"\t".repeat(FILE_BYTES-1)});
  }
  const full=await index();
  expect(usedBytes(full)).toBe(LIBRARY_BYTES);
  expect((await post(upload)).status).toBe(413);
  expect(await index()).toEqual(full);
  for(let i=0;i<FILE_COUNT;i++)await index({...upload,projectId:other,name:i+".json",text:String(i)});
  expect((await post({...upload,projectId:other})).status).toBe(413);
  expect(await index({...list,projectId:other})).toHaveLength(FILE_COUNT);
});
