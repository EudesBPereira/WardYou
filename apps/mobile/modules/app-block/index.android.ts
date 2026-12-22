import { Linking } from "react-native";
import { requireNativeModule } from "expo-modules-core";

export interface EnforcementState {
  enabled: boolean;
  blockAll: boolean;
  blockedPackages: string[];
  whitelistedPackages: string[];
  /** Sleep/block-all windows as `[{s,e,d}]` (minutes since midnight, days
   *  bitmask bit0=Mon), re-evaluated natively so they fire with the app closed. */
  hardBlockWindowsJson?: string;
  /** `{"com.pkg": epochMs}` temporary allows — expired natively, so a grant
   *  can't become permanent just because the app was never reopened. */
  tempAllowsJson?: string;
  /** Epoch ms deadline of a TIMED remote pause ("pausar por 30min"), as a
   *  string ("0" / absent = no deadline to self-expire — either not paused,
   *  or an indefinite pause that only lifts on an explicit Resume). Checked
   *  against the device clock on every accessibility event so a closed
   *  child phone doesn't stay paused past the guardian's intended duration. */
  pauseUntilMillis?: string;
  /** Domains to block inside a recognized mobile browser (address-bar text
   *  read via AccessibilityService — see AppBlockAccessibilityService.kt /
   *  AppBlockWebsiteRules.kt). Best-effort: covers Chrome, Firefox, Edge,
   *  Samsung Internet and a generic fallback for other browsers, by reading
   *  what's typed in the address bar; does NOT reach a private/incognito tab
   *  reliably (unverified on-device), an in-app webview (e.g. a link opened
   *  inside Instagram), or a browser this heuristic fails to recognize. */
  blockedWebsites?: string[];
  /** "Bloquear conteudo adulto": ~950k domains shipped in the APK plus
   *  explicit-search detection (AppBlockAdultFilter.kt). Absent on an older APK. */
  blockAdultContent?: boolean;
  /** `[{s,e,d,c:["Games",...]}]` category-block schedule windows, evaluated
   *  natively by the device clock (AppBlockTimeRules.categoryBlockedPackages):
   *  while one is active, the whitelisted apps of those categories are not
   *  allowed. Absent on an older APK. */
  categoryWindowsJson?: string;
  /** `{"com.pkg":"Games"}` category of each rule, for the windows above. */
  packageCategoriesJson?: string;
  /** Daily / per-app / entertainment limits, compared natively with today's
   *  usage (AppBlockUsage.kt). Built by `usageLimitsFor`. */
  usageLimitsJson?: string;
}

export interface UsageItem {
  packageName: string;
  minutes: number;
  /** Friendly app name resolved natively (PackageManager label, same
   *  resolver as `InstalledApp.label`), falling back to a humanized guess —
   *  never the raw package. */
  label: string;
}

export interface InstalledApp {
  packageName: string;
  label: string;
  /** ApplicationInfo.category mapped to the app's vocabulary: "Games" | "Social"
   *  | "Video" (these drive category schedules / the entertainment limit) |
   *  "Audio" | "Image" | "News" | "Maps" | "Productivity" | "Accessibility" |
   *  "Other". Absent on an APK built before 2026-12-20. */
  category?: string;
}

/**
 * Three-state (plus "unknown") health of the enforcement AccessibilityService.
 *
 * `unknown` is deliberately NOT folded into "off": see the `accessibilityStatus`
 * note in AppBlockModule.kt. Announcing "protection is off" when the honest
 * answer is "I couldn't check" trains people to dismiss the warning, and then
 * it is worth nothing on the day protection really is down.
 */
export type AccessibilityStatus =
  /** Granted by the user AND actually bound/running. */
  | "running"
  /** Granted, but the enforcer is not running (crashed service) - dangerous:
   *  the OS toggle still reads "on" while nothing is being enforced. */
  | "granted_not_running"
  /** Never granted, or the user turned it off. */
  | "not_granted"
  /** Could not measure. Not a claim about protection either way. */
  | "unknown";

interface AppBlockNativeModule {
  isAccessibilityServiceEnabled(): boolean;
  /** Added 2026-09-11; absent on an older APK - see nativeLog(). */
  nativeLog?(tag: string, message: string): void;
  setLanguage?(lang: string): void;
  /** Added 2026-09-11; absent on an APK built before that - see
   *  getAccessibilityStatus() for the fallback. */
  accessibilityStatus?(): string;
  openAccessibilitySettings(): void;
  setEnforcementState(state: EnforcementState): void;
  hasUsageAccess(): boolean;
  openUsageAccessSettings(): void;
  getUsageTodayJson(): string;
  /** Added 2026-12-21. "" = could not measure. */
  getUsageOnDayJson?(daysAgo: number): string;
  getInstalledAppsJson(): string;
  canLockScreen(): boolean;
  lockScreen(): boolean;
  /** Added 2026-09-12; absent on an APK built before that — see startSiren(). */
  startSiren?(): boolean;
  /** Added 2026-09-13 (janela de arrependimento do antifurto). */
  startSirenDelayed?(delayMs: number): boolean;
  stopSiren?(): void;
  isSirenPlaying?(): boolean;
  setOfflineReleaseUntil?(untilMillis: number): boolean;
  getOfflineReleaseUntil?(): number;
  testSiren?(durationMs: number, volumeFraction: number): SirenTestResult;
  /** Added 2026-12-19 ("Sinal Alto"). Ausentes num APK anterior. */
  startRing?(
    ringId: string,
    title: string,
    body: string,
    stopLabel: string,
    deepLink: string,
    durationMs: number,
  ): RingStartResult;
  stopRing?(): boolean;
  isRinging?(): boolean;
  /** Added 2026-09-13 (Fase 2 nativa do antifurto — ver
   *  AppBlockAntifurtoService.kt). Ausente num APK anterior a essa data. */
  setAntifurtoArmed?(armed: boolean): void;
  isAntifurtoArmed?(): boolean;
  setAntifurtoSoundEnabled?(enabled: boolean): void;
  /** Added 2026-12-06 (SOS nativo do antifurto, sem JS). Ausente num APK anterior. */
  setAntifurtoRemote?(baseUrl: string, token: string, expiresAtMs: number): void;
  clearAntifurtoRemote?(): void;
  hasAntifurtoRemote?(): boolean;
  canScheduleExactAlarms(): boolean;
  requestScheduleExactAlarm(): void;
  /** Added 2026-12-06; absent on an older APK. */
  canUseFullScreenIntent?(): boolean;
  requestFullScreenIntentPermission?(): void;
  isDeviceSecure?(): boolean;
  isIgnoringBatteryOptimizations(): boolean;
  requestIgnoreBatteryOptimizations(): void;
  isAggressiveOem(): boolean;
  openAutostartSettings(): void;
  autostartState?(): string;
  openAppSettings(): void;
  openLocationSettings(): void;
  pendingRequestsJson?(): string;
  ackPendingRequest?(id: string): void;
  lastOverlayResultJson(): string;
  canDrawOverlays(): boolean;
  requestOverlayPermission(): void;
  isDeviceAdminActive(): boolean;
  requestDeviceAdmin(): void;
  /** Added 2026-12-06; absent on an older APK. */
  requestDeviceAdminForAntifurto?(): void;
  /** Added 2026-12-06 (hibernacao); absent on an older APK. */
  isExemptFromHibernation?(): boolean;
  openHibernationSettings?(): void;
  consumeAntifurtoNonce?(nonce: string | null): boolean;
  setLocationControlActive?(active: boolean): void;
  /** Added 2026-12-11 (alertas de zona pela Geofencing API, sem FGS 24 h — ver
   *  AppBlockGeofence.kt). Ausentes num APK anterior. */
  syncGeofences?(planJson: string): Promise<string>;
  setGeofenceRemote?(baseUrl: string, token: string, expiresAtMs: number): void;
  clearGeofenceRemote?(): void;
  geofenceRemoteExpiresAt?(): number;
  geofenceStatus?(): string;
  consumeAdminDisabledFlag(): boolean;
  addListener?(eventName: string, listener: () => void): { remove(): void };
}

export interface OverlayDiagnostic {
  /** "a11y-overlay" | "app-overlay" | "failed: ..." */
  result: string;
  /** epoch ms of the last attempt */
  at: number;
}

export interface PendingBlockRequest {
  id: string;
  /** Epoch ms of the tap. */
  at: number;
  type: "access" | "extra";
  packageName?: string;
  label?: string;
  minutes?: number;
}

// Only unavailable if the dev client / APK was built before this module was
// added (i.e. needs a fresh `expo prebuild` + native rebuild, not just a JS
// bundle push) — never throw for that, just behave as if disabled.
let nativeModule: AppBlockNativeModule | null = null;
try {
  nativeModule = requireNativeModule<AppBlockNativeModule>("AppBlock");
} catch {
  nativeModule = null;
}

const ACCESSIBILITY_STATUSES: AccessibilityStatus[] = [
  "running",
  "granted_not_running",
  "not_granted",
  "unknown",
];

export function getAccessibilityStatus(): AccessibilityStatus {
  try {
    // Native module missing entirely (an APK built before this module
    // existed): there is no way to look, so say exactly that.
    if (!nativeModule) return "unknown";
    if (typeof nativeModule.accessibilityStatus === "function") {
      const raw = nativeModule.accessibilityStatus();
      return (ACCESSIBILITY_STATUSES as string[]).includes(raw)
        ? (raw as AccessibilityStatus)
        : "unknown";
    }
    // APK predates accessibilityStatus: the old boolean is all we have. Its
    // `false` genuinely is ambiguous, but reporting every such device as
    // "unknown" would silence a real "turn it on" prompt, so the old meaning
    // is kept for old binaries only.
    return nativeModule.isAccessibilityServiceEnabled() ? "running" : "not_granted";
  } catch {
    return "unknown";
  }
}

/** Legacy boolean. `true` only for a service proven to be running - an
 *  unverifiable measurement reads as `false` here, so prefer
 *  getAccessibilityStatus() anywhere the answer is shown to a human or sent
 *  to the guardian. */
export function isAccessibilityServiceEnabled(): boolean {
  return getAccessibilityStatus() === "running";
}

/**
 * Escreve uma linha no logcat de forma SINCRONA, via JSI.
 *
 * Existe porque `console.warn` nao serve para medir a tarefa headless: quando
 * a Activity esta em pausa e a tarefa headless do expo-task-manager nao
 * chegou a iniciar, o JavaTimerManager do React Native suspende todos os
 * timers do JS -- promises param de resolver e qualquer instrumento que
 * dependa de `await` (o nosso storage, por exemplo) emudece exatamente no
 * momento que a gente precisa observar. Uma `Function` de modulo Expo e uma
 * chamada direta: nao passa por timer nem por fila assincrona.
 *
 * (Correcao de leitura, para o registro: o `console.log` NAO e removido neste
 * projeto -- nao ha `transform-remove-console` no babel.config.js, e linhas
 * `ReactNativeJS` aparecem no logcat normalmente. O silencio que observamos em
 * campo nao era o log sendo apagado; era o codigo depois do primeiro `await`
 * nunca chegando a rodar.)
 *
 * Best-effort: em APK antigo, iOS ou web cai no `console.warn`.
 */
export function nativeLog(tag: string, message: string): void {
  try {
    if (nativeModule && typeof nativeModule.nativeLog === "function") {
      nativeModule.nativeLog(tag, message);
      return;
    }
  } catch {
    /* cai no console abaixo */
  }
  console.warn(`${tag} ${message}`);
}

/** Language for the texts native code writes on its own (block panel, fixed
 *  notices, siren). Call on every start and on every change. */
export function setLanguage(lang: string): void {
  try {
    nativeModule?.setLanguage?.(lang);
  } catch {
    /* the phone's language stays */
  }
}

export function openAccessibilitySettings(): void {
  try {
    if (nativeModule) {
      nativeModule.openAccessibilitySettings();
      return;
    }
  } catch {
    /* fall through to the Linking fallback */
  }
  // Native module unavailable (stale APK, load failure): still land the user
  // on the right OS screen instead of a button that visibly does nothing.
  Linking.sendIntent("android.settings.ACCESSIBILITY_SETTINGS").catch(() => {
    Linking.openSettings().catch(() => {});
  });
}

export function setEnforcementState(state: EnforcementState): void {
  try {
    nativeModule?.setEnforcementState(state);
  } catch {
    /* best-effort — enforcement resumes next successful sync */
  }
}

export function hasUsageAccess(): boolean {
  try {
    return nativeModule?.hasUsageAccess() ?? false;
  } catch {
    return false;
  }
}

export function openUsageAccessSettings(): void {
  try {
    nativeModule?.openUsageAccessSettings();
  } catch {
    /* best-effort */
  }
}

/** Per-app foreground minutes since local midnight (empty if no access). */
export function getUsageToday(): UsageItem[] {
  try {
    const json = nativeModule?.getUsageTodayJson() ?? "[]";
    const parsed = JSON.parse(json) as UsageItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** A past local day (1 = yesterday), or null when it could not be measured. */
export function getUsageOnDay(daysAgo: number): UsageItem[] | null {
  try {
    const json = nativeModule?.getUsageOnDayJson?.(daysAgo);
    return json ? (JSON.parse(json) as UsageItem[]) : null;
  } catch {
    return null;
  }
}

/** Launchable apps installed on this device (package + display label). */
export function getInstalledApps(): InstalledApp[] {
  try {
    const json = nativeModule?.getInstalledAppsJson() ?? "[]";
    const parsed = JSON.parse(json) as InstalledApp[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Whether the antifurto screen lock can work right now: the Device Admin
 *  (force-lock) is active -- the path the Modo Guarda asks for (D10) -- or, on a
 *  child device, the accessibility service is already bound (Android 9+). */
export function canLockScreen(): boolean {
  try {
    return nativeModule?.canLockScreen() ?? false;
  } catch {
    return false;
  }
}

/** Lock the device like the power button (owner's biometrics/PIN to unlock).
 *  Returns false when the accessibility service isn't available. */
export function lockScreen(): boolean {
  try {
    return nativeModule?.lockScreen() ?? false;
  } catch {
    return false;
  }
}

/**
 * Starts the native anti-theft siren (STREAM_ALARM, AppBlockSirenPlayer) and
 * does NOT return until MediaPlayer.prepare()+start() have actually
 * completed — see AppBlockSirenPlayer.kt for why this is synchronous and why
 * it replaced the JS/expo-audio siren (2026-09-12 field report: intermittent
 * no-sound, plus no defense against the physical volume-down button, which
 * the native side now re-asserts against in a loop that survives the screen
 * lock and the RN JS timers pausing).
 *
 * Callers that also lock the screen (see AntifurtoAlarmOverlay.tsx) MUST
 * wait for this to return before scheduling the lock — that ordering is the
 * whole fix for the intermittent "bloqueou mas não tocou" report.
 *
 * Returns false if the native module predates this function (stale APK) or
 * if MediaPlayer failed to start (e.g. missing bundled resource) — callers
 * should still proceed with the lock in that case; the siren is a secondary
 * signal, not a precondition for Fase 2's "trava real".
 */
export function startSiren(): boolean {
  try {
    return nativeModule?.startSiren?.() ?? false;
  } catch {
    return false;
  }
}
/**
 * Arms the native siren to start after `delayMs` — the anti-theft grace
 * window. The foreground service comes up immediately (keeping the process
 * alive and out of the thief's reach while the screen is already locked);
 * only the audio waits.
 *
 * The delay is NATIVE on purpose: snatch detection locks the screen at once,
 * which backgrounds the Activity, and Android can pause RN's JS timers
 * (confirmed on this project 2026-09-12). A countdown owned by the JS
 * component could freeze mid-theft and the siren would never sound.
 *
 * Returns true when ARMED (or already sounding) — not "audible now", unlike
 * startSiren(). Cancel with stopSiren(). False means the native module
 * predates this function (stale APK); callers should fall back to
 * startSiren() so an old build still screams, just without the grace window.
 */
export function startSirenDelayed(delayMs: number): boolean {
  try {
    return nativeModule?.startSirenDelayed?.(delayMs) ?? false;
  } catch {
    return false;
  }
}


export type SirenTestResult = "playing" | "silenced" | "busy" | "failed" | "unsupported";

/**
 * Botao "Testar sirene": toca o MESMO audio no MESMO STREAM_ALARM do disparo
 * real, mas em `volumeFraction` do maximo e por `durationMs` (fim automatico,
 * volume do dono devolvido). "silenced" = tocou, mas o aparelho esta em
 * silencio total (nem alarme se ouve). "busy" = a sirene real esta ativa.
 * "unsupported" = APK anterior a esta funcao.
 */
export function testSiren(durationMs: number, volumeFraction: number): SirenTestResult {
  try {
    return nativeModule?.testSiren?.(durationMs, volumeFraction) ?? "unsupported";
  } catch {
    return "failed";
  }
}

export type RingStartResult = "playing" | "silenced" | "busy" | "failed" | "unsupported";

/**
 * "Sinal Alto": toca ESTE aparelho porque um responsavel pediu. Mesma sirene
 * nativa (STREAM_ALARM: nao cala no silencioso), volume no maximo, ate
 * `durationMs` (o nativo para sozinho, teto 5-60 s) ou ate stopRing(). Mostra
 * uma notificacao com `title`/`body` (quem esta chamando) e o botao `stopLabel`;
 * `deepLink` e o que o toque nela abre. SINCRONO (como startSiren): o retorno e
 * o RESULTADO do som -- "silenced" = tocou mas o aparelho esta em silencio
 * total; "busy" = o alarme do antifurto ja esta tocando; "unsupported" = APK
 * anterior a esta funcao.
 */
export function startRing(
  ringId: string,
  title: string,
  body: string,
  stopLabel: string,
  deepLink: string,
  durationMs: number,
): RingStartResult {
  try {
    return nativeModule?.startRing?.(ringId, title, body, stopLabel, deepLink, durationMs) ?? "unsupported";
  } catch {
    return "failed";
  }
}

/** Para o toque do "Sinal Alto". false = nao havia toque (ou o antifurto assumiu o som). */
export function stopRing(): boolean {
  try {
    return nativeModule?.stopRing?.() ?? false;
  } catch {
    return false;
  }
}

/** O "Sinal Alto" esta tocando agora? */
export function isRinging(): boolean {
  try {
    return nativeModule?.isRinging?.() ?? false;
  } catch {
    return false;
  }
}

/** Stops the native siren and abandons its audio focus/foreground service.
 *  Safe to call even if the siren was never started. */
export function stopSiren(): void {
  try {
    nativeModule?.stopSiren?.();
  } catch {
    /* best-effort */
  }
}

/** Offline release code: every app free until `untilMillis` (0 clears). False
 *  when the native side did not store it (old APK, no context). */
export function setOfflineReleaseUntil(untilMillis: number): boolean {
  try {
    return nativeModule?.setOfflineReleaseUntil?.(untilMillis) ?? false;
  } catch {
    return false;
  }
}

export function getOfflineReleaseUntil(): number {
  try {
    return nativeModule?.getOfflineReleaseUntil?.() ?? 0;
  } catch {
    return 0;
  }
}

/** True only while the native MediaPlayer is actually playing the siren. */
export function isSirenPlaying(): boolean {
  try {
    return nativeModule?.isSirenPlaying?.() ?? false;
  } catch {
    return false;
  }
}

/**
 * Arms/disarms the NATIVE antifurto detector (AppBlockAntifurtoService,
 * Fase 2 — 2026-09-13): a foreground service that watches the accelerometer
 * on its own, independent of the JS runtime, so "Modo Guarda" keeps working
 * with the screen off and the app closed — the one scenario the old JS-only
 * detector (useRushDetection.ts) could never cover. Mirrors the flag into
 * SharedPreferences (see AppBlockPrefs) so AppBlockBootReceiver can also
 * restore it after a reboot, same as parental enforcement.
 *
 * Call this every time the "Modo Guarda" toggle changes (see sos.tsx) — the
 * JS Zustand store (src/stores/antifurto.ts) stays the source of truth for
 * the UI, this just keeps the native copy from drifting. Best-effort: an APK
 * built before this function existed silently no-ops (the old foreground-
 * only JS detection still runs as the fallback — see useRushDetection.ts).
 */
export function setAntifurtoArmed(armed: boolean): void {
  try {
    nativeModule?.setAntifurtoArmed?.(armed);
  } catch {
    /* best-effort */
  }
}

/** Reads back the native antifurto armed flag (mostly for diagnostics —
 *  the JS store is the UI source of truth). False on a stale APK. */
export function isAntifurtoArmed(): boolean {
  try {
    return nativeModule?.isAntifurtoArmed?.() ?? false;
  } catch {
    return false;
  }
}

/** Mirrors the "Sirene do antifurto" toggle into the native prefs so a
 *  detection fired by AppBlockAntifurtoService (no JS involved) knows
 *  whether to arm the siren — the screen lock and the SOS wake-up are NOT
 *  gated by this, only the siren (same behavior the JS overlay always had). */
export function setAntifurtoSoundEnabled(enabled: boolean): void {
  try {
    nativeModule?.setAntifurtoSoundEnabled?.(enabled);
  } catch {
    /* best-effort */
  }
}

/**
 * Entrega ao nativo a credencial do SOS do antifurto, para o proprio servico
 * (AppBlockAntifurtoService -> AppBlockAntifurtoRemote) mandar o SOS quando
 * disparar, sem depender do JS subir. `token` e o emitido por
 * POST /api/v1/sos/antifurto/token: so serve para disparar SOS desta conta e
 * expira em 30 dias (`expiresAtMs` = epoch ms da expiracao). Fica nas prefs
 * privadas do app. `baseUrl` sem o sufixo /api/v1 (ex. https://host). Chamar
 * ao armar o Modo Guarda e sempre que o token for renovado. Best-effort: APK
 * antigo ignora (o caminho JS continua valendo).
 */
export function setAntifurtoRemote(baseUrl: string, token: string, expiresAtMs: number): void {
  try {
    nativeModule?.setAntifurtoRemote?.(baseUrl, token, expiresAtMs);
  } catch {
    /* best-effort */
  }
}

/** Apaga a credencial do SOS nativo (logout, desarme, troca de conta). */
export function clearAntifurtoRemote(): void {
  try {
    nativeModule?.clearAntifurtoRemote?.();
  } catch {
    /* best-effort */
  }
}

/** true se ha credencial nativa E ela nao expirou (decide se precisa emitir token novo). */
export function hasAntifurtoRemote(): boolean {
  try {
    return nativeModule?.hasAntifurtoRemote?.() ?? false;
  } catch {
    return false;
  }
}

/** Whether the watchdog's alarm can use the exact-alarm path. This is NOT a
 *  timing nicety: Android 12+ refuses a background `startForegroundService()`
 *  from a broadcast receiver unless the tick came from an exact alarm, so
 *  without this the watchdog fires but its attempt to resurrect the shield is
 *  discarded by the OS — protection stays dead after an OEM task-killer wipes
 *  the process. Measured rather than assumed, because the degradation is
 *  otherwise completely silent. Always true below Android 12 and on
 *  non-Android platforms (no such restriction to begin with). */
export function canScheduleExactAlarms(): boolean {
  try {
    // Absent native module = stale APK. Report `true` so this never invents a
    // problem the user cannot act on; the real gaps already surface elsewhere.
    return nativeModule?.canScheduleExactAlarms() ?? true;
  } catch {
    return true;
  }
}

/** Opens the system "Alarms & reminders" screen for WardYou (Android 13+ only;
 *  auto-granted before that). */
export function requestScheduleExactAlarm(): void {
  try {
    nativeModule?.requestScheduleExactAlarm();
  } catch {
    /* best-effort */
  }
}

/** Whether full-screen-intent notifications are allowed for WardYou. Android
 *  14+ revokes USE_FULL_SCREEN_INTENT by default for apps Play does not
 *  classify as call/alarm; without it the SOS/antifurto wake-up (app opened over
 *  the lock screen) and the last-resort blocked-app panel silently degrade to a
 *  plain heads-up. Always true below Android 14, on a stale APK, or when it
 *  could not be measured (never invents a problem the user cannot act on). */
export function canUseFullScreenIntent(): boolean {
  try {
    return nativeModule?.canUseFullScreenIntent?.() ?? true;
  } catch {
    return true;
  }
}

/** Opens "Use full-screen notifications" for WardYou (Android 14+ only). */
export function requestFullScreenIntentPermission(): void {
  try {
    nativeModule?.requestFullScreenIntentPermission?.();
  } catch {
    /* best-effort */
  }
}

/** Does the device have a secure lock (PIN/pattern/password/biometric)? The
 *  antifurto screen lock only protects anything when this is true. `true` when
 *  it could not be measured. */
export function isDeviceSecure(): boolean {
  try {
    return nativeModule?.isDeviceSecure?.() ?? true;
  } catch {
    return true;
  }
}

/** Whether the app is already exempt from battery optimizations (Doze). */
export function isIgnoringBatteryOptimizations(): boolean {
  try {
    return nativeModule?.isIgnoringBatteryOptimizations() ?? false;
  } catch {
    return false;
  }
}

/** Opens the system dialog asking to exempt WardYou from battery optimizations. */
export function requestIgnoreBatteryOptimizations(): void {
  try {
    nativeModule?.requestIgnoreBatteryOptimizations();
  } catch {
    /* best-effort */
  }
}

/** Xiaomi/Huawei/Oppo/Vivo-style OEMs whose task killers need manual switches
 *  (autostart, unrestricted battery) to keep the protection alive. */
export function isAggressiveOem(): boolean {
  try {
    return nativeModule?.isAggressiveOem() ?? false;
  } catch {
    return false;
  }
}

/** Jumps to the OEM autostart manager (MIUI Security app etc.) when present. */
/** Autostart da MIUI/HyperOS. "unknown" fora da Xiaomi, em APK antigo ou se
 *  o sistema barrar a leitura -- quem chama NAO deve tratar "unknown" como
 *  problema. */
export function autostartState(): "allowed" | "denied" | "unknown" {
  try {
    const v = nativeModule?.autostartState?.();
    return v === "allowed" || v === "denied" ? v : "unknown";
  } catch {
    return "unknown";
  }
}

export function openAutostartSettings(): void {
  try {
    nativeModule?.openAutostartSettings();
  } catch {
    /* best-effort */
  }
}

/** The app's own system settings page (MIUI: "Outras permissões" → pop-up em
 *  segundo plano; bateria por app). */
export function openLocationSettings(): void {
  try {
    nativeModule?.openLocationSettings();
  } catch {
    /* best-effort */
  }
}

/** O app esta isento da hibernacao ("Pausar atividade se nao for usado")?
 *  APK antigo sem a funcao: `true` (nao acusa o que nao consegue medir). */
export function isExemptFromHibernation(): boolean {
  try {
    return nativeModule?.isExemptFromHibernation ? nativeModule.isExemptFromHibernation() : true;
  } catch {
    return true;
  }
}

/** Tela onde a pessoa desliga o "Pausar atividade do app se nao for usado". */
export function openHibernationSettings(): void {
  try {
    if (nativeModule?.openHibernationSettings) nativeModule.openHibernationSettings();
    else nativeModule?.openAppSettings();
  } catch {
    /* best-effort */
  }
}

export function openAppSettings(): void {
  try {
    nativeModule?.openAppSettings();
  } catch {
    /* best-effort */
  }
}

/** Whether the device-admin (uninstall protection) is active. While it is,
 *  Android refuses to uninstall WardYou — closing the "long-press icon →
 *  Desinstalar" hole on the child's phone. */
export function isDeviceAdminActive(): boolean {
  try {
    return nativeModule?.isDeviceAdminActive() ?? false;
  } catch {
    return false;
  }
}

/** Opens the system "activate device administrator?" screen. */
export function requestDeviceAdmin(): void {
  try {
    nativeModule?.requestDeviceAdmin();
  } catch {
    /* best-effort */
  }
}

/** Opens the same "activate device administrator?" screen, but explained for
 *  the Modo Guarda on an adult device (the admin is requested ONLY so the
 *  screen can be locked on a snatch). Falls back to the generic request on an
 *  APK that predates it. */
export function requestDeviceAdminForAntifurto(): void {
  try {
    if (nativeModule?.requestDeviceAdminForAntifurto) nativeModule.requestDeviceAdminForAntifurto();
    else nativeModule?.requestDeviceAdmin();
  } catch {
    /* best-effort */
  }
}

/** E16: confirms that a `wardyou://antifurto-triggered` link carries the
 *  one-time token the NATIVE detector minted when it really triggered (random,
 *  <= 10 min old, single use). `false` for a missing/forged/expired/reused
 *  token -- and on an APK that predates this (fail closed: a link without a
 *  verifiable origin must not raise an SOS to the family). */
export function consumeAntifurtoNonce(nonce: string | null | undefined): boolean {
  try {
    if (!nonce) return false;
    return nativeModule?.consumeAntifurtoNonce?.(nonce) ?? false;
  } catch {
    return false;
  }
}

/** Tells native whether this member is sharing location, so the child's
 *  persistent notification can list it among the active controls (ECA Digital
 *  art. 17). Best-effort; no-op on an older APK. */
export function setLocationControlActive(active: boolean): void {
  try {
    nativeModule?.setLocationControlActive?.(active);
  } catch {
    /* best-effort */
  }
}

/** Resultado de `syncGeofences`: "registered:N" | "cleared" | "no-permission"
 *  | "unavailable:<codigo>" | "unsupported" (APK sem a funcao nativa). */
export type GeofenceSyncResult = string;

/** Substitui TODAS as cercas de zona deste aparelho pelo plano (JSON de
 *  geofencePlan.ts). Plano vazio remove tudo. Nunca lanca. */
export async function syncGeofences(planJson: string): Promise<GeofenceSyncResult> {
  try {
    if (!nativeModule?.syncGeofences) return "unsupported";
    return await nativeModule.syncGeofences(planJson);
  } catch (e) {
    return `unavailable:${e instanceof Error ? e.name : "erro"}`;
  }
}

/** Entrega ao nativo o token escopado do relato de geofence (30 dias). */
export function setGeofenceRemote(baseUrl: string, token: string, expiresAtMs: number): void {
  try {
    nativeModule?.setGeofenceRemote?.(baseUrl, token, expiresAtMs);
  } catch {
    /* best-effort */
  }
}

export function clearGeofenceRemote(): void {
  try {
    nativeModule?.clearGeofenceRemote?.();
  } catch {
    /* best-effort */
  }
}

/** Epoch ms em que o token guardado vence; 0 = nao ha (ou APK antigo). */
export function geofenceRemoteExpiresAt(): number {
  try {
    return nativeModule?.geofenceRemoteExpiresAt?.() ?? 0;
  } catch {
    return 0;
  }
}

/** True (once) if the admin was deactivated since the last check — reported to
 *  the guardian by the heartbeat, since the app is usually closed when it
 *  happens. Consuming it clears the flag. */
export function consumeAdminDisabledFlag(): boolean {
  try {
    return nativeModule?.consumeAdminDisabledFlag() ?? false;
  } catch {
    return false;
  }
}

/** Diagnostic of the last blocked-screen overlay attempt (null if never shown).
 *  Lets the setup screen confirm the panel actually rendered on this OEM. */
export function getLastOverlayResult(): OverlayDiagnostic | null {
  try {
    const json = nativeModule?.lastOverlayResultJson() ?? "{}";
    const parsed = JSON.parse(json) as Partial<OverlayDiagnostic>;
    if (!parsed.result) return null;
    return { result: parsed.result, at: parsed.at ?? 0 };
  } catch {
    return null;
  }
}

/** Whether "display over other apps" is granted — enables the overlay fallback
 *  path for the blocked-app panel on OEMs that suppress the a11y overlay. */
export function canDrawOverlays(): boolean {
  try {
    return nativeModule?.canDrawOverlays() ?? false;
  } catch {
    return false;
  }
}

/** Opens the system "display over other apps" permission screen for WardYou. */
export function requestOverlayPermission(): void {
  try {
    nativeModule?.requestOverlayPermission();
  } catch {
    /* best-effort */
  }
}

/** Requests queued by the blocked-screen overlay (native side can't call the
 *  API — no auth session there). They stay queued until ackPendingRequest. */
export function pendingRequests(): PendingBlockRequest[] {
  try {
    const json = nativeModule?.pendingRequestsJson?.() ?? "[]";
    const parsed = JSON.parse(json) as PendingBlockRequest[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Call once the server has the request. */
export function ackPendingRequest(id: string): void {
  try {
    nativeModule?.ackPendingRequest?.(id);
  } catch {
    /* it stays queued and is sent again; the server throttles repeats */
  }
}

/** Subscribe to the native "requests queued" poke. Returns an unsubscribe. */
export function subscribeAppBlockPoke(listener: () => void): () => void {
  try {
    const sub = nativeModule?.addListener?.("onAppBlockPoke", listener);
    return () => {
      try {
        sub?.remove();
      } catch {
        /* already gone */
      }
    };
  } catch {
    return () => {};
  }
}
