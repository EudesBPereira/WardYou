/**
 * Per-person timezone lookup (see lib/deviceLocale.ts for where it is stored and
 * why). Reads are cached briefly: request paths (child status, task lists) ask
 * for the same few users over and over, and the zone changes only when someone
 * flies. The scheduler uses `allUserTimeZones()`: ONE read per tick, no N+1.
 */
import { prisma } from "../db.js";
import { DEFAULT_TZ, resolveTimeZone } from "../lib/localTime.js";
import { pickUserZones } from "../lib/deviceLocale.js";

const TTL_MS = 5 * 60_000;
const MAX_CACHED = 20_000;
/** userId -> zone ("" = known to have none, falls back to DEFAULT_TZ). */
const cache = new Map<string, { tz: string; exp: number }>();

const WHERE_HAS_ZONE = { IsActive: true, PushLanguage: { contains: "|" } } as const;

export function invalidateUserTimeZone(userId: string): void {
  cache.delete(userId);
}

/** Zones of these users (only the ones with a known zone are present in the map). */
export async function userTimeZones(userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const now = Date.now();
  const missing: string[] = [];
  for (const id of new Set(userIds)) {
    const hit = cache.get(id);
    if (hit && hit.exp > now) {
      if (hit.tz) out.set(id, hit.tz);
    } else {
      missing.push(id);
    }
  }
  for (let i = 0; i < missing.length; i += 5_000) {
    const batch = missing.slice(i, i + 5_000);
    const rows = await prisma.devices.findMany({
      where: { ...WHERE_HAS_ZONE, UserId: { in: batch } },
      select: { UserId: true, PushLanguage: true, LastSeenAt: true },
    });
    const zones = pickUserZones(rows);
    if (cache.size > MAX_CACHED) cache.clear();
    for (const id of batch) {
      const tz = zones.get(id) ?? "";
      cache.set(id, { tz, exp: now + TTL_MS });
      if (tz) out.set(id, tz);
    }
  }
  return out;
}

/** The person's zone, or DEFAULT_TZ (env ELDER_TZ) when the phone never told us. */
export async function userTimeZone(userId: string | null | undefined): Promise<string> {
  if (!userId) return DEFAULT_TZ;
  return resolveTimeZone((await userTimeZones([userId])).get(userId));
}

/** Everyone who has a known zone, in a single query (scheduler tick). */
export async function allUserTimeZones(): Promise<Map<string, string>> {
  const rows = await prisma.devices.findMany({
    where: WHERE_HAS_ZONE,
    select: { UserId: true, PushLanguage: true, LastSeenAt: true },
  });
  return pickUserZones(rows);
}
