import * as AppBlock from "@modules/app-block";
import { apiClient } from "@/services/api/client";
import { storage } from "@/lib/storage";
import {
  checkOfflineCode,
  isLockedOut,
  makeOfflineCode,
  normalizeOfflineCode,
  registerFailure,
  OFFLINE_MAX_FAILS,
  type OfflineAttempts,
  type OfflineDuration,
} from "./offlineCode";

/**
 * Offline release code, the phone side (the math is in offlineCode.ts).
 *
 * Both phones keep the per-child key in SecureStore, fetched whenever they are
 * online: the guardian's while looking at that child, the child's on every
 * parental sync. With the key cached, nothing below needs the network except
 * the report of a use, which waits in a queue until the next sync.
 */

const LOG = "wardyou-parental";
const keyName = (childUserId: string) => `wardyou_offline_key_${childUserId}`;
const ATTEMPTS_KEY = "wardyou_offline_attempts";
const USED_KEY = "wardyou_offline_used";
const REPORTS_KEY = "wardyou_offline_reports";
const KEY_FETCH_TIMEOUT_MS = 8_000;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Refreshes the cached key. Silent when offline: the cached one stays. */
export async function refreshOfflineKey(childUserId: string): Promise<boolean> {
  try {
    // Bounded: with no network the request can hang far longer than a screen should wait.
    const r = await Promise.race([
      apiClient.get<{ key: string }>(`/api/v1/parental/children/${childUserId}/offline-key`),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), KEY_FETCH_TIMEOUT_MS)),
    ]);
    if (!r?.key) return false;
    await storage.setItem(keyName(childUserId), r.key);
    return true;
  } catch {
    return false;
  }
}

export async function hasOfflineKey(childUserId: string): Promise<boolean> {
  return !!(await storage.getItem(keyName(childUserId)));
}

/** Guardian: the code for "free for `minutes`, starting now". Null without a cached key. */
export async function codeForChild(childUserId: string, minutes: OfflineDuration, nowMs = Date.now()): Promise<string | null> {
  const key = await storage.getItem(keyName(childUserId));
  return key ? makeOfflineCode(key, minutes, nowMs) : null;
}

export type RedeemResult =
  | { status: "released"; untilMs: number; minutes: OfflineDuration }
  | { status: "invalid"; triesLeft: number }
  | { status: "locked"; untilMs: number }
  | { status: "used" }
  | { status: "nokey" }
  | { status: "failed" };

/** Child: checks a typed code and, if good, frees the phone natively. */
export async function redeemOfflineCode(childUserId: string, raw: string, nowMs = Date.now()): Promise<RedeemResult> {
  const attempts = await readJson<OfflineAttempts>(ATTEMPTS_KEY, { fails: 0, lockedUntil: 0 });
  if (isLockedOut(attempts, nowMs)) return { status: "locked", untilMs: attempts.lockedUntil };

  const key = await storage.getItem(keyName(childUserId));
  if (!key) return { status: "nokey" };

  const check = checkOfflineCode(key, raw, nowMs);
  if (!check.ok) {
    const next = registerFailure(attempts, nowMs);
    await storage.setItem(ATTEMPTS_KEY, JSON.stringify(next));
    AppBlock.nativeLog(LOG, `codigo offline RECUSADO (${check.reason}) falhas=${next.fails}`);
    if (isLockedOut(next, nowMs)) return { status: "locked", untilMs: next.lockedUntil };
    return { status: "invalid", triesLeft: OFFLINE_MAX_FAILS - next.fails };
  }

  const stamp = `${check.window}:${normalizeOfflineCode(raw)}`;
  const used = await readJson<string[]>(USED_KEY, []);
  if (used.includes(stamp)) return { status: "used" };

  // A second code extends, never shortens, a release already running.
  const untilMs = Math.max(AppBlock.getOfflineReleaseUntil(), nowMs + check.minutes * 60_000);
  if (!AppBlock.setOfflineReleaseUntil(untilMs)) {
    AppBlock.nativeLog(LOG, "codigo offline valido mas o nativo NAO gravou a liberacao");
    return { status: "failed" };
  }
  await storage.setItem(USED_KEY, JSON.stringify([...used, stamp].slice(-50)));
  await storage.setItem(ATTEMPTS_KEY, JSON.stringify({ fails: 0, lockedUntil: 0 }));
  const reports = await readJson<{ minutes: number; redeemedAt: string }[]>(REPORTS_KEY, []);
  await storage.setItem(REPORTS_KEY, JSON.stringify([...reports, { minutes: check.minutes, redeemedAt: new Date(nowMs).toISOString() }]));
  AppBlock.nativeLog(LOG, `codigo offline ACEITO: ${check.minutes} min, liberado ate ${new Date(untilMs).toISOString()}`);
  void flushOfflineReports();
  return { status: "released", untilMs, minutes: check.minutes };
}

/** Deadline of the release running now, or 0. */
export function offlineReleaseUntil(nowMs = Date.now()): number {
  const until = AppBlock.getOfflineReleaseUntil();
  return until > nowMs ? until : 0;
}

/** Child: tells the server (and so the guardians) about codes used offline. */
export async function flushOfflineReports(): Promise<void> {
  const reports = await readJson<{ minutes: number; redeemedAt: string }[]>(REPORTS_KEY, []);
  if (reports.length === 0) return;
  const left: typeof reports = [];
  for (const r of reports) {
    try {
      await apiClient.post("/api/v1/parental/offline-release/redeemed", r);
    } catch (e) {
      // 4xx will never succeed (bad date, not a child any more): drop it.
      const status = (e as { status?: number })?.status;
      if (!status || status >= 500) left.push(r);
    }
  }
  await storage.setItem(REPORTS_KEY, JSON.stringify(left));
  AppBlock.nativeLog(LOG, `usos de codigo offline informados: ${reports.length - left.length}, pendentes: ${left.length}`);
}

/** Child, whenever online: keep the key fresh and send the queued uses. Never throws. */
// fullParentalSync runs every minute while the child has the app open; the key
// only changes if the server secret rotates, so a few times a day is plenty.
const KEY_REFRESH_MS = 6 * 60 * 60_000;
let lastKeyRefresh = 0;

export async function syncOfflineRelease(childUserId: string): Promise<void> {
  try {
    const now = Date.now();
    if (now - lastKeyRefresh > KEY_REFRESH_MS || !(await hasOfflineKey(childUserId))) {
      if (await refreshOfflineKey(childUserId)) lastKeyRefresh = now;
    }
    await flushOfflineReports();
  } catch {
    /* best-effort */
  }
}
