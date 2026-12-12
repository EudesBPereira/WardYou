import { prisma } from "../db.js";
import { isPushConfigured, sendPush, type PushMessage } from "../lib/fcm.js";
import { isApnsConfigured, sendApns, warnApnsDisabledOnce } from "../lib/apns.js";
import { dispatchToDevices } from "../lib/pushRouter.js";

/**
 * High-level push: resolve the active devices' push tokens for a set of users
 * and deliver a notification to each, routed by the device's platform
 * (Android -> FCM HTTP v1, iOS -> APNs; see lib/pushRouter.ts). Best-effort —
 * never throws, so a push failure can't break the action that triggered it
 * (mirrors the realtime `emitToUsers` pattern). Tokens the provider reports as
 * invalid/unregistered are cleared so we stop trying them; transport errors
 * and 5xx never clear a token.
 */
export async function pushToUsers(userIds: string[], message: PushMessage): Promise<void> {
  const fcmOn = isPushConfigured();
  const apnsOn = isApnsConfigured();
  if (!fcmOn && !apnsOn) return;
  const ids = [...new Set(userIds)].filter(Boolean);
  if (ids.length === 0) return;

  try {
    const devices = await prisma.devices.findMany({
      where: { UserId: { in: ids }, IsActive: true, PushToken: { not: null } },
      select: { Id: true, Platform: true, PushToken: true },
    });
    const invalid = await dispatchToDevices(devices, message, {
      fcm: { configured: fcmOn, send: sendPush },
      apns: { configured: apnsOn, send: sendApns, onSkipped: warnApnsDisabledOnce },
    });
    await Promise.all(
      invalid.map((id) => prisma.devices.update({ where: { Id: id }, data: { PushToken: null } }).catch(() => {})),
    );
  } catch {
    /* best-effort */
  }
}

export const pushToUser = (userId: string, message: PushMessage) => pushToUsers([userId], message);
