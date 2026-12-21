/**
 * Which packages' foreground time is NOT screen time.
 *
 * Field bug 2026-12-20 (Redmi): the day's usage was 93 min of which 90 were the
 * launcher (`com.miui.home`) - the blocker sends the child to Home, and the time
 * parked there was charged to the daily limit and topped the guardian's
 * "most used" list. New clients already skip these natively (the app resolves
 * the real launcher via CATEGORY_HOME); the server filters too because
 *  - an older APK still reports them, and
 *  - rows ALREADY stored today must stop counting without a data migration
 *    (the schema is frozen): every READ of usage goes through here.
 *
 * Settings is excluded on purpose: not entertainment, and the child needs it
 * (Wi-Fi etc.). Mirrors apps/mobile/src/features/parental/enforcementLogic.ts
 * `isUncountedPackage` - keep the two in sync.
 */
const UNCOUNTED = new Set([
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
  const p = pkg.trim().toLowerCase();
  return UNCOUNTED.has(p) || p.includes("wardyou") || LAUNCHER_NAME.test(p);
}

export function countableRows<T extends { AppPackageName: string }>(rows: T[]): T[] {
  return rows.filter((r) => !isUncountedPackage(r.AppPackageName));
}
