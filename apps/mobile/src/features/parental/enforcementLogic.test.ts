import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isWithinWindow,
  computeEnforcementState,
  nativeAllowList,
  usageLimitsFor,
  pauseDeadlineMillis,
  categoryBlockWindows,
  packageCategoriesFor,
  isUncountedPackage,
  countableUsage,
  WARDYOU_PACKAGE,
} from "./enforcementLogic.ts";
import type { PolicyDto, AppRuleDto, SleepDto, BlockDto } from "./queries.ts";

// --- isWithinWindow ----------------------------------------------------

test("same-day window: inside range on an allowed day", () => {
  // 2026-07-09 is a Thursday (bit index 3 → 1<<3 = 8).
  const now = new Date(2026, 6, 9, 15, 30);
  assert.equal(isWithinWindow(now, "14:00", "18:00", 0b0111_1111), true);
});

test("same-day window: outside range", () => {
  const now = new Date(2026, 6, 9, 19, 0);
  assert.equal(isWithinWindow(now, "14:00", "18:00", 0b0111_1111), false);
});

test("same-day window: inside range but day bit not set", () => {
  const now = new Date(2026, 6, 9, 15, 30); // Thursday, bit 3
  const daysWithoutThursday = 0b0111_1111 & ~(1 << 3);
  assert.equal(isWithinWindow(now, "14:00", "18:00", daysWithoutThursday), false);
});

test("overnight window: active late at night (started today)", () => {
  const now = new Date(2026, 6, 9, 23, 0); // Thursday 23:00
  assert.equal(isWithinWindow(now, "22:00", "07:00", 0b0111_1111), true);
});

test("overnight window: active early morning (continues from yesterday)", () => {
  const now = new Date(2026, 6, 9, 5, 0); // Thursday 05:00 — window started Wednesday
  assert.equal(isWithinWindow(now, "22:00", "07:00", 0b0111_1111), true);
});

test("overnight window: not active mid-afternoon", () => {
  const now = new Date(2026, 6, 9, 14, 0);
  assert.equal(isWithinWindow(now, "22:00", "07:00", 0b0111_1111), false);
});

test("overnight window: yesterday's day bit gates the early-morning tail", () => {
  const now = new Date(2026, 6, 9, 5, 0); // Thursday 05:00
  const wednesdayBit = 1 << 2;
  const daysWithoutWednesday = 0b0111_1111 & ~wednesdayBit;
  assert.equal(isWithinWindow(now, "22:00", "07:00", daysWithoutWednesday), false);
});

test("zero-length window is never active", () => {
  const now = new Date(2026, 6, 9, 12, 0);
  assert.equal(isWithinWindow(now, "10:00", "10:00", 0b0111_1111), false);
});

// --- computeEnforcementState --------------------------------------------

const now = new Date(2026, 6, 9, 15, 0); // Thursday 15:00, no schedules active

function appRule(overrides: Partial<AppRuleDto> = {}): AppRuleDto {
  return {
    id: "r1",
    appPackageName: "com.example.app",
    appDisplayName: "Example",
    isBlocked: false,
    dailyLimitMinutes: null,
    isEmergencyAllowed: false,
    isWhitelisted: false,
    appCategory: "Other",
    ...overrides,
  };
}

const disabledPolicy: PolicyDto = {
  id: "p1",
  childUserId: "child1",
  managedByUserId: "parent1",
  dailyScreenTimeLimitMinutes: 120,
  isEnabled: false,
  blockAppInstall: false,
  entertainmentDailyLimitMinutes: null,
  isRemotelyPaused: false,
  blockedWebsites: [],
};

test("policy disabled → nothing blocked, WardYou still whitelisted", () => {
  const result = computeEnforcementState(
    { policy: disabledPolicy, appRules: [], sleepSchedule: null, blockSchedules: [] },
    now,
  );
  assert.deepEqual(result, { enabled: false, blockAll: false, blockedPackages: [], whitelistedPackages: [WARDYOU_PACKAGE], windowBlockedPackages: [] });
});

test("policy enabled, remote pause → blockAll regardless of schedules", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true, isRemotelyPaused: true };
  const result = computeEnforcementState(
    { policy, appRules: [], sleepSchedule: null, blockSchedules: [] },
    now,
  );
  assert.equal(result.blockAll, true);
});

test("explicit blocked app rule is blocked; whitelisted app rule is exempt", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true };
  const rules = [
    appRule({ appPackageName: "com.blocked.app", isBlocked: true }),
    appRule({ appPackageName: "com.whitelisted.app", isBlocked: true, isWhitelisted: true }),
    appRule({ appPackageName: "com.allowed.app", isBlocked: false }),
  ];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules: [] },
    now,
  );
  assert.equal(result.blockAll, false);
  assert.deepEqual(result.blockedPackages, ["com.blocked.app"]);
  assert.ok(result.whitelistedPackages.includes("com.whitelisted.app"));
});

test("sleep schedule active → blockAll", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true };
  const sleepSchedule: SleepDto = { id: "s1", isEnabled: true, startTime: "14:00", endTime: "16:00", daysOfWeek: 0b0111_1111 };
  const result = computeEnforcementState(
    { policy, appRules: [], sleepSchedule, blockSchedules: [] },
    now,
  );
  assert.equal(result.blockAll, true);
});

test("active block-schedule category blocks matching apps without blockAll", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true };
  const blockSchedules: BlockDto[] = [
    {
      id: "b1",
      name: "No games after school",
      isEnabled: true,
      startTime: "14:00",
      endTime: "16:00",
      daysOfWeek: 0b0111_1111,
      blockAll: false,
      blockGames: true,
      blockSocial: false,
      blockVideo: false,
    },
  ];
  const rules = [appRule({ appPackageName: "com.games.app", appCategory: "Games" }), appRule({ appPackageName: "com.other.app", appCategory: "Other" })];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules },
    now,
  );
  assert.equal(result.blockAll, false);
  assert.deepEqual(result.blockedPackages, ["com.games.app"]);
});

// --- firewall / default-deny (child model) ---

test("firewall: blockAll baseline, only allowed apps whitelisted", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true };
  const rules = [
    appRule({ appPackageName: "com.allowed.app", isWhitelisted: true }),
    appRule({ appPackageName: "com.other.app", isWhitelisted: false }),
  ];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true },
    now,
  );
  assert.equal(result.blockAll, true); // default-deny
  assert.deepEqual(result.blockedPackages, []); // moot in firewall mode
  assert.ok(result.whitelistedPackages.includes("com.allowed.app"));
  assert.ok(!result.whitelistedPackages.includes("com.other.app"));
});

// --- temporary allow (allowedUntil) + hard-block whitelist collapse -------

test("temporary allow: active deadline whitelists a non-allowed app", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true };
  const inOneHour = new Date(now.getTime() + 60 * 60_000).toISOString();
  const rules = [appRule({ appPackageName: "com.youtube", allowedUntil: inOneHour })];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true },
    now,
  );
  assert.ok(result.whitelistedPackages.includes("com.youtube"));
});

test("temporary allow: expired deadline does nothing", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true };
  const anHourAgo = new Date(now.getTime() - 60 * 60_000).toISOString();
  const rules = [appRule({ appPackageName: "com.youtube", allowedUntil: anHourAgo })];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true },
    now,
  );
  assert.ok(!result.whitelistedPackages.includes("com.youtube"));
});

test("hard block (remote pause) collapses the whitelist to WardYou only", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true, isRemotelyPaused: true };
  const rules = [appRule({ appPackageName: "com.allowed.app", isWhitelisted: true })];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true },
    now,
  );
  assert.equal(result.blockAll, true);
  // The native service lets whitelisted packages through blockAll — so the
  // pause is only real if the whitelist shrinks to WardYou.
  assert.deepEqual(result.whitelistedPackages, [WARDYOU_PACKAGE]);
});

test("temporary allow pierces a hard block (pause + liberar por 1h)", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true, isRemotelyPaused: true };
  const inOneHour = new Date(now.getTime() + 60 * 60_000).toISOString();
  const rules = [
    appRule({ appPackageName: "com.whatsapp", allowedUntil: inOneHour }),
    appRule({ appPackageName: "com.allowed.app", isWhitelisted: true }),
  ];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true },
    now,
  );
  assert.ok(result.whitelistedPackages.includes("com.whatsapp")); // guardian's explicit exception
  assert.ok(!result.whitelistedPackages.includes("com.allowed.app")); // paused like everything else
});

// --- pauseDeadlineMillis (timed-pause native self-expiry input) ---------
//
// Regression coverage for a real gap found 2026-09-11: a remote pause with a
// duration ("pausar por 30min") only auto-lifted server-side, lazily, the
// next time something queried the policy — which never happens on a closed
// child phone. Sleep windows and temporary allows already ship an absolute
// deadline to the native AccessibilityService so it can self-expire them
// against the device clock with the app closed; a timed pause had no
// equivalent. This is the pure half of the fix: enforcement.ts forwards this
// value to AppBlock.setEnforcementState as `pauseUntilMillis`.

test("pauseDeadlineMillis: no policy → null", () => {
  assert.equal(pauseDeadlineMillis(null), null);
});

test("pauseDeadlineMillis: not paused → null even with a stale pausedUntil", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true, isRemotelyPaused: false, pausedUntil: new Date(now.getTime() + 60_000).toISOString() };
  assert.equal(pauseDeadlineMillis(policy), null);
});

test("pauseDeadlineMillis: indefinite pause (no pausedUntil) → null — nothing to self-expire", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true, isRemotelyPaused: true, pausedUntil: null };
  assert.equal(pauseDeadlineMillis(policy), null);
});

test("pauseDeadlineMillis: timed pause → the deadline as epoch ms", () => {
  const until = new Date(now.getTime() + 30 * 60_000);
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true, isRemotelyPaused: true, pausedUntil: until.toISOString() };
  assert.equal(pauseDeadlineMillis(policy), until.getTime());
});

// --- whitelist collapse: only for hard-block causes native can't self-check ---
//
// Regression coverage for the other half of the 2026-09-11 timed-pause fix:
// `whitelistedPackages` is shipped verbatim to the native AccessibilityService
// (enforcement.ts) and is the ONLY thing standing between "hard-blocked" and
// "normally allowed" once native's own time check (isHardBlockActive /
// isPauseActive) says a window/deadline has passed. Collapsing it for a cause
// native can independently re-check (sleep window, schedule block-all window,
// a TIMED pause) bakes in a stale snapshot that never un-collapses on a
// closed app. Collapsing it for a cause native CANNOT re-check (an
// INDEFINITE pause, or the daily limit being exhausted — no deadline exists
// for either) is still correct and necessary.

test("timed pause (has a deadline) does NOT collapse the whitelist — native's own clock check gates it", () => {
  const until = new Date(now.getTime() + 30 * 60_000).toISOString();
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true, isRemotelyPaused: true, pausedUntil: until };
  const rules = [appRule({ appPackageName: "com.allowed.app", isWhitelisted: true })];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true },
    now,
  );
  assert.equal(result.blockAll, true); // firewall mode: still true, native gates per-package
  assert.ok(result.whitelistedPackages.includes("com.allowed.app"));
});

test("indefinite pause (no deadline) still collapses the whitelist — nothing for native to self-check", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true, isRemotelyPaused: true, pausedUntil: null };
  const rules = [appRule({ appPackageName: "com.allowed.app", isWhitelisted: true })];
  const result = computeEnforcementState(
    { policy, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true },
    now,
  );
  assert.ok(!result.whitelistedPackages.includes("com.allowed.app"));
});

// --- category schedules in FIREWALL mode (child model) ---

function categorySchedule(over: Partial<BlockDto> = {}): BlockDto {
  return {
    id: "b1",
    name: "Hora do estudo",
    isEnabled: true,
    startTime: "14:00",
    endTime: "16:00", // `now` (15:00) is inside
    daysOfWeek: 0b0111_1111,
    blockAll: false,
    blockGames: false,
    blockSocial: false,
    blockVideo: false,
    ...over,
  } as BlockDto;
}

const firewallPolicy: PolicyDto = { ...disabledPolicy, isEnabled: true };
const inOneHourIso = new Date(now.getTime() + 60 * 60_000).toISOString();

test("firewall + horario blockGames: jogo LIBERADO sai da whitelist durante o horario", () => {
  const rules = [
    appRule({ appPackageName: "com.game", appCategory: "Games", isWhitelisted: true }),
    appRule({ appPackageName: "com.docs", appCategory: "Productivity", isWhitelisted: true }),
  ];
  const r = computeEnforcementState(
    { policy: firewallPolicy, appRules: rules, sleepSchedule: null, blockSchedules: [categorySchedule({ blockGames: true })], firewall: true },
    now,
  );
  assert.ok(!r.whitelistedPackages.includes("com.game"));
  assert.ok(r.whitelistedPackages.includes("com.docs"));
  // ...e vai para a lista que o nativo reavalia pelo relogio.
  assert.deepEqual(r.windowBlockedPackages, ["com.game"]);
});

test("firewall + horario fora da janela: jogo liberado continua liberado", () => {
  const rules = [appRule({ appPackageName: "com.game", appCategory: "Games", isWhitelisted: true })];
  const outside = categorySchedule({ blockGames: true, startTime: "18:00", endTime: "20:00" });
  const r = computeEnforcementState(
    { policy: firewallPolicy, appRules: rules, sleepSchedule: null, blockSchedules: [outside], firewall: true },
    now,
  );
  assert.ok(r.whitelistedPackages.includes("com.game"));
  assert.deepEqual(r.windowBlockedPackages, []);
});

test("firewall + horario blockVideo/blockSocial so atinge a propria categoria", () => {
  const rules = [
    appRule({ appPackageName: "com.yt", appCategory: "Video", isWhitelisted: true }),
    appRule({ appPackageName: "com.ig", appCategory: "Social", isWhitelisted: true }),
    appRule({ appPackageName: "com.game", appCategory: "Games", isWhitelisted: true }),
  ];
  const r = computeEnforcementState(
    { policy: firewallPolicy, appRules: rules, sleepSchedule: null, blockSchedules: [categorySchedule({ blockVideo: true })], firewall: true },
    now,
  );
  assert.ok(!r.whitelistedPackages.includes("com.yt"));
  assert.ok(r.whitelistedPackages.includes("com.ig"));
  assert.ok(r.whitelistedPackages.includes("com.game"));
});

test("liberacao temporaria fura o horario de categoria (decisao: igual a um hard block)", () => {
  const rules = [appRule({ appPackageName: "com.game", appCategory: "Games", isWhitelisted: false, allowedUntil: inOneHourIso })];
  const r = computeEnforcementState(
    { policy: firewallPolicy, appRules: rules, sleepSchedule: null, blockSchedules: [categorySchedule({ blockGames: true })], firewall: true },
    now,
  );
  assert.ok(r.whitelistedPackages.includes("com.game"));
  assert.deepEqual(r.windowBlockedPackages, []);
});

test("windowBlockedPackages nao inclui app que ja estava fora (nao liberado)", () => {
  const rules = [appRule({ appPackageName: "com.game", appCategory: "Games", isWhitelisted: false })];
  const r = computeEnforcementState(
    { policy: firewallPolicy, appRules: rules, sleepSchedule: null, blockSchedules: [categorySchedule({ blockGames: true })], firewall: true },
    now,
  );
  assert.deepEqual(r.windowBlockedPackages, []);
});

test("categoryBlockWindows / packageCategoriesFor montam o que o nativo avalia", () => {
  const blocks = [
    categorySchedule({ blockGames: true, blockVideo: true }),
    categorySchedule({ id: "b2", blockAll: true, blockGames: true }), // vai por hardBlockWindows
    categorySchedule({ id: "b3", isEnabled: false, blockGames: true }),
    categorySchedule({ id: "b4" }), // sem categoria
  ];
  assert.deepEqual(categoryBlockWindows(blocks), [{ s: 840, e: 960, d: 127, c: ["Games", "Video"] }]);
  assert.deepEqual(
    packageCategoriesFor([
      appRule({ appPackageName: "a", appCategory: "Games" }),
      appRule({ appPackageName: "b", appCategory: "Other" }),
      appRule({ appPackageName: "c", appCategory: "Audio" }),
    ]),
    { a: "Games" },
  );
});

// --- limites de tempo: o JS so entrega os numeros, quem corta e o nativo ---

test("usageLimitsFor: total do dia inclui o extra; base e o que vale depois da meia-noite", () => {
  const policy: PolicyDto = { ...firewallPolicy, dailyScreenTimeLimitMinutes: 120, entertainmentDailyLimitMinutes: 60 };
  const rules = [appRule({ appPackageName: "com.youtube", dailyLimitMinutes: 30 }), appRule({ appPackageName: "com.books" })];
  assert.deepEqual(usageLimitsFor(policy, rules, { remainingMinutes: 45, extraMinutesToday: 15 }, "2026-12-21"), {
    day: "2026-12-21",
    base: 120,
    total: 135,
    exhausted: false,
    apps: { "com.youtube": 30 },
    ent: 60,
  });
});

test("usageLimitsFor: servidor diz que acabou -> exhausted; sem dado do servidor nao inventa bloqueio", () => {
  const r = usageLimitsFor(firewallPolicy, [], { remainingMinutes: 0 }, "2026-12-21");
  assert.ok("exhausted" in r && r.exhausted === true && !("ent" in r));
  const unknown = usageLimitsFor(firewallPolicy, [], {}, "2026-12-21");
  assert.ok("exhausted" in unknown && unknown.exhausted === false);
  assert.deepEqual(usageLimitsFor(disabledPolicy, [], { remainingMinutes: 0 }, "2026-12-21"), {});
});

test("limite de tempo estourado NAO encolhe a whitelist entregue ao nativo (senao nao voltaria a meia-noite)", () => {
  const rules = [appRule({ appPackageName: "com.youtube", isWhitelisted: true, dailyLimitMinutes: 0 })];
  const r = computeEnforcementState(
    { policy: firewallPolicy, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true },
    now,
  );
  assert.ok(r.whitelistedPackages.includes("com.youtube"));
});

// --- tempo de tela: launcher & cia nao contam (bug de campo 2026-12-20) ---

test("launcher, Configuracoes, systemui e WardYou nao contam como tempo de tela", () => {
  for (const p of ["com.miui.home", "com.android.launcher3", "com.sec.android.app.launcher", "com.google.android.apps.nexuslauncher", "com.android.settings", "com.android.systemui", "android", WARDYOU_PACKAGE]) {
    assert.equal(isUncountedPackage(p), true, p);
  }
  for (const p of ["com.google.android.youtube", "com.miui.calculator", "com.android.chrome", "com.supercell.clashofclans"]) {
    assert.equal(isUncountedPackage(p), false, p);
  }
});

test("caso do campo: 93 min no Redmi (90 launcher + 2 settings + 1 calculadora) viram 1 min", () => {
  const usage = [
    { packageName: "com.miui.home", minutes: 90 },
    { packageName: "com.android.settings", minutes: 2 },
    { packageName: "com.miui.calculator", minutes: 1 },
  ];
  assert.equal(countableUsage(usage).reduce((s, u) => s + u.minutes, 0), 1);
});

// --- lista entregue ao nativo: liberacao com prazo nao derruba a permanente ---

test("nativeAllowList: app sempre liberado continua na lista mesmo com 'liberar por 1h'; so-temporario fica fora", () => {
  const policy: PolicyDto = { ...disabledPolicy, isEnabled: true };
  const until = new Date(now.getTime() + 60 * 60_000).toISOString();
  const rules = [
    appRule({ appPackageName: "com.youtube", isWhitelisted: true, allowedUntil: until }),
    appRule({ appPackageName: "com.whatsapp", allowedUntil: until }),
  ];
  const list = (p: PolicyDto) =>
    nativeAllowList(computeEnforcementState({ policy: p, appRules: rules, sleepSchedule: null, blockSchedules: [], firewall: true }, now), p, rules);
  assert.deepEqual(list(policy), [WARDYOU_PACKAGE, "com.youtube"]);
  // Pausa sem prazo: vencida a liberacao, nada alem do WardYou pode passar.
  assert.deepEqual(list({ ...policy, isRemotelyPaused: true }), [WARDYOU_PACKAGE]);
});
