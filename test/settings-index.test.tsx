// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SettingsIndex } from "../components/settings-index";
import { SETTINGS } from "../lib/settings";

vi.mock("../components/ui/icon",()=>({Icon:()=>null}));
vi.mock("../lib/portal-scope",()=>({usePortalScopeProps:()=>({})}));
afterEach(cleanup);

function mount(){
  return render(<div data-testid="plugin-detail-superpowers">
    <section><div>
      <div data-settings-anchor={SETTINGS.claudeProjectGuide.label}>Claude guidance</div>
      <div data-settings-anchor={SETTINGS.agentMailApiKey.label}><input data-testid="key" defaultValue="synthetic-value"/></div>
    </div></section>
    <div data-testid="plugin-settings-sections">
      <section><SettingsIndex/></section>
      <section><div data-sp-settings-panel="device">
        <p data-sp-overview>Sidebar</p>
        <details data-sp-options="older messages history"><summary>History</summary></details>
        <details data-sp-options="mobile tabs" open><summary>Tabs</summary></details>
      </div></section>
    </div>
  </div>);
}

it("filters native controls by section without replacing their values or indexing secrets",()=>{
  mount();
  const select=screen.getByRole("combobox",{name:"Settings section"});
  const key=screen.getByTestId("key") as HTMLInputElement;
  const guidance=screen.getByText("Claude guidance");
  expect(guidance.hidden).toBe(true);
  fireEvent.change(select,{target:{value:"agents"}});
  expect(guidance.hidden).toBe(false);
  expect(key.parentElement!.hidden).toBe(true);
  const input=screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"synthetic-value"}});
  expect(screen.getByRole("status").textContent).toContain("No matching settings");
  fireEvent.change(input,{target:{value:"CLAUDE agents.md"}});
  expect(guidance.hidden).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"Bots"}));
  expect(key.parentElement!.hidden).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Email"}));
  expect(key.parentElement!.hidden).toBe(false);
  expect(key.value).toBe("synthetic-value");
  expect(screen.getByTestId("key")).toBe(key);
});

it("reveals matching device controls, then restores disclosure state on Escape",()=>{
  mount();
  const input=screen.getByRole("searchbox");
  const history=screen.getByText("History").closest("details")!;
  const tabs=screen.getByText("Tabs").closest("details")!;
  fireEvent.change(input,{target:{value:"messages older"}});
  expect(history.open).toBe(true);
  expect(tabs.hidden).toBe(true);
  expect(screen.getByText("Sidebar").hidden).toBe(true);
  fireEvent.keyDown(input,{key:"Escape"});
  expect(history.open).toBe(false);
  expect(tabs.hidden).toBe(false);
  expect(tabs.open).toBe(true);
  expect(screen.getByText("Sidebar").hidden).toBe(false);
});
