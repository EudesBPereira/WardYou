import { activeUntil } from "./appCategory.js";

/** The app_rules fields a guardian can decide on. */
export interface RuleSettings {
  IsBlocked: boolean;
  DailyLimitMinutes: number | null;
  IsEmergencyAllowed: boolean;
  IsWhitelisted: boolean;
}

export interface StoredRule extends RuleSettings {
  Id: string;
  AppPackageName: string;
  AppCategory: string;
}

/** A phone silent for longer than this no longer counts as "in use". */
export const DEVICE_IN_USE_DAYS = 30;

/**
 * Has this child's phone reported its apps before? (If not, the report is the
 * whole phone, not "just installed", and must not raise "new app" alerts.)
 *
 * Rows the phone creates carry the child's id -- until the guardian screen,
 * which saves the whole list on every toggle, stamps them all with the
 * guardian's. Looking only at that id, the first app installed after any toggle
 * was taken for a first report and never alerted. So: also yes when at least
 * half of what the phone reports is already known (a guardian typing a few
 * packages by hand before the first report stays below that).
 */
export function hasReportedBefore(
  existing: { AppPackageName: string; UpdatedByUserId: string | null }[],
  reportedPackages: string[],
  childUserId: string,
): boolean {
  if (existing.some((e) => e.UpdatedByUserId === childUserId)) return true;
  const known = new Set(existing.map((e) => e.AppPackageName.toLowerCase()));
  const reported = new Set(reportedPackages.map((p) => p.trim().toLowerCase()).filter(Boolean));
  const already = [...reported].filter((p) => known.has(p)).length;
  return already > 0 && already * 2 >= reported.size;
}

/**
 * True when the row carries a guardian's decision. Judged by the settings, not
 * by UpdatedByUserId: the guardian screen saves the whole list at once, so rows
 * nobody touched may carry the guardian's id.
 */
export function hasGuardianDecision(r: StoredRule, now = new Date()): boolean {
  return (
    r.IsBlocked || r.DailyLimitMinutes != null || r.IsEmergencyAllowed || r.IsWhitelisted || activeUntil(r.AppCategory, now) != null
  );
}

/**
 * Rows to drop because the child's phone no longer reports the app (uninstalled,
 * or a keyboard, which newer APKs do not list). Only rows without a decision:
 * without one the row equals the default, so nothing is lost.
 *
 * Prunes nothing when the report cannot be trusted as the complete list:
 *  - phonesInUse !== 1: rules belong to the CHILD, not the phone, so with two
 *    phones each report would erase the other's apps;
 *  - more than half of the known apps are missing: looks like a partial report.
 *    Dropping them would raise false "new app" alerts when they come back.
 */
export function pickStaleRules<T extends StoredRule>(
  existing: T[],
  reportedPackages: string[],
  opts: { phonesInUse: number; isInternal: (pkg: string) => boolean; now?: Date },
): T[] {
  const reported = new Set(reportedPackages.map((p) => p.trim().toLowerCase()).filter(Boolean));
  if (opts.phonesInUse !== 1 || reported.size === 0) return [];
  const known = existing.filter((r) => !opts.isInternal(r.AppPackageName));
  const missing = known.filter((r) => !reported.has(r.AppPackageName.toLowerCase()));
  if (missing.length * 2 > known.length) return [];
  return missing.filter((r) => !hasGuardianDecision(r, opts.now));
}
