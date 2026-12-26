// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import { BotMail } from "../components/bot-mail";
import { MAIL_CONTROL } from "../lib/agent-mail-contract";

afterEach(()=>{ cleanup(); vi.unstubAllGlobals(); });

const bot="thr_bright";
const email="demo@agentmail.to";
function setup(configured=true, rejectCreate=false) {
  const calls: {action:string,threadId:string,address?:string}[]=[];
  const fetcher=vi.fn(async (url:string,init:RequestInit)=>{
    expect(url).toBe("/api/v1/plugins/superpowers/http"+MAIL_CONTROL);
    const body=JSON.parse(String(init.body));
    calls.push(body);
    if (body.action==="create" && rejectCreate) throw Error("provider error");
    const connected=!["view","disconnect"].includes(body.action);
    return Response.json({threadId:bot,configured,address:connected?email:null,revision:2,
      connection:connected?"test-connection":null,...(body.action==="check" && {messages:[
        {from:"studio",subject:"New edit",time:"2026-12-23",preview:"<img src=x>"},
      ]})});
  });
  vi.stubGlobal("fetch",fetcher);
  renderSlot({component:()=> <BotMail threadId={bot} />},{},{});
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:/Bot email/}));
  return calls;
}

it("explains the required BB setting without taking API keys from the bot editor",async()=>{
  const calls=setup(false);
  expect(await screen.findByRole("button",{name:"Open plugin settings"})).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(calls).toEqual([{threadId:bot,action:"view"}]);
});
it.each(["create","link"] as const)("requires review before %s, shows escaped previews and confirms disconnect",async action=>{
  const calls=setup();
  if(action==="create")fireEvent.click(await screen.findByText("Create a new address"));
  fireEvent.change(await screen.findByRole("textbox"),{target:{value:action==="create"?"demo":email}});
  const review=()=>fireEvent.click(screen.getByRole("button",{name:"Review"}));
  review();
  expect(document.activeElement).toBe(screen.getByRole("heading"));
  expect(screen.getByText(email)).toBeTruthy();
  if(action==="create")expect(screen.getByText(/plan limits/)).toBeTruthy();
  fireEvent.click(screen.getByText("Back"));
  expect(calls).toHaveLength(1);
  review();
  fireEvent.click(screen.getByRole("button",{name:action==="link"?"Connect inbox":"Create address"}));
  const check=await screen.findByRole("button",{name:"Check mail"});
  expect(calls).toHaveLength(2);
  expect(calls[1]).toMatchObject({threadId:bot,action,address:email,revision:2,connection:null});
  fireEvent.click(check);
  expect(await screen.findByText("<img src=x>")).toBeTruthy();
  expect(document.querySelector("img")).toBeNull();
  const disconnect=()=>fireEvent.click(screen.getByRole("button",{name:"Disconnect email"}));
  disconnect();
  fireEvent.click(screen.getByText("Back"));
  expect(calls).toHaveLength(3);
  disconnect();
  disconnect();
  expect(await screen.findByRole("textbox")).toBeTruthy();
  expect(calls.map(c=>c.action)).toEqual(["view",action,"check","disconnect"]);
});
it("warns on uncertain creation without retrying",async()=>{
  const calls=setup(true,true);
  fireEvent.click(await screen.findByText("Create a new address"));
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"demo"}});
  fireEvent.click(screen.getByText("Review"));
  fireEvent.click(screen.getByRole("button",{name:"Create address"}));
  expect((await screen.findByRole("alert")).textContent).toContain("Check AgentMail");
  expect(calls).toHaveLength(2);
  expect(screen.queryByText("provider error")).toBeNull();
});
