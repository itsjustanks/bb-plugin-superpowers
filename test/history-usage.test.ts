import { expect,it,vi } from "vitest";
import { registerHistoryUsage } from "../lib/history-usage-server";
const id="thr_review";
const request={threadId:id,projectId:"proj_one",archived:false,after:0,through:null};
const visible={id,projectId:"proj_one",visibility:"visible",deletedAt:null,archivedAt:null};
const event=(seq:number)=>({seq,threadId:id,data:{item:{type:"commandExecution",text:"Private 🚲"}}});
function setup(){
  const route=vi.fn();
  const list=vi.fn(async()=>[visible]);
  const events=vi.fn(async({afterSeq,order}:{afterSeq:number;order:string})=>order==="desc"?[event(7)]:[event(3),event(7),event(11)].filter(e=>e.seq>afterSeq));
  const caller=vi.fn(()=>({kind:"owner"}));
  registerHistoryUsage({http:{route,experimental_caller:caller},sdk:{threads:{list,events:{list:events}}}} as never);
  const call=(input:unknown=request):Promise<Response>=>route.mock.calls[0]![2]({req:{raw:new Request("http://localhost/storage/history",{method:"POST",body:JSON.stringify(input)})}});
  return {call,list,events,caller};
}
it("counts only the frozen range in UTF-8 and returns no event contents", async()=>{
  const h=setup();
  const result=await h.call();
  expect(result.headers.get("cache-control")).toBe("no-store");
  const bytes=2*new TextEncoder().encode(JSON.stringify(event(1).data)).length;
  expect(await result.json()).toEqual({...request,through:7,cursor:7,bytes,commandBytes:bytes,events:2});
  expect(h.list).toHaveBeenCalledTimes(2);
});
it("denies other callers, malformed requests, foreign chats and late visibility loss",async()=>{
  const h=setup();
  h.caller.mockReturnValueOnce({kind:"guest"});
  expect((await h.call()).status).toBe(403);
  expect((await h.call({...request,after:3})).status).toBe(400);
  expect((await h.call({...request,projectId:"proj_other"})).status).toBe(404);
  expect(h.events).not.toHaveBeenCalled();
  h.list.mockResolvedValueOnce([visible]).mockResolvedValueOnce([]);
  expect((await h.call()).status).toBe(404);
});
it("refuses foreign and non-advancing pages",async()=>{
  const h=setup();
  h.events.mockResolvedValueOnce([{...event(4),threadId:"thr_foreign"}]);
  expect((await h.call({...request,through:7})).status).toBe(503);
  h.events.mockResolvedValueOnce([event(3)]);
  expect((await h.call({...request,after:3,through:7})).status).toBe(503);
});
it("bounds the batch and refuses overlapping measurements of one thread",async()=>{
  const h=setup();
  h.events.mockImplementation(async({afterSeq})=>Array.from({length:100},(_,i)=>event(afterSeq+i+1)));
  const pending=h.call({...request,through:501});
  expect((await h.call()).status).toBe(429);
  expect(await (await pending).json()).toMatchObject({cursor:500,through:501,events:500});
  expect(h.events).toHaveBeenCalledTimes(5);
  expect(await (await h.call({...request,after:500,through:501})).json()).toMatchObject({cursor:501,events:1});
});
