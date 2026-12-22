import { prisma } from "../db.js";
import { isPushConfigured, sendPush } from "../lib/fcm.js";
import { isApnsConfigured, sendApns, warnApnsDisabledOnce } from "../lib/apns.js";
import { dispatchToDevices, dispatchToDevicesReport } from "../lib/pushRouter.js";
import { messagesPerLanguage, type PushInput } from "../lib/pushMessages.js";

/** What the sender needs about a phone: where to send, and which language to write in. */
const DEVICE_SELECT = { Id: true, UserId: true, Platform: true, PushToken: true, PushLanguage: true, LastSeenAt: true } as const;

/**
 * High-level push: resolve the active devices' push tokens for a set of users
 * and deliver a notification to each, routed by the device's platform
 * (Android -> FCM HTTP v1, iOS -> APNs; see lib/pushRouter.ts). Best-effort —
 * never throws, so a push failure can't break the action that triggered it
 * (mirrors the realtime `emitToUsers` pattern). Tokens the provider reports as
 * invalid/unregistered are cleared so we stop trying them; transport errors
 * and 5xx never clear a token.
 *
 * Pass a catalog key (`{ key, params, data }`) so the text goes out in the
 * recipient's language; a literal `{ title, body }` is for silent (dataOnly)
 * pushes, where the phone builds the notification itself.
 */
export async function pushToUsers(userIds: string[], message: PushInput): Promise<void> {
  const fcmOn = isPushConfigured();
  const apnsOn = isApnsConfigured();
  if (!fcmOn && !apnsOn) return;
  const ids = [...new Set(userIds)].filter(Boolean);
  if (ids.length === 0) return;

  try {
    await pushToDevices(await pushDevicesOf(ids), message);
  } catch {
    /* best-effort */
  }
}

/** The phones a push to these users would reach. Read BEFORE deleting an
 *  account: afterwards the rows are gone and nobody can tell the phone. */
export const pushDevicesOf = (userIds: string[]) =>
  prisma.devices.findMany({
    where: { UserId: { in: userIds }, IsActive: true, PushToken: { not: null } },
    select: DEVICE_SELECT,
  });

/** Same delivery as pushToUsers, for a list taken earlier. Never throws. */
export async function pushToDevices(devices: Awaited<ReturnType<typeof pushDevicesOf>>, message: PushInput): Promise<void> {
  const fcmOn = isPushConfigured();
  const apnsOn = isApnsConfigured();
  if ((!fcmOn && !apnsOn) || devices.length === 0) return;
  try {
    const senders = {
      fcm: { configured: fcmOn, send: sendPush },
      apns: { configured: apnsOn, send: sendApns, onSkipped: warnApnsDisabledOnce },
    };
    const invalidPerGroup = await Promise.all(
      messagesPerLanguage(devices, message).map((g) => dispatchToDevices(g.devices, g.message, senders)),
    );
    await Promise.all(
      invalidPerGroup.flat().map((id) => prisma.devices.update({ where: { Id: id }, data: { PushToken: null } }).catch(() => {})),
    );
  } catch {
    /* best-effort */
  }
}

export const pushToUser = (userId: string, message: PushInput) => pushToUsers([userId], message);

export interface PushReport {
  /** Active devices of the users that had a push token. */
  devices: number;
  /** Provider ACCEPTED the message (FCM/APNs 2xx). Not "delivered": FCM gives no receipt. */
  accepted: number;
  failed: number;
  /** Provider (FCM/APNs) not configured on this server. */
  skipped: number;
  /** Tokens the provider said were dead -- cleared. */
  invalidated: number;
}

/**
 * Same delivery as pushToUsers, but returns the RESULT per outcome, for callers
 * that report back to a person ("Sinal Alto"). `platforms` restricts to devices
 * of those `Platform` values (case-insensitive), e.g. ["android"]. Never throws:
 * a DB/transport error comes back as zeros, which the caller treats as "nothing
 * accepted" (never as success).
 */
export async function pushToUsersWithReport(
  userIds: string[],
  message: PushInput,
  opts: { platforms?: string[] } = {},
): Promise<PushReport> {
  const empty: PushReport = { devices: 0, accepted: 0, failed: 0, skipped: 0, invalidated: 0 };
  const ids = [...new Set(userIds)].filter(Boolean);
  if (ids.length === 0) return empty;
  try {
    const wanted = opts.platforms?.map((p) => p.toLowerCase());
    const all = await pushDevicesOf(ids);
    const devices = wanted ? all.filter((d) => wanted.includes(d.Platform.trim().toLowerCase())) : all;
    const senders = {
      fcm: { configured: isPushConfigured(), send: sendPush },
      apns: { configured: isApnsConfigured(), send: sendApns, onSkipped: warnApnsDisabledOnce },
    };
    const reports = await Promise.all(
      messagesPerLanguage(devices, message).map((g) => dispatchToDevicesReport(g.devices, g.message, senders)),
    );
    const invalid = reports.flatMap((r) => r.invalid);
    await Promise.all(
      invalid.map((id) => prisma.devices.update({ where: { Id: id }, data: { PushToken: null } }).catch(() => {})),
    );
    return {
      devices: devices.length,
      accepted: reports.reduce((n, r) => n + r.accepted, 0),
      failed: reports.reduce((n, r) => n + r.failed, 0),
      skipped: reports.reduce((n, r) => n + r.skipped, 0),
      invalidated: invalid.length,
    };
  } catch {
    return empty;
  }
}
