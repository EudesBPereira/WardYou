import { Linking, Platform } from "react-native";

/** No-op stub for platforms without the AccessibilityService (iOS, web).
 *  See index.android.ts for the real implementation. */
export interface EnforcementState {
  enabled: boolean;
  blockAll: boolean;
  blockedPackages: string[];
  whitelistedPackages: string[];
  hardBlockWindowsJson?: string;
  tempAllowsJson?: string;
  pauseUntilMillis?: string;
  blockedWebsites?: string[];
  /** "Bloquear conteudo adulto": ~950k domains shipped in the APK plus
   *  explicit-search detection (AppBlockAdultFilter.kt). Absent on an older APK. */
  blockAdultContent?: boolean;
  categoryWindowsJson?: string;
  packageCategoriesJson?: string;
  usageLimitsJson?: string;
}

export interface UsageItem {
  packageName: string;
  minutes: number;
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

export type AccessibilityStatus =
  | "running"
  | "granted_not_running"
  | "not_granted"
  | "unknown";

/** There is no AccessibilityService on this platform, so there is nothing to
 *  measure - "unknown" rather than a fake "off" that the protection panel
 *  would then report as a problem the user cannot possibly fix. */
export function getAccessibilityStatus(): AccessibilityStatus {
  return "unknown";
}

export function isAccessibilityServiceEnabled(): boolean {
  return false;
}

/** Sem logcat fora do Android - ver a versao android para o porque de ser
 *  sincrono. */
export function nativeLog(tag: string, message: string): void {
  console.warn(`${tag} ${message}`);
}

export function setLanguage(_lang: string): void {
  // no-op: no native texts outside Android
}

export function openAccessibilitySettings(): void {
  // no-op
}

export function setEnforcementState(_state: EnforcementState): void {
  // no-op
}

export function hasUsageAccess(): boolean {
  return false;
}

export function openUsageAccessSettings(): void {
  // no-op
}

export function getUsageToday(): UsageItem[] {
  return [];
}

export function getUsageOnDay(_daysAgo: number): UsageItem[] | null {
  return null;
}

export function getInstalledApps(): InstalledApp[] {
  return [];
}

export function canLockScreen(): boolean {
  return false;
}

export function lockScreen(): boolean {
  return false;
}

/** No native siren on this platform — see index.android.ts. Callers should
 *  keep using their own audio path (e.g. expo-audio) when this returns false. */
export function startSiren(): boolean {
  return false;
}

/** No native siren here either — see index.android.ts. */
export function startSirenDelayed(_delayMs: number): boolean {
  return false;
}

export type SirenTestResult = "playing" | "silenced" | "busy" | "failed" | "unsupported";
export function testSiren(_durationMs: number, _volumeFraction: number): SirenTestResult {
  return "unsupported";
}

export function stopSiren(): void {
  // no-op
}

/** "Sinal Alto" so existe no Android (iOS nao toca em volume alto a partir de push). */
export type RingStartResult = "playing" | "silenced" | "busy" | "failed" | "unsupported";
export function startRing(
  _ringId: string,
  _title: string,
  _body: string,
  _stopLabel: string,
  _deepLink: string,
  _durationMs: number,
): RingStartResult {
  return "unsupported";
}
export function stopRing(): boolean {
  return false;
}
export function isRinging(): boolean {
  return false;
}

export function isSirenPlaying(): boolean {
  return false;
}

/** No native enforcement on this platform: nothing to release. */
export function setOfflineReleaseUntil(_untilMillis: number): boolean {
  return false;
}

export function getOfflineReleaseUntil(): number {
  return 0;
}

/** No native antifurto detector on this platform — see index.android.ts. */
export function setAntifurtoArmed(_armed: boolean): void {
  // no-op
}

export function isAntifurtoArmed(): boolean {
  return false;
}

export function setAntifurtoSoundEnabled(_enabled: boolean): void {
  // no-op
}

export function isIgnoringBatteryOptimizations(): boolean {
  return false;
}

export function requestIgnoreBatteryOptimizations(): void {
  // no-op
}

export function isAggressiveOem(): boolean {
  return false;
}

export function canScheduleExactAlarms(): boolean {
  return true;
}

export function requestScheduleExactAlarm(): void {
  // no-op
}

export function canUseFullScreenIntent(): boolean {
  return true;
}

export function requestFullScreenIntentPermission(): void {
  // no-op
}

export function isDeviceSecure(): boolean {
  return true;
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

export interface OverlayDiagnostic {
  result: string;
  at: number;
}

export function getLastOverlayResult(): OverlayDiagnostic | null {
  return null;
}

export function canDrawOverlays(): boolean {
  return false;
}

export function isDeviceAdminActive(): boolean {
  return false;
}

export function requestDeviceAdmin(): void {
  // no-op
}

export function requestDeviceAdminForAntifurto(): void {
  // no-op
}

/** No native detector on this platform: there is no origin to trust, so fail
 *  closed. */
export function consumeAntifurtoNonce(_nonce: string | null | undefined): boolean {
  return false;
}

export function setLocationControlActive(_active: boolean): void {
  // no-op
}

export type GeofenceSyncResult = string;

export async function syncGeofences(_planJson: string): Promise<GeofenceSyncResult> {
  return "unsupported";
}

export function setGeofenceRemote(_baseUrl: string, _token: string, _expiresAtMs: number): void {
  // no-op
}

export function clearGeofenceRemote(): void {
  // no-op
}

export function geofenceRemoteExpiresAt(): number {
  return 0;
}

export function consumeAdminDisabledFlag(): boolean {
  return false;
}

export function requestOverlayPermission(): void {
  // no-op
}

export function pendingRequests(): PendingBlockRequest[] {
  return [];
}

export function ackPendingRequest(_id: string): void {
  // no-op
}

export function subscribeAppBlockPoke(_listener: () => void): () => void {
  return () => {};
}

export function autostartState(): "allowed" | "denied" | "unknown" {
  return "unknown";
}

export function openAutostartSettings(): void {
  // no-op
}

/** Nos Ajustes do app. No iOS isto e o unico caminho de recuperacao de uma
 *  permissao negada (localizacao, notificacao): sem isto os fluxos de
 *  `disclosure/flows.ts` que caem aqui apos uma negativa nao faziam nada. No
 *  web continua no-op. (O Android usa index.android.ts, que nao passa por aqui.) */
export function openAppSettings(): void {
  if (Platform.OS === "ios") void Linking.openSettings().catch(() => {});
}

export function isExemptFromHibernation(): boolean {
  return true;
}

export function openHibernationSettings(): void {
  // no-op
}

export function openLocationSettings(): void {
  // no-op
}

export function setAntifurtoRemote(_baseUrl: string, _token: string, _expiresAtMs: number): void {
  // no-op
}

export function clearAntifurtoRemote(): void {
  // no-op
}

export function hasAntifurtoRemote(): boolean {
  return false;
}
