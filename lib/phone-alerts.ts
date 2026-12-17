import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { PhoneStatus, TestAlert } from "./callback-contract";

const pluginId = "push-notifications";
// BB returns device labels and partial tokens. Keep only platform counts,
// even for the owner. The installed app owns registration and permission.
const devices = z.object({
  subscriptions: z.array(z.object({ platform: z.enum(["ios", "android"]) })),
});
const delivered = z.object({
  ok: z.literal(true),
  channels: z.array(z.enum(["web", "desktop", "mobile"])),
});

export async function phoneStatus(bb: BbPluginApi): Promise<PhoneStatus> {
  try {
    const { values } = await bb.sdk.plugins.getSettings({ pluginId });
    if (values.mobileEnabled === false) return { state: "off" };
    if (values.mobileEnabled !== true) return { state: "unavailable" };
    const { subscriptions } = await bb.sdk.plugins.callRpc({
      pluginId, method: "pushSubscriptions.list", input: {}, outputSchema: devices,
    });
    const ios = subscriptions.filter(s => s.platform === "ios").length;
    return { state: "enabled", ios, android: subscriptions.length - ios };
  } catch {
    // A disabled or older plugin isn't evidence that there are no phones.
    return { state: "unavailable" };
  }
}

export async function sendDeviceAlert(bb: BbPluginApi, input: {title: string; body: string; threadId?: string}) {
  const { channels } = await bb.sdk.plugins.callRpc({
    pluginId, method: "notifications.send", input, outputSchema: delivered,
  });
  return channels;
}

// BB broadcasts notifications.send. Never accept user-defined content,
// identifiers or a destination here. A test must be a deliberate action.
export function testPhoneAlert(bb: BbPluginApi) {
  let sending = false, next = 0;
  return async (signal: AbortSignal): Promise<TestAlert> => {
    if (sending || Date.now() < next) return { state: "cooldown" };
    sending = true;
    try {
      const phone = await phoneStatus(bb);
      if (signal.aborted || phone.state !== "enabled" || !(phone.ios || phone.android))
        return { state: "unavailable" };
      next = Date.now() + 30_000;
      const channels = await sendDeviceAlert(bb, {
        title: "BB callback test", body: "If you can see this, bot alerts can reach this device.",
      });
      return { state: channels.includes("mobile") ? "accepted" : "unconfirmed" };
    } catch {
      return { state: "unconfirmed" };
    } finally {
      sending = false;
    }
  };
}
