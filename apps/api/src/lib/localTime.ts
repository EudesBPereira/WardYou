/**
 * Local-time helpers, per PERSON. "Today", medication times and reminder hours
 * are evaluated in the timezone of the person the rule is about (child for the
 * daily budget/extra time/tasks, elder for medication/check-in, trip owner for
 * trips). The zone is learned from the phone (services/timeZoneService.ts); when
 * nothing is known every helper falls back to DEFAULT_TZ (env ELDER_TZ, default
 * America/Sao_Paulo -- the product's first market). All helpers lean on Intl so
 * DST is handled by ICU.
 *
 * Every function takes the zone as an optional last argument; omitting it keeps
 * the old single-zone behaviour (DEFAULT_TZ).
 */

/** Zone used when a person's own zone is unknown. */
export const DEFAULT_TZ = normalizeEnvTz(process.env.ELDER_TZ);

function normalizeEnvTz(raw: string | undefined): string {
  const v = raw?.trim();
  return v && isValidTimeZone(v) ? v : "America/Sao_Paulo";
}

/** True for a real IANA zone name ("Europe/Lisbon", "UTC"...). */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** `tz` when it is a valid IANA zone, else DEFAULT_TZ. */
export function resolveTimeZone(tz?: string | null): string {
  return tz && isValidTimeZone(tz) ? tz : DEFAULT_TZ;
}

interface LocalParts {
  /** "YYYY-MM-DD" in the local timezone. */
  date: string;
  /** "HH:mm" in the local timezone. */
  hhmm: string;
  /** Monday-indexed day bit (bit0=Mon ... bit6=Sun) -- matches DaysOfWeek masks. */
  dayBit: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hour12: false,
    });
    formatters.set(tz, f);
  }
  return f;
}

const WEEKDAY_BIT: Record<string, number> = {
  Mon: 1 << 0,
  Tue: 1 << 1,
  Wed: 1 << 2,
  Thu: 1 << 3,
  Fri: 1 << 4,
  Sat: 1 << 5,
  Sun: 1 << 6,
};

function rawParts(now: Date, tz?: string | null): Record<string, string> {
  return Object.fromEntries(
    formatterFor(resolveTimeZone(tz)).formatToParts(now).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
}

export function localParts(now: Date = new Date(), tz?: string | null): LocalParts {
  const parts = rawParts(now, tz);
  // Intl may render midnight as "24" with hour12:false -- normalize.
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hhmm: `${hour}:${parts.minute}`,
    dayBit: WEEKDAY_BIT[parts.weekday] ?? 0,
  };
}

/** Offset of `tz` from UTC at the instant `ts` (ms): local wall clock read as UTC, minus `ts`. */
function offsetMs(ts: number, tz?: string | null): number {
  const p = rawParts(new Date(ts), tz);
  const hour = p.hour === "24" ? 0 : Number(p.hour);
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), hour, Number(p.minute), Number(p.second));
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/**
 * UTC instant of the local day's start (local midnight) for `now`. Computed from
 * the local DATE and that midnight's own offset, not as "now minus elapsed": on a
 * DST day (23 or 25 h) the offset at midnight differs from the one now.
 */
export function localDayStartUtc(now: Date = new Date(), tz?: string | null): Date {
  const p = rawParts(now, tz);
  const midnightAsUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), 0, 0, 0);
  let guess = midnightAsUtc - offsetMs(midnightAsUtc, tz);
  // The offset at the first guess can differ from the one at midnight itself
  // (offset change between the two): one refinement settles it.
  const refined = midnightAsUtc - offsetMs(guess, tz);
  if (refined !== guess) guess = refined;
  return new Date(guess);
}
