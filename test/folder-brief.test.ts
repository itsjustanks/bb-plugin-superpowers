import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakePluginHost, makeThreadResponse as thread } from "@get-bb/plugin-sdk/testing";
import { additions, BRIEF_LIMIT, FOLDER_BRIEF_PATH, wholeProjects } from "../lib/folder-brief";
import { registerFolderBriefs } from "../lib/folder-brief-store";
import { registerThreadContext } from "../lib/thread-context-store";
import { CONTEXT_PATH } from "../lib/thread-context";
import { customEntry, emptyRule, type FolderRule, type FolderLayout } from "../lib/folders";

const dispose:(() => Promise<unknown>)[] = [];
afterEach(async () => { for (const close of dispose.splice(0)) await close(); });
const chat = {threadId:"thr_demo",projectId:"proj_design"};
const other = {threadId:"thr_other",projectId:"proj_brand"};
const manual = [chat.threadId, "thr_hidden", "thr_closed"];
const folder = (rule:Partial<FolderRule>={}, id="shots") => ({...customEntry("Do not inject my title","Folder",rule),id});
const layout = (...entries:ReturnType<typeof folder>[]):FolderLayout => ({version:1,entries});
const initial = layout(folder({chats:manual}));
const save = {action:"save",folderId:"shots",expected:null,layoutRevision:1,text:"Use a soft grain.",enabled:true,projects:[]};
async function suite(start=initial, previous?:unknown) {
  const list = vi.fn(async () => [thread({id:chat.threadId,projectId:chat.projectId}),
    thread({id:other.threadId,projectId:other.projectId}),
    thread({id:"thr_hidden",projectId:chat.projectId,visibility:"hidden"}),
    thread({id:"thr_closed",projectId:chat.projectId,archivedAt:4})]);
  const {bb,harness:h}=createFakePluginHost({pluginId:"superpowers",sdk:{threads:{list}} as never});
  dispose.push(() => h.dispose());
  const key = "folder-brief:shots";
  const kv = bb.storage.kv;
  if (previous) await kv.set(key,previous as never);
  const store = registerFolderBriefs(bb,async () => ({layout:start,revision:1}));
  await Promise.all([store.ready,registerThreadContext(bb,store.instructions)]);
  const post = (params:Record<string,unknown>,owner=true,path=FOLDER_BRIEF_PATH) => h.fetchHttp("POST",path,{
    experimental_caller:owner ? {kind:"owner",serverHostId:null} : {kind:"other"},
    headers:{"Content-Type":"application/json"},body:JSON.stringify(params),
  });
  return {store,list,post,kv,stored:()=>kv.get(key),emit:h.registrations.instructionProvider!};
}

describe("Shared folder briefs", () => {
  it("uses the single BB instruction hook and only combines approved, bounded notes for the same project", async () => {
    const s=await suite();
    expect(s.emit(chat)).toBeNull();
    expect(s.list).not.toHaveBeenCalled();
    expect((await s.post({...save,enabled:false})).status).toBe(200);
    expect(s.emit(chat)).toBeNull();
    const {revision}=await (await s.post({action:"read",folderId:"shots"})).json();
    const response = await s.post({...save,expected:revision});
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect((await response.json()).members).toEqual([chat.threadId]);
    expect(s.emit(chat)).toContain(save.text);
    expect(s.emit(chat)).not.toContain("Do not inject");
    expect(s.emit(other)).toBeNull();
    expect(s.emit({...chat,projectId:other.projectId})).toBeNull();
    expect(s.emit({...chat,threadId:"thr_hidden"})).toBeNull();
    expect(s.emit({...chat,threadId:"thr_closed"})).toBeNull();
    expect(s.list).toHaveBeenCalledTimes(1);
    const answer = await s.post({...chat,action:"save",expected:null,doing:"Crop square.",avoid:"",enabled:true},true,CONTEXT_PATH);
    expect(answer.status).toBe(200);
    expect(s.emit(chat)).toContain("Crop square.");
    expect(s.emit(chat)).toContain(save.text);
    const fresh=await suite(initial,await s.stored());
    expect(fresh.emit(chat)).toContain(save.text);
    expect(fresh.list).not.toHaveBeenCalled();
  });
  it("refuses non-owner reads/writes, credential-shaped text, stale layouts, excess text and stale saves", async () => {
    const s=await suite();
    for (const cmd of [save,{action:"read",folderId:"shots"}]) expect((await s.post(cmd,false)).status).toBe(403);
    for (const text of ["secret=examplevalue","a".repeat(401),"   "]) expect((await s.post({...save,text})).status).toBe(400);
    expect((await s.post({...save,layoutRevision:0})).status).toBe(409);
    expect((await s.post({...save,projects:[chat.projectId]})).status).toBe(409);
    const {revision}=await (await s.post(save)).json();
    expect((await s.post({...save, text:"stale"})).status).toBe(409);
    expect((await s.post({action:"clear",folderId:"shots",expected:revision})).status).toBe(200);
    expect(s.emit(chat)).toBeNull();
    expect(await s.stored()).toBeUndefined();
  });
  it("requires an owner confirmation for a newly filed chat, immediately stops after removal, and never broadens via a layout RPC",async () => {
    const s=await suite();
    const {revision}=await (await s.post(save)).json();
    const next=layout(folder({chats:[other.threadId]}));
    s.store.changed({layout:next,revision:2});
    expect(s.emit(chat)).toBeNull();
    expect(s.emit(other)).toBeNull();
    expect(additions(initial,next)).toEqual([{folderId:"shots",threadIds:[other.threadId]}]);
    expect(additions(null,next)).toEqual([]);
    expect(additions(next,next)).toEqual([]);
    const cmd={action:"add",expected:s.store.sharing().shots,folderId:"shots",layoutRevision:2,threadIds:[other.threadId]};
    expect((await s.post({...cmd,expected:revision})).status).toBe(409);
    expect((await s.post(cmd,false)).status).toBe(403);
    expect((await s.post({...cmd,threadIds:[chat.threadId]})).status).toBe(409);
    expect((await s.post(cmd)).status).toBe(204);
    expect(s.emit(other)).toContain(save.text);
    s.store.changed({layout:{...next,entries:[{...next.entries[0]!,hidden:true}]},revision:3});
    expect(s.emit(other)).toBeNull();
    s.store.changed({layout:null,revision:4});
    s.store.changed({layout:next,revision:5});
    expect(s.emit(other)).toBeNull();
    expect((await (await s.post({action:"read",folderId:"shots"})).json()).text).toBe("");
  });
  it("restoring layout history cannot bring a revoked chat or project back, including at restart",async () => {
    const projects=[other.projectId];
    const mixed=layout(folder({chats:[chat.threadId],projects}));
    const s=await suite(mixed);
    const {revision}=await (await s.post({...save,projects})).json();
    expect(s.emit(chat)).toContain(save.text);
    expect(s.emit(other)).toContain(save.text);
    s.store.changed({revision:2,layout:layout(folder({chats:[]}))});
    s.store.changed({revision:3,layout:mixed});
    const read=await (await s.post({action:"read",folderId:"shots"})).json();
    expect(read).toMatchObject({members:[],projects:[],text:save.text});
    expect(read.revision).not.toBe(revision);
    for(const host of [s,await suite(mixed,await s.stored())]) {
      expect(host.emit(chat)).toBeNull();
      expect(host.emit(other)).toBeNull();
    }
  });
  it("rolls back a brief if the folder changes during the write",async () => {
    const s=await suite();
    const original=s.kv.set.bind(s.kv);
    vi.spyOn(s.kv,"set").mockImplementationOnce(async (key,value) => {
      await original(key,value);
      s.store.changed({revision:2,layout:layout(folder({chats:[other.threadId]}))});
    });
    expect((await s.post(save)).status).toBe(409);
    expect(s.emit(chat)).toBeNull();
    expect(s.emit(other)).toBeNull();
    expect(await s.stored()).toBeUndefined();
  });
  it("permits explicitly approved whole projects, honors exclusions and rejects dynamic filters",async () => {
    for (const rule of [{text:"chat"}, {excludeRead:true}, {sections:["section"]}, {statuses:["working"] as const},
      {providers:["agent"]}, {since:"today"}, {excludeProjects:["abc"]}, {waitingMinutes:10}])
      expect(wholeProjects({...emptyRule(), projects:[chat.projectId],...rule} as FolderRule)).toEqual([]);
    const projects=[chat.projectId];
    const s=await suite(layout(folder({projects,excludeChats:[chat.threadId]})));
    expect((await s.post({...save,projects})).status).toBe(200);
    expect(s.emit(chat)).toBeNull();
    const future={...chat,threadId:"thr_future"};
    expect(s.emit(future)).toContain(save.text);
    expect(s.emit(other)).toBeNull();
    s.store.changed({layout:layout(folder({projects:[...projects,other.projectId],text:"dynamic"})),revision:2});
    expect(s.emit(future)).toBeNull();
    expect(s.emit(other)).toBeNull();
  });
  it("deduplicates repeats, and bounds the total even with many memberships",async () => {
    const rows=Array.from({length:7},(_,i)=>folder({chats:[chat.threadId]},"entry"+i));
    const s=await suite(layout(...rows));
    for (const [i,entry] of rows.entries()) {
      expect((await s.post({...save,folderId:entry.id,text:"Note "+Math.max(1,i)})).status).toBe(200);
    }
    expect(s.emit(chat)?.match(/Note /g)).toHaveLength(BRIEF_LIMIT);
    expect(s.emit(chat)?.match(/Note 1/g)).toHaveLength(1);
  });
});
