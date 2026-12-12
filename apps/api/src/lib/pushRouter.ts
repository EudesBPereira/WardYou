import type { PushMessage } from "./fcm.js";

/**
 * Pure routing of a push to the right provider by the device's `Platform`
 * (stored normalized by deviceService: "Android" | "iOS" | ...). iOS -> APNs;
 * everything else keeps going through FCM exactly as before. Kept free of
 * Prisma/env so it is unit-testable with fake senders.
 */

export type ProviderResult = "ok" | "invalid-token" | "failed";
export type PushProvider = "fcm" | "apns";

export interface RoutableDevice {
  Id: string;
  Platform: string;
  PushToken: string | null;
}

export interface ProviderSender {
  configured: boolean;
  send: (token: string, message: PushMessage) => Promise<ProviderResult>;
  /** Called once per dispatch when a device needs this provider but it is not configured. */
  onSkipped?: () => void;
}

export function providerFor(platform: string): PushProvider {
  return platform.trim().toLowerCase() === "ios" ? "apns" : "fcm";
}

/** Sends to each device through its provider. Returns the ids whose token the
 *  provider reported as dead (caller clears them). Transport/5xx failures are
 *  `failed`, never `invalid-token`, so they never clear anything. */
export async function dispatchToDevices(
  devices: RoutableDevice[],
  message: PushMessage,
  senders: Record<PushProvider, ProviderSender>,
): Promise<string[]> {
  const invalid: string[] = [];
  const skipped = new Set<PushProvider>();
  await Promise.all(
    devices.map(async (d) => {
      const token = d.PushToken;
      if (!token) return;
      const provider = providerFor(d.Platform);
      const sender = senders[provider];
      if (!sender.configured) {
        if (!skipped.has(provider)) {
          skipped.add(provider);
          sender.onSkipped?.();
        }
        return;
      }
      let result: ProviderResult;
      try {
        result = await sender.send(token, message);
      } catch {
        result = "failed";
      }
      if (result === "invalid-token") invalid.push(d.Id);
    }),
  );
  return invalid;
}
