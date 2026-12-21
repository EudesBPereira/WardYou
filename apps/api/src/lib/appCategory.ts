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
 * Popular apps whose own manifest declares no category, so Android says "Other":
 * on the Redmi (2026-12-21) TikTok, Netflix and Mi Video did, and a "block social"
 * schedule or the entertainment limit skipped exactly those. Only fills the gap;
 * never overrides what the device reported.
 */
const KNOWN_APPS: Record<"Social" | "Video" | "Games", string[]> = {
  Social: [
    "com.zhiliaoapp.musically", // TikTok
    "com.ss.android.ugc.trill", // TikTok (Asia)
    "com.zhiliaoapp.musically.go", // TikTok Lite
    "com.kwai.video",
    "com.instagram.android",
    "com.instagram.lite",
    "com.instagram.barcelona", // Threads
    "com.facebook.katana",
    "com.facebook.lite",
    "com.snapchat.android",
    "com.twitter.android",
    "com.pinterest",
    "com.reddit.frontpage",
    "com.discord",
    "com.tumblr",
    "com.bereal.ft",
    "com.linkedin.android",
    "com.whatsapp",
    "org.telegram.messenger",
  ],
  Video: [
    "com.google.android.youtube",
    "com.google.android.apps.youtube.kids",
    "com.netflix.mediaclient",
    "com.disney.disneyplus",
    "com.amazon.avod.thirdpartyclient", // Prime Video
    "com.globo.globotv", // Globoplay
    "com.wbd.stream", // Max
    "tv.twitch.android.app",
    "com.crunchyroll.crunchyroid",
    "tv.pluto.android",
    "com.miui.videoplayer", // Mi Video
  ],
  Games: [
    "com.roblox.client",
    "com.mojang.minecraftpe",
    "com.dts.freefireth",
    "com.dts.freefiremax",
    "com.supercell.brawlstars",
    "com.supercell.clashroyale",
    "com.supercell.clashofclans",
    "com.kiloo.subwaysurf",
    "com.king.candycrushsaga",
    "com.innersloth.spacemafia", // Among Us
  ],
};
const KNOWN_BY_PACKAGE = new Map(
  Object.entries(KNOWN_APPS).flatMap(([category, pkgs]) => pkgs.map((p) => [p, category] as const)),
);

/** The device's category or, when Android has none, ours for a well-known app. */
export function categoryForReport(packageName: string, reported: unknown): string | null {
  return normalizeReportedCategory(reported) ?? KNOWN_BY_PACKAGE.get(packageName.trim().toLowerCase()) ?? null;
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
