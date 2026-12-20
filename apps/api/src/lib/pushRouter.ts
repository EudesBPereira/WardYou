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

export interface DispatchReport {
  /** Ids whose token the provider reported as dead (caller clears them). */
  invalid: string[];
  /** Devices the provider ACCEPTED the message for ("ok" = handed to FCM/APNs, not "delivered"). */
  accepted: number;
  /** Transport/5xx/auth failures (token kept). */
  failed: number;
  /** Devices skipped because their provider is not configured. */
  skipped: number;
}

/** Same as dispatchToDevices, but keeps the per-outcome counts so a caller that
 *  must report a RESULT (e.g. "Sinal Alto") does not have to guess from silence. */
export async function dispatchToDevicesReport(
  devices: RoutableDevice[],
  message: PushMessage,
  senders: Record<PushProvider, ProviderSender>,
): Promise<DispatchReport> {
  const report: DispatchReport = { invalid: [], accepted: 0, failed: 0, skipped: 0 };
  const skipped = new Set<PushProvider>();
  await Promise.all(
    devices.map(async (d) => {
      const token = d.PushToken;
      if (!token) return;
      const provider = providerFor(d.Platform);
      const sender = senders[provider];
      if (!sender.configured) {
        report.skipped++;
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
      if (result === "invalid-token") report.invalid.push(d.Id);
      else if (result === "ok") report.accepted++;
      else report.failed++;
    }),
  );
  return report;
}

/** Sends to each device through its provider. Returns the ids whose token the
 *  provider reported as dead (caller clears them). Transport/5xx failures are
 *  `failed`, never `invalid-token`, so they never clear anything. */
export async function dispatchToDevices(
  devices: RoutableDevice[],
  message: PushMessage,
  senders: Record<PushProvider, ProviderSender>,
): Promise<string[]> {
  return (await dispatchToDevicesReport(devices, message, senders)).invalid;
}
