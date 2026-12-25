// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import app from "../app";
import { CallPhoneAlerts, PhoneAlerts } from "../components/phone-alerts";
import type { CallbackCommand, PhoneStatus } from "../lib/callback-contract";

function mockRegistration(initial: PhoneStatus) {
  let status = initial;
  const calls: CallbackCommand[] = [];
  vi.stubGlobal("fetch", async (_: string, args: RequestInit) => {
    const cmd: CallbackCommand = JSON.parse(String(args.body));
    calls.push(cmd);
    return Response.json(cmd.action === "phone-status" ? status : {state:"accepted"});
  });
  return {calls, set: (next: PhoneStatus) => { status = next; }};
}
const button = (name: string | RegExp) => screen.getByRole("button",{name});
const empty = {state:"enabled",ios:0,android:0} as const;
afterEach(()=>{
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("offers BB pairing from the plugin page and opens push settings only on request",async()=>{
  const api = mockRegistration(empty);
  const plugin = await loadPluginApp(app);
  const view = renderSlot(plugin.settingsSections.find(s=>s.id==="bot-alerts")!,{});
  await screen.findByText("No device registered");
  expect(screen.getByText(/Browser notifications are separate/)).toBeTruthy();
  expect(screen.getByText(/BB mobile app/)).toBeTruthy();
  expect(view.inspection.navigateCalls).toEqual([]);
  fireEvent.click(button("Mobile settings"));
  api.set({state:"off"});
  fireEvent.click(button("Check registration"));
  await screen.findByText("Mobile notifications off");
  expect(screen.queryByText(/Browser notifications are separate/)).toBeNull();
  fireEvent.click(button("Push settings"));
  expect(view.inspection.navigateCalls).toEqual([
    {method:"experimental_toSettings",target:{section:"mobile"}},
    {method:"experimental_toPluginManagement",pluginId:"push-notifications"},
  ]);
  expect(api.calls.every(c=>c.action==="phone-status")).toBe(true);
});
it.each([true,false])("never navigates out of an ongoing call (active %s)",async inCall=>{
  mockRegistration(empty);
  const close=vi.fn();
  const view=renderSlot({component:()=> <CallPhoneAlerts close={close} inCall={inCall} />},{});
  await screen.findByText("No device registered");
  fireEvent.click(button(/Phone alerts/));
  if (inCall) {
    expect(screen.queryByText("Mobile settings")).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(view.inspection.navigateCalls).toHaveLength(0);
  } else {
    fireEvent.click(button("Mobile settings"));
    expect(close).toHaveBeenCalledOnce();
    expect(view.inspection.navigateCalls).toEqual([{method:"experimental_toSettings",target:{section:"mobile"}}]);
  }
});
it("discards a pending test confirmation when a phone is disconnected",async()=>{
  const api = mockRegistration({...empty,ios:1});
  render(<PhoneAlerts settings />);
  fireEvent.click(await screen.findByText("Test alert"));
  api.set(empty);
  fireEvent(document,new Event("visibilitychange"));
  await screen.findByText("No device registered");
  expect(screen.queryByText("Send to all devices")).toBeNull();
  api.set({...empty,ios:1});
  fireEvent.click(button("Check registration"));
  await screen.findByText("Test alert");
  expect(screen.queryByText("Send to all devices")).toBeNull();
  expect(api.calls.every(c=>c.action==="phone-status")).toBe(true);
});
it("a double activation on the same button cancels the test",async()=>{
  const api=mockRegistration({...empty,ios:1});
  render(<PhoneAlerts settings />);
  const initial=await screen.findByText("Test alert");
  fireEvent.click(initial);
  expect(document.activeElement).toBe(button("Cancel"));
  fireEvent.click(initial);
  expect(screen.queryByText("Send to all devices")).toBeNull();
  expect(api.calls.map(c=>c.action)).toEqual(["phone-status"]);
});

it("checks on return, counts registrations and requires a separate confirmation before a test",async()=>{
  const api = mockRegistration(empty);
  render(<PhoneAlerts settings />);
  await screen.findByText("No device registered");
  expect(screen.getByText(/This device → Notifications/)).toBeTruthy();
  expect(screen.queryByText("Test alert")).toBeNull();
  api.set({...empty,ios:1,android:2});
  fireEvent(window, new Event("pageshow"));
  await screen.findByText("1 iOS · 2 Android registered");
  expect(screen.queryByText(/Browser notifications are separate/)).toBeNull();
  fireEvent.click(button("Test alert"));
  expect(screen.getByText(/all enabled BB devices/)).toBeTruthy();
  fireEvent.click(button("Cancel"));
  expect(document.activeElement).toBe(button("Test alert"));
  expect(api.calls.every(c => c.action === "phone-status")).toBe(true);
  fireEvent.click(button("Test alert"));
  fireEvent.click(button("Send to all devices"));
  await screen.findByText(/accepted the test/);
  expect(api.calls.filter(c => c.action !== "phone-status"))
    .toEqual([{action:"test-alert",confirm:"all-enabled-devices"}]);
});
it.each([
  ["off","Mobile notifications off"], ["unavailable","Can’t check registration"],
] as const)("distinguishes %s from an empty device list",async(state,title)=>{
  const api = mockRegistration({state});
  render(<PhoneAlerts settings />);
  await screen.findByText(title);
  expect(screen.queryByText("Test alert")).toBeNull();
  api.set(empty);
  fireEvent.click(button("Check registration"));
  await screen.findByText("No device registered");
  expect(api.calls.map(c=>c.action)).toEqual(["phone-status","phone-status"]);
});
it("only watches a visible expanded setup with no phones and stops on registration",async()=>{
  vi.useFakeTimers();
  const api = mockRegistration(empty);
  const openSettings = vi.fn();
  const view = render(<PhoneAlerts openSettings={openSettings} />);
  const advance = async(ms:number) => act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
  await advance(20_000);
  expect(api.calls).toHaveLength(1);
  fireEvent.click(button(/Phone alerts/));
  await advance(10);
  expect(screen.getByText("Mobile settings")).toBeTruthy();
  api.set({...empty,ios:1});
  await advance(8_000);
  expect(screen.getByText("1 iOS registered")).toBeTruthy();
  await advance(30_000);
  expect(api.calls).toHaveLength(3);
  fireEvent.click(button("Mobile settings"));
  expect(openSettings).toHaveBeenCalledOnce();
  view.unmount();
  fireEvent(document, new Event("visibilitychange"));
  await advance(20_000);
  expect(api.calls.every(c=>c.action==="phone-status")).toBe(true);
  expect(api.calls).toHaveLength(3);
});
