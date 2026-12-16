// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../app";
import { userMcpServers } from "../lib/user-mcp";
import { gatewaySettingsTarget } from "../components/user-mcp";

afterEach(() => { cleanup(); document.body.replaceChildren(); });

const hostId = "host_demo";
const row = {source:"codex-config",name:"Desk",path:"private",transport:"stdio",existing:null,
  importable:false,command:"private",url:"https://private",headerNames:["private"]};
const result = {hostId,projectPath:null,found:[row,{...row,source:"claude-user"}, row,
  {...row,name:"Mail",source:"opencode",transport:"http",importable:true}],unreadable:[]};
function handler(data:unknown = result) {
  const callRpc = vi.fn(async () => data);
  return { callRpc, read: () => userMcpServers({plugins:{callRpc}} as never,hostId) };
}

describe("BB user server inventory", () => {
  it("keeps providers separate and never returns paths, errors, commands or server addresses", async () => {
    const h=handler({...result,unreadable:[{path:"private"}],found:[...result.found,
      {...row,source:"claude-project"},{...row,name:"ck_private"},{...row,name:"https://private"}]});
    const shown=await h.read();
    expect(h.callRpc).toHaveBeenCalledWith(expect.objectContaining({pluginId:"bb--mcp-gateway",method:"imports.scan",
      input:{hostId,projectPath:null}}));
    expect(shown.partial).toBe(true);
    expect(shown.items.map(x=>x.source)).toEqual(["claude-user","codex-config","opencode"]);
    expect(JSON.stringify(shown)).not.toContain("private");
  });
  it("refuses mismatched machines or project scans",async()=>{
    for(const patch of [{hostId:"other"},{projectPath:"/wrong"}])
      await expect(handler({...result,...patch}).read()).rejects.toThrow("couldn’t inspect");
  });
  it("only appends inside an unambiguous BB MCP Connections settings container",()=>{
    const setup=(id:string)=>'<div data-testid="plugin-settings-sections"><div data-bb-plugin="'+id+'"></div></div>';
    document.body.innerHTML=setup("other");
    expect(gatewaySettingsTarget(document)).toBeNull();
    document.body.innerHTML+=setup("bb--mcp-gateway");
    expect(gatewaySettingsTarget(document)).toBe(document.body.lastElementChild);
    document.body.innerHTML+=setup("bb--mcp-gateway");
    expect(gatewaySettingsTarget(document)).toBeNull();
  });
  it("loads on demand, filters by provider and does not retain data on a machine switch",async()=>{
    const loaded=await loadPluginApp(app);
    const section=loaded.settingsSections.find(s=>s.id==="user-servers")!;
    const list=async()=>[hostId,"second"].map(id=>({id,name:id,status:"connected",type:"persistent",kind:"server"}));
    const read=vi.fn(async (q:{hostId:string})=>q.hostId===hostId ? handler().read() :
      {hostId:"second",items:[],partial:false});
    renderSlot(section,{}, {sdk:{hosts:{list:list as never}},rpc:{user_mcp_servers:read} as never});
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"User servers"}));
    expect(await screen.findByText("Desk")).toBeTruthy();
    expect(screen.getByText("2 server names")).toBeTruthy();
    const codex=screen.getByRole("button",{name:"Codex"});
    fireEvent.click(codex);
    expect(screen.queryByText("Mail")).toBeNull();
    expect(screen.queryByText("Claude · Local")).toBeNull();
    fireEvent.keyDown(codex,{key:"ArrowRight"});
    expect(screen.getByText("Mail")).toBeTruthy();
    expect(screen.queryByText("Desk")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"absent"}});
    expect(screen.getByText("No matching user servers.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Machine for user servers"),{target:{value:"second"}});
    await waitFor(()=>expect(screen.getByText("No user servers found.")).toBeTruthy());
    expect(screen.queryByText("Mail")).toBeNull();
  });
});
