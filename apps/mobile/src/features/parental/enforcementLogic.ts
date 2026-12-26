import type { PolicyDto, AppRuleDto, SleepDto, BlockDto } from "./queries";

// Deliberately zero React Native / native-module imports in this file — it's
// pure computation, split out from enforcement.ts so it can run under a plain
// Node test runner (see enforcementLogic.test.ts) without a bundler/device.

// Must match apps/mobile/app.config.ts `android.package` — always allowed,
// on top of whatever an admin marks IsWhitelisted in app rules.
export const WARDYOU_PACKAGE = "com.wardyou.app";

export interface EnforcementDecision {
  enabled: boolean;
  blockAll: boolean;
  blockedPackages: string[];
  /** Apps usable RIGHT NOW (firewall: the whole allow-list; minus anything a
   *  category schedule took away). Screen-time limits are NOT applied here: see
   *  `usageLimitsFor`. */
  whitelistedPackages: string[];
  /** Subset of the guardian's allow-list that is out of `whitelistedPackages`
   *  ONLY because a category schedule ("bloquear jogos 18h-21h") is active at
   *  `now`. The native side re-evaluates those windows by the device clock
   *  (AppBlockTimeRules.categoryBlockedPackages), so enforcement.ts ships
   *  whitelist + these and lets native subtract them while the window lasts -
   *  otherwise the cached whitelist would stay shrunk after the window ends,
   *  with the app closed. */
  windowBlockedPackages: string[];
}

/** Categories that count as "entertainment" for `entertainmentDailyLimitMinutes`
 *  and are the ones the guardian's schedules can block (blockGames/Social/
 *  Video). Music/Audio, Maps, News, Productivity are deliberately NOT here. */
export const ENTERTAINMENT_CATEGORIES: readonly string[] = ["Games", "Video", "Social"];

/** Packages whose foreground time is NOT screen time: launchers (the blocker
 *  parks the child on Home - field bug 2026-12-20, 90 of 93 min were the
 *  launcher), WardYou, system UI and Settings. The NATIVE collector already
 *  skips these (it resolves the real launcher at runtime via CATEGORY_HOME);
 *  this is the second line of defence for an older APK and mirrors
 *  apps/api/src/lib/usageCounting.ts, which cleans data already stored. */
const UNCOUNTED_PACKAGES = new Set<string>([
  WARDYOU_PACKAGE,
  "android",
  "com.android.systemui",
  "com.android.settings",
  // System dialogs that are packages of their own (share with, photo picker,
  // saved passwords, Wi-Fi sign-in). Same list in AppBlockCategories.kt.
  "com.android.intentresolver",
  "com.google.android.intentresolver",
  "com.android.credentialmanager",
  "com.android.providers.media.module",
  "com.google.android.providers.media.module",
  "com.android.captiveportallogin",
  "com.google.android.captiveportallogin",
]);
const LAUNCHER_NAME = /(^|\.)(launcher\d*|home|homescreen|nexuslauncher|trebuchet)$/i;

export function isUncountedPackage(pkg: string): boolean {
  return UNCOUNTED_PACKAGES.has(pkg) || LAUNCHER_NAME.test(pkg);
}

/** Drops launcher/Settings/systemui/WardYou from a usage list. */
export function countableUsage<T extends { packageName: string }>(items: T[]): T[] {
  return items.filter((i) => !isUncountedPackage(i.packageName));
}

/** `[{s,e,d,c}]` windows for the native category-block evaluator: one per
 *  enabled schedule that blocks at least one category. blockAll schedules go
 *  through hardBlockWindows instead (they block everything anyway). */
export function categoryBlockWindows(blocks: BlockDto[]): { s: number; e: number; d: number; c: string[] }[] {
  const out: { s: number; e: number; d: number; c: string[] }[] = [];
  for (const b of blocks) {
    if (!b.isEnabled || b.blockAll) continue;
    const c: string[] = [];
    if (b.blockGames) c.push("Games");
    if (b.blockSocial) c.push("Social");
    if (b.blockVideo) c.push("Video");
    if (c.length === 0) continue;
    out.push({ s: minutesOf(b.startTime), e: minutesOf(b.endTime), d: b.daysOfWeek, c });
  }
  return out;
}

/** `{pkg: category}` for the rules whose category a schedule can block. */
export function packageCategoriesFor(appRules: AppRuleDto[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of appRules) {
    if (ENTERTAINMENT_CATEGORIES.includes(r.appCategory)) out[r.appPackageName] = r.appCategory;
  }
  return out;
}

export interface EnforcementInput {
  policy: PolicyDto | null;
  appRules: AppRuleDto[];
  sleepSchedule: SleepDto | null;
  blockSchedules: BlockDto[];
  /** Firewall / default-deny (the child model): block everything except the
   *  apps the guardian allowed (`isWhitelisted`). Default true for children. */
  firewall?: boolean;
}

/** What `/parental/my-status` says about today's time. */
export interface TimeBudget {
  remainingMinutes?: number;
  extraMinutesToday?: number;
}

/**
 * Screen-time limits handed to the native service, which compares them with
 * today's usage every ~20 s (AppBlockUsage.kt). This used to be decided here, in
 * the snapshot; but JS only runs while WardYou is on screen, so a child inside
 * YouTube was never cut off (measured on the Redmi, 2026-12-21).
 *  - `total` (limit + extra granted) holds only on `day`; after midnight native
 *    falls back to `base`, without waiting for a sync;
 *  - `exhausted`: the server says today is over (it also sums other phones).
 */
export function usageLimitsFor(policy: PolicyDto | null, appRules: AppRuleDto[], budget: TimeBudget, day: string) {
  if (!policy?.isEnabled) return {};
  const base = policy.dailyScreenTimeLimitMinutes;
  const apps: Record<string, number> = {};
  for (const r of appRules) if (r.dailyLimitMinutes != null) apps[r.appPackageName] = r.dailyLimitMinutes;
  return {
    day,
    base,
    total: base + (budget.extraMinutesToday ?? 0),
    exhausted: budget.remainingMinutes != null && budget.remainingMinutes <= 0,
    apps,
    ...(policy.entertainmentDailyLimitMinutes != null ? { ent: policy.entertainmentDailyLimitMinutes } : {}),
  };
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// CLAUDE.md: DaysOfWeek bitmask, bit0=Mon...bit6=Sun. Date.getDay() is
// 0=Sun..6=Sat, so shift it to a Monday-indexed bit position.
function dayBit(date: Date): number {
  const mondayIndexed = (date.getDay() + 6) % 7;
  return 1 << mondayIndexed;
}

/**
 * Whether `now` (the DEVICE's own local clock — deliberately not evaluated
 * server-side, which would need a stored per-user timezone the schema doesn't
 * have) falls inside a start/end/daysOfWeek window. Handles windows that cross
 * midnight (e.g. a 22:00-07:00 sleep schedule).
 */
export function isWithinWindow(now: Date, startTime: string, endTime: string, daysOfWeek: number): boolean {
  const start = minutesOf(startTime);
  const end = minutesOf(endTime);
  if (start === end) return false;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todayBit = dayBit(now);

  if (start < end) {
    return (daysOfWeek & todayBit) !== 0 && nowMinutes >= start && nowMinutes < end;
  }

  // Overnight window: either it started today (and hasn't hit midnight yet)
  // or it started yesterday (by yesterday's days-of-week bit) and hasn't
  // reached its end time yet today.
  // By weekday, not "now minus 24 h": near a daylight-saving change that lands
  // two days back (or still today). Same rule in AppBlockTimeRules.kt.
  const yesterdayBit = todayBit === 1 ? 1 << 6 : todayBit >> 1;
  const startedToday = (daysOfWeek & todayBit) !== 0 && nowMinutes >= start;
  const continuesFromYesterday = (daysOfWeek & yesterdayBit) !== 0 && nowMinutes < end;
  return startedToday || continuesFromYesterday;
}

/**
 * Reduces the parental policy + app rules + sleep/block schedules into "what
 * should be blocked right this second" — evaluated against the device's own
 * clock so timezone is never a concern.
 *
 * Categories (decisions, 2026-12-20):
 *  - A category schedule (blockGames/Social/Video) takes matching apps out of
 *    the allow-list while it is active, in firewall mode too. A TEMPORARY allow
 *    ("liberar por N horas") still pierces it - same as it already pierces a
 *    hard block: the guardian explicitly handed that app out.
 *  - Daily / per-app / entertainment limits are not decided here (`usageLimitsFor`).
 */
/**
 * Epoch ms at which a REMOTE, TIMED pause ("pause for 30 min") should stop
 * hard-blocking, or `null` when there's nothing to expire (not paused, or an
 * indefinite pause with no duration — those only lift on an explicit Resume).
 *
 * Exists because `computeEnforcementState` above only produces a SNAPSHOT:
 * `policy.isRemotelyPaused` is a plain boolean, true for both an indefinite
 * pause and a timed one. On a child's phone (normally closed — see
 * enforcement.ts) nothing re-evaluates that snapshot once it's cached
 * natively, so a timed pause staying encoded as a bare boolean would never
 * self-lift: unlike sleep/block-all schedules (shipped as `hardBlockWindows`,
 * evaluated against the device clock every accessibility event) and unlike
 * temporary app allows (`tempAllowDeadlines`, same treatment), a pause
 * deadline had no native representation at all before this — the static
 * `blockAll` flag cached at the last sync would simply stay true past the
 * guardian's intended duration until the app happened to reopen. The caller
 * (enforcement.ts) ships this alongside the snapshot so the native side can
 * expire it on its own, the same way it already does for windows and allows.
 */
export function pauseDeadlineMillis(policy: PolicyDto | null): number | null {
  if (!policy?.isRemotelyPaused || !policy.pausedUntil) return null;
  const at = new Date(policy.pausedUntil).getTime();
  return Number.isFinite(at) ? at : null;
}

/**
 * The allow-list to hand to native: permanent allows only. Temporary ones go in
 * `tempAllowDeadlines`, which native already honours and expires by the clock.
 * They used to be mixed in, with native removing every package whose grant had
 * expired - so an app the guardian had ALWAYS allowed ended up blocked after a
 * "liberar por 1 hora" (asked when its time limit ran out).
 */
export function nativeAllowList(state: EnforcementDecision, policy: PolicyDto | null, appRules: AppRuleDto[]): string[] {
  const indefinitePause = !!policy?.isRemotelyPaused && !policy.pausedUntil;
  const temporaryOnly = new Set(
    appRules.filter((r) => r.allowedUntil && (!r.isWhitelisted || indefinitePause)).map((r) => r.appPackageName),
  );
  return [...state.whitelistedPackages.filter((p) => !temporaryOnly.has(p)), ...state.windowBlockedPackages];
}

export function computeEnforcementState(input: EnforcementInput, now: Date = new Date()): EnforcementDecision {
  const { policy, appRules, sleepSchedule, blockSchedules, firewall = false } = input;

  if (!policy || !policy.isEnabled) {
    return { enabled: false, blockAll: false, blockedPackages: [], whitelistedPackages: [WARDYOU_PACKAGE], windowBlockedPackages: [] };
  }

  // Temporary allow ("liberar por N horas"): usable until the deadline, no
  // matter the permanent whitelist state — and, below, it's the ONLY thing
  // that pierces a hard block, so the guardian can pause everything and still
  // hand out one app for a while.
  const tempAllowed = (r: AppRuleDto) => !!r.allowedUntil && new Date(r.allowedUntil) > now;

  const sleepActive =
    !!sleepSchedule?.isEnabled && isWithinWindow(now, sleepSchedule.startTime, sleepSchedule.endTime, sleepSchedule.daysOfWeek);

  const activeSchedules = blockSchedules.filter((s) => s.isEnabled && isWithinWindow(now, s.startTime, s.endTime, s.daysOfWeek));
  const scheduleBlockAll = activeSchedules.some((s) => s.blockAll);
  // Categories blocked by schedules active right now (native re-evaluates by clock).
  const blockedCategories = new Set<string>();
  for (const s of activeSchedules) {
    if (s.blockGames) blockedCategories.add("Games");
    if (s.blockSocial) blockedCategories.add("Social");
    if (s.blockVideo) blockedCategories.add("Video");
  }

  // A timed pause ("pausar por 30min") carries its own deadline (pausedUntil);
  // an indefinite one (guardian tapped Pause with no duration) doesn't.
  const indefinitePause = policy.isRemotelyPaused && !policy.pausedUntil;

  // Hard block (pause / sleep window / schedule):
  // the whitelist COLLAPSES to WardYou + temporary allows. The native service
  // lets whitelisted packages through even under blockAll, so leaving the
  // regular whitelist intact here would make "pause" a no-op for every app
  // the guardian ever allowed — the old behavior, and a real hole.
  const hardBlock = policy.isRemotelyPaused || sleepActive || scheduleBlockAll;
  // BUT collapsing unconditionally on every `hardBlock` bakes a snapshot into
  // the payload shipped to native (enforcement.ts) that only some of these
  // causes can self-expire: sleep windows and schedule-blockAll windows are
  // also shipped as `hardBlockWindows` and re-checked against the device
  // clock on every accessibility event (see AppBlockTimeRules), and — since
  // this fix — so is a TIMED pause deadline (`pauseDeadlineMillis`,
  // AppBlockTimeRules.isPauseActive). For those, native's own time check is
  // authoritative, so collapsing here would just go stale: once the window/
  // deadline passes, `AppBlockPrefs.isBlockAll` stays permanently true
  // (firewall mode always ships blockAll=true) and the STATIC collapsed
  // whitelist would keep excluding every normally-allowed app forever,
  // because nothing else ever un-collapses it — the app would stay
  // hard-blocked well past the window/pause ending, until the RN app happens
  // to reopen (which resyncs a fresh policy) or a push arrives. That was a
  // real, provable gap found 2026-09-11: a timed remote pause never lifted on
  // a closed child phone.
  //
  // An INDEFINITE pause has no such native time signal (it only lifts on an
  // explicit Resume), so there collapsing is still correct and necessary:
  // shipping the full whitelist would let a normally-allowed app straight through.
  const collapseWhitelist = indefinitePause;
  const scheduleBlocked = (r: AppRuleDto) => blockedCategories.has(r.appCategory);
  const whitelistedPackages = [
    WARDYOU_PACKAGE,
    ...appRules
      .filter((r) =>
        collapseWhitelist
          ? tempAllowed(r)
          : (r.isWhitelisted && !scheduleBlocked(r)) || tempAllowed(r),
      )
      .map((r) => r.appPackageName),
  ];
  // Out of the list ONLY because of a time window (see the field doc).
  const windowBlockedPackages = collapseWhitelist
    ? []
    : appRules
        .filter((r) => r.isWhitelisted && scheduleBlocked(r) && !tempAllowed(r))
        .map((r) => r.appPackageName);

  // Firewall (child model): default-deny — everything not allowed is blocked.
  // Otherwise the legacy blocklist: only explicitly blocked apps + the usual
  // block-all conditions above.
  const blockAll = firewall || hardBlock;

  const blockedPackages = firewall
    ? []
    : appRules
        .filter((r) => !r.isWhitelisted && !tempAllowed(r) && (r.isBlocked || blockedCategories.has(r.appCategory)))
        .map((r) => r.appPackageName);

  return { enabled: true, blockAll, blockedPackages, whitelistedPackages, windowBlockedPackages };
}
