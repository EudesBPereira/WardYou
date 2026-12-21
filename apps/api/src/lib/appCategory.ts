/**
 * AppCategory (varchar(40)) carries two things: the app's category AND, while a
 * "liberar por N horas" is active, its expiry: "Games|until:<epochSeconds>".
 * The legacy schema is frozen, so there is no spare column. Everything that
 * reads or writes that field goes through this codec - never splice it by hand.
 */
export const UNTIL_SEP = "|until:";

export function encodeCategory(base: string | null | undefined, until: Date | null): string {
  const clean = (base ?? "Other").split(UNTIL_SEP)[0].trim().slice(0, 20) || "Other";
  return until ? `${clean}${UNTIL_SEP}${Math.floor(until.getTime() / 1000)}` : clean;
}

export function decodeCategory(raw: string): { category: string; until: Date | null } {
  const idx = raw.indexOf(UNTIL_SEP);
  if (idx < 0) return { category: raw, until: null };
  const epoch = Number(raw.slice(idx + UNTIL_SEP.length));
  return {
    category: raw.slice(0, idx) || "Other",
    until: Number.isFinite(epoch) && epoch > 0 ? new Date(epoch * 1000) : null,
  };
}

/** A decoded expiry that is still in the future, else null. */
export function activeUntil(raw: string, now = new Date()): Date | null {
  const { until } = decodeCategory(raw);
  return until && until > now ? until : null;
}

/** Categories a device may report (ApplicationInfo.category mapped natively).
 *  "Games" | "Social" | "Video" drive enforcement; the rest are informational.
 *  "Other" is the default and is never reported as a value to store. */
const REPORTABLE = new Map(
  ["Games", "Social", "Video", "Audio", "Image", "News", "Maps", "Productivity", "Accessibility", "Communication", "Browser"].map((c) => [
    c.toLowerCase(),
    c,
  ]),
);

/** Canonical category from what the device sent, or null (absent/unknown/"Other"). */
export function normalizeReportedCategory(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return REPORTABLE.get(raw.trim().toLowerCase()) ?? null;
}

/**
 * What to write in AppCategory when the child's device reports `reported` for a
 * rule whose stored value is `currentRaw`; null = leave the row alone.
 *
 * - Only a rule still in "Other" is filled in. Anything else (a guardian's
 *   choice, or an earlier report) is NEVER overwritten: the guardian screens
 *   round-trip the category, so a non-"Other" value is treated as deliberate.
 * - An active temporary-allow expiry in `currentRaw` is re-encoded, not lost.
 */
export function pickCategoryUpdate(currentRaw: string, reported: string | null, now = new Date()): string | null {
  if (!reported) return null;
  const { category } = decodeCategory(currentRaw);
  if (category.trim() && category !== "Other" && !isCorrection(category, reported)) return null;
  return encodeCategory(reported, activeUntil(currentRaw, now));
}

/** Entertainment categories a device may have reported by mistake before
 *  2026-12-21: Android files the phone's SMS, contacts, e-mail and browser
 *  under CATEGORY_SOCIAL, so they arrived as "Social" and a "block social"
 *  schedule took Messages away from the child. A newer APK reports them as
 *  "Communication"/"Browser"; that report may replace an entertainment value.
 *  Safe because the guardian UI never edits a category (it only round-trips
 *  it): a stored "Social" can only have come from a device report. */
const ENTERTAINMENT = new Set(["Games", "Social", "Video"]);
const CORRECTIONS = new Set(["Communication", "Browser"]);
function isCorrection(stored: string, reported: string): boolean {
  return ENTERTAINMENT.has(stored) && CORRECTIONS.has(reported);
}
