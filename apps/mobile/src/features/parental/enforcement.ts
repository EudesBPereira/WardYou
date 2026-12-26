import { Platform } from "react-native";
import { apiClient } from "@/services/api/client";
import { storage } from "@/lib/storage";
import { useSession } from "@/stores/session";
import * as AppBlock from "@modules/app-block";
import { appsSentRecord, canSkipAppsReport } from "./appsReport";
import { isDisclosureAccepted } from "@/features/disclosure/disclosureStore";
import { sendBlockRequests } from "./blockRequests";
import { syncOfflineRelease } from "./offlineUnlock";
import type { PolicyDto, AppRuleDto, SleepDto, BlockDto } from "./queries";
import {
  computeEnforcementState,
  nativeAllowList,
  pauseDeadlineMillis,
  categoryBlockWindows,
  packageCategoriesFor,
  countableUsage,
  usageLimitsFor,
  WARDYOU_PACKAGE,
  type TimeBudget,
} from "./enforcementLogic";

export {
  isWithinWindow,
  computeEnforcementState,
  pauseDeadlineMillis,
  countableUsage,
  isUncountedPackage,
  WARDYOU_PACKAGE,
} from "./enforcementLogic";
export type { EnforcementDecision, EnforcementInput } from "./enforcementLogic";

/** "HH:MM" → minutes since midnight (the shape the native side evaluates). */
function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/** Windows that mean "hard block" (sleep + block-all schedules), for native
 *  re-evaluation while the app is closed. Category-specific schedules ship
 *  separately (categoryBlockWindows + packageCategoriesFor, enforcementLogic.ts):
 *  native evaluates those by clock too, against the per-app category map. */
function hardBlockWindows(
  sleep: SleepDto | null,
  blocks: BlockDto[],
): { s: number; e: number; d: number }[] {
  const out: { s: number; e: number; d: number }[] = [];
  if (sleep?.isEnabled) {
    out.push({ s: toMinutes(sleep.startTime), e: toMinutes(sleep.endTime), d: sleep.daysOfWeek });
  }
  for (const b of blocks) {
    if (b.isEnabled && b.blockAll) {
      out.push({ s: toMinutes(b.startTime), e: toMinutes(b.endTime), d: b.daysOfWeek });
    }
  }
  return out;
}

/** `{pkg: epochMs}` for temporary allows, so the native side can expire them. */
function tempAllowDeadlines(appRules: AppRuleDto[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of appRules) {
    if (!r.allowedUntil) continue;
    const at = new Date(r.allowedUntil).getTime();
    if (Number.isFinite(at)) out[r.appPackageName] = at;
  }
  return out;
}

/** Tag do logcat para a cadeia push `parental-sync` -> sync -> nativo
 *  (`adb logcat -s wardyou-parental`). Log NATIVO e sincrono: console.* some na
 *  tarefa headless, que e exatamente onde essa cadeia roda sem o app aberto. */
export const PARENTAL_LOG = "wardyou-parental";

/** Last local day whose final usage was already sent. */
const USAGE_CLOSED_DAY_KEY = "wardyou_usage_closed_day";
/** Fingerprint of the last app list the server accepted. */
const APPS_SENT_KEY = "wardyou_apps_sent";
/** "0" when this account is not a supervised child: spares adults the background call. */
const HAS_POLICY_KEY = "wardyou_has_child_policy";
/** User id of the child whose rules are applied on this phone (absent = none). */
const ENFORCED_CHILD_KEY = "wardyou_enforced_child";

/** How many times this process lifted the rules. A sync that started before a
 *  release must not write them back (seen on device: blocked again for 100 ms). */
let releases = 0;

/** Short stand-in for the app list: SecureStore is meant for small values. */
function fingerprint(names: string[]): string {
  let h = 5381;
  for (const c of [...names].sort().join(",")) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return `${names.length}:${h}`;
}

function errName(e: unknown): string {
  if (e && typeof e === "object") {
    const o = e as { name?: unknown; status?: unknown };
    const name = typeof o.name === "string" ? o.name : "erro";
    return typeof o.status === "number" ? `${name} status=${o.status}` : name;
  }
  return "erro";
}

function localDateString(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Reads the child device's real per-app foreground time (UsageStats) and
 * reports it to the server so the daily screen-time limit actually enforces
 * (server computes remaining → next `syncEnforcement` gets 0 → blockAll). Needs
 * the "Usage access" permission granted; a no-op without it. The deviceId is the
 * one `usePushRegistration` created + stored for this user. Android-only.
 */
export async function reportUsage(childUserId: string): Promise<void> {
  if (Platform.OS !== "android" || !AppBlock.hasUsageAccess()) return;
  // Tempo por app sai do aparelho: so apos a divulgacao `usageAccess` aceita.
  // Aparelhos que ja tinham o acesso de uso antes da divulgacao existir a veem
  // na proxima abertura da home (ChildHome) e voltam a reportar ao aceitar.
  if (!(await isDisclosureAccepted("usageAccess"))) return;
  try {
    const deviceId = await storage.getItem(`wardyou_push_device_${childUserId}`);
    if (!deviceId) return; // no registered device yet → nothing to attribute usage to
    // countableUsage: launcher/Settings/systemui/WardYou are not screen time
    // (native already skips them; this covers an older APK).
    const send = async (usageDate: string, usage: AppBlock.UsageItem[]) => {
      const items = countableUsage(usage)
        .filter((i) => i.packageName !== WARDYOU_PACKAGE && i.minutes > 0)
        .map((i) => ({
          appPackageName: i.packageName,
          usedMinutes: i.minutes,
          // Native now resolves this the same way the installed-apps collector
          // does (see AppBlockModule.resolveLabel) — without it the server
          // falls back to the raw package name and bakes it into
          // app_usage_summaries.AppDisplayName forever (see saveUsageSummary).
          appDisplayName: i.label || i.packageName,
        }));
      if (items.length > 0) {
        await apiClient.post("/api/v1/parental/usage-summary", { childUserId, deviceId, usageDate, items });
      }
    };
    await send(localDateString(), AppBlock.getUsageToday());
    // Close yesterday once: whatever was used after its last report never got here.
    const yesterday = localDateString(previousLocalDay());
    if ((await storage.getItem(USAGE_CLOSED_DAY_KEY)) !== yesterday) {
      const usage = AppBlock.getUsageOnDay(1);
      if (usage) {
        await send(yesterday, usage);
        await storage.setItem(USAGE_CLOSED_DAY_KEY, yesterday);
      }
    }
  } catch {
    /* best-effort */
  }
}

/** Noon of the previous calendar day: "minus 24 h" skips or repeats a day at a DST change. */
function previousLocalDay(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12);
}

export function isUsageAccessEnabled(): boolean {
  return AppBlock.hasUsageAccess();
}

export function openUsageAccessSettings(): void {
  AppBlock.openUsageAccessSettings();
}

/**
 * Pulls the current policy/rules/schedules for `childUserId` (must be the
 * caller's own id — these are the self-service parental endpoints), computes
 * the effective enforcement state locally, and pushes it into the native
 * AccessibilityService's cache. Android-only; a safe no-op elsewhere. Meant to
 * be called through `fullParentalSync`, which reads a fresh time budget first.
 */
async function syncEnforcement(childUserId: string, budget: TimeBudget, startedAt: number): Promise<void> {
  try {
    const [policy, appRules, sleepSchedule, blockSchedules] = await Promise.all([
      apiClient.get<PolicyDto>(`/api/v1/parental/children/${childUserId}/policy`),
      apiClient.get<AppRuleDto[]>(`/api/v1/parental/children/${childUserId}/apps`),
      apiClient.get<SleepDto>(`/api/v1/parental/children/${childUserId}/sleep-schedule`),
      apiClient.get<BlockDto[]>(`/api/v1/parental/children/${childUserId}/block-schedules`),
    ]);
    if (startedAt !== releases) return; // released while this was in flight
    // Firewall / default-deny is the child model: block everything except what
    // the guardian allowed.
    const state = computeEnforcementState({
      policy,
      appRules,
      sleepSchedule,
      blockSchedules,
      firewall: true,
    });
    // The decision above is a SNAPSHOT. On a child's phone the app is normally
    // closed, so nothing recomputes it — a sleep window would never start and a
    // temporary allow would never expire. Ship the time-dependent inputs too,
    // so the native AccessibilityService re-evaluates them against the device
    // clock on every app switch and stays a complete enforcer on its own.
    // Same reasoning as the windows/allows above, for the one hard-block cause
    // that had no native self-expiry: a timed remote pause ("pausar por
    // 30min"). Without this, the native side keeps enforcing whatever
    // `blockAll` was true/false at THIS sync forever — a closed child phone
    // would stay paused well past the guardian's intended duration, since
    // nothing else re-evaluates it (the server only lazily clears
    // `IsRemotelyPaused` the next time something queries the policy).
    const pauseUntil = pauseDeadlineMillis(policy);
    AppBlock.setEnforcementState({
      enabled: state.enabled,
      blockAll: state.blockAll,
      blockedPackages: state.blockedPackages,
      // The windowBlocked apps go back in: native subtracts them by the device
      // clock while a category schedule is active (and ONLY then), so the
      // window starts and ends with the app closed.
      whitelistedPackages: nativeAllowList(state, policy, appRules),
      categoryWindowsJson: JSON.stringify(categoryBlockWindows(blockSchedules)),
      packageCategoriesJson: JSON.stringify(packageCategoriesFor(appRules)),
      hardBlockWindowsJson: JSON.stringify(hardBlockWindows(sleepSchedule, blockSchedules)),
      tempAllowsJson: JSON.stringify(tempAllowDeadlines(appRules)),
      pauseUntilMillis: pauseUntil != null ? String(pauseUntil) : "0",
      // Website blocking (see websites.tsx / upsertBlockedWebsites): reused
      // as-is, already normalized host strings from the server. Shipped
      // regardless of `firewall`/hardBlock — a website block is independent
      // of the app-level allow/block decision (a whitelisted browser can
      // still have specific sites blocked inside it).
      blockedWebsites: policy.blockedWebsites ?? [],
      blockAdultContent: policy.blockAdultContent ?? false,
      usageLimitsJson: JSON.stringify(usageLimitsFor(policy, appRules, budget, localDateString())),
    });
    await storage.setItem(HAS_POLICY_KEY, "1");
    await storage.setItem(ENFORCED_CHILD_KEY, childUserId);
    // O RESULTADO (o que foi entregue ao nativo), nao a intencao de sincronizar.
    AppBlock.nativeLog(
      PARENTAL_LOG,
      `syncEnforcement aplicado enabled=${state.enabled} whitelist=${state.whitelistedPackages.length} ` +
        `janelaCategoria=${state.windowBlockedPackages.length} ` +
        `tempAllows=${Object.keys(tempAllowDeadlines(appRules)).length} remaining=${budget.remainingMinutes ?? "?"}`,
    );
  } catch (e) {
    // Best-effort — the AccessibilityService just keeps enforcing whatever it
    // last cached until the next successful sync. But NOT silent: a swallowed
    // failure here is exactly how "o liberar nao chegou" looks like success.
    AppBlock.nativeLog(PARENTAL_LOG, `syncEnforcement FALHOU (${errName(e)}) -- nativo segue com o estado antigo`);
  }
}

/**
 * Reports the child device's installed apps to the server so the guardian sees
 * the real list (exact package names) to allow/time-limit. Best-effort,
 * Android-only. Runs on app open and, with `onlyIfChanged`, from the
 * background task - otherwise the "new app installed" alert waited for the child
 * to open WardYou.
 */
export async function reportInstalledApps(onlyIfChanged = false): Promise<void> {
  if (Platform.OS !== "android") return;
  // A lista de apps instalados SAI do aparelho (para o responsavel): so envia
  // depois de a divulgacao `usageAccess` (que cobre a lista e o tempo por app)
  // ter sido aceita na versao atual do texto -- Play, GP-22.
  // Loga o RESULTADO de cada envio: em 2026-12-22 o Redmi mandava o tempo de uso
  // mas nunca a lista de apps, e nada no aparelho dizia por que -- o responsavel
  // via so os 5 apps que tinha configurado.
  if (!(await isDisclosureAccepted("usageAccess"))) {
    AppBlock.nativeLog(PARENTAL_LOG, "lista de apps: NAO enviada (divulgacao usageAccess nao aceita)");
    return;
  }
  try {
    // `category` comes from ApplicationInfo.category (native); the server only
    // fills it in rules still "Other", so a guardian's choice is never overwritten.
    const apps = AppBlock.getInstalledApps().map((a) => ({
      packageName: a.packageName,
      label: a.label,
      category: a.category,
    }));
    if (apps.length === 0) {
      AppBlock.nativeLog(PARENTAL_LOG, "lista de apps: NAO enviada (o aparelho devolveu 0 apps)");
      return;
    }
    const list = fingerprint(apps.map((a) => a.packageName));
    if (onlyIfChanged && canSkipAppsReport(await storage.getItem(APPS_SENT_KEY), list, Date.now())) return;
    const res = await apiClient.post<{ added?: number; removed?: number }>("/api/v1/parental/my-apps", { apps });
    await storage.setItem(APPS_SENT_KEY, appsSentRecord(list, Date.now()));
    AppBlock.nativeLog(
      PARENTAL_LOG,
      `lista de apps enviada: ${apps.length} apps, +${res?.added ?? "?"} -${res?.removed ?? "?"}`,
    );
  } catch (e) {
    AppBlock.nativeLog(PARENTAL_LOG, `lista de apps FALHOU (${errName(e)})`);
  }
}

/**
 * One-shot full sync: report real usage, read the fresh remaining-minutes from
 * the server, recompute and apply enforcement. Used OUTSIDE the ChildHome 60s
 * loop — by the realtime `ParentalPolicyChanged` handler (guardian changed
 * something → apply in seconds) and by the headless `parental-sync` push task
 * (same, but with the app killed; caller hydrates the session store first so
 * apiClient has a token). Android-only, best-effort.
 */
export async function fullParentalSync(childUserId: string): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    const startedAt = releases;
    await reportUsage(childUserId);
    const status = await apiClient.get<{ hasPolicy: boolean } & TimeBudget>("/api/v1/parental/my-status");
    await storage.setItem(HAS_POLICY_KEY, status?.hasPolicy ? "1" : "0");
    if (!status?.hasPolicy) {
      // The server says this account is not (or no longer) a child of any family.
      if ((await storage.getItem(ENFORCED_CHILD_KEY)) === childUserId) await releaseEnforcement("sem familia");
      return;
    }
    await syncEnforcement(childUserId, status, startedAt);
    await syncOfflineRelease(childUserId);
  } catch (e) {
    /* best-effort — the 60s loop is the fallback */
    AppBlock.nativeLog(PARENTAL_LOG, `fullParentalSync FALHOU (${errName(e)})`);
  }
}

/**
 * Takes every block off this phone. The rules live in native storage and
 * outlive the session, so someone has to lift them when the phone stops being a
 * child's: out of the family, account deleted, or handed to an adult.
 */
export async function releaseEnforcement(reason: string): Promise<void> {
  if (Platform.OS !== "android") return;
  releases += 1;
  AppBlock.setEnforcementState({
    enabled: false,
    blockAll: false,
    blockedPackages: [],
    whitelistedPackages: [],
    categoryWindowsJson: "[]",
    packageCategoriesJson: "{}",
    hardBlockWindowsJson: "[]",
    tempAllowsJson: "{}",
    pauseUntilMillis: "0",
    blockedWebsites: [],
    blockAdultContent: false,
    usageLimitsJson: "{}",
  });
  await storage.setItem(HAS_POLICY_KEY, "0");
  await storage.removeItem(ENFORCED_CHILD_KEY);
  await storage.removeItem(APPS_SENT_KEY);
  AppBlock.nativeLog(PARENTAL_LOG, `celular liberado (${reason})`);
}

/** Push `parental-release`: the child's account was deleted, so nothing on this
 *  phone can ask the server anymore. Ignored if the rules are another child's. */
export async function releaseFromPush(childUserId: unknown): Promise<void> {
  const enforced = await storage.getItem(ENFORCED_CHILD_KEY);
  if (enforced && enforced === childUserId) await releaseEnforcement("conta da crianca excluida");
}

/**
 * Someone who is not a child is signed in on a phone that still carries a
 * child's rules. Same person (left the family, became an adult member): ask the
 * server. Another person: lift them only for a guardian of THAT child -- if any
 * new account would do, a child could sign up again and be free.
 */
export async function releaseIfNoLongerChildPhone(userId: string, appProfile: string): Promise<void> {
  if (Platform.OS !== "android" || appProfile === "child") return;
  const enforced = await storage.getItem(ENFORCED_CHILD_KEY);
  if (!enforced) return;
  if (enforced === userId) return fullParentalSync(userId);
  if (appProfile !== "guardian") return;
  try {
    const children = await apiClient.get<{ userId: string }[]>("/api/v1/parental/children");
    if (children.some((c) => c.userId === enforced)) await releaseEnforcement("responsavel entrou neste celular");
  } catch {
    /* next time the profile loads */
  }
}

/**
 * Same as above from the ~12 min location task, which runs with the app closed.
 * JS timers stop when the child leaves WardYou, so without this the guardian's
 * usage chart only moved when the app was reopened or a push arrived.
 */
export async function backgroundParentalSync(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    if ((await storage.getItem(HAS_POLICY_KEY)) === "0") return;
    await useSession.getState().hydrate();
    const userId = useSession.getState().session?.userId;
    if (!userId) return;
    await sendBlockRequests(userId);
    await fullParentalSync(userId);
    await reportInstalledApps(true);
  } catch (e) {
    AppBlock.nativeLog(PARENTAL_LOG, `backgroundParentalSync FALHOU (${errName(e)})`);
  }
}

export type { AccessibilityStatus } from "@modules/app-block";

/** Three-state health of the on-device enforcement service - including the
 *  honest "unknown". Prefer this over the boolean below wherever the answer
 *  reaches a human or the guardian. See AppBlockModule.kt. */
export function getAccessibilityStatus() {
  return AppBlock.getAccessibilityStatus();
}

export function isAccessibilityServiceEnabled(): boolean {
  return AppBlock.isAccessibilityServiceEnabled();
}

export function openAccessibilitySettings(): void {
  AppBlock.openAccessibilitySettings();
}
