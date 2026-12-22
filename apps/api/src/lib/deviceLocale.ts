/**
 * Where a person's timezone is stored -- WITHOUT a schema change.
 *
 * The schema is owned by the database and nothing in it holds an IANA zone.
 * `devices.PushLanguage` (unbounded text, written by the phone on every push
 * registration, read by nobody) is the one column that is already "what the phone
 * says about its own locale". It carries `"<language>|<IANA zone>"`, e.g.
 * `"pt|America/Sao_Paulo"`. Old values (language only, no `|`) stay valid and
 * simply mean "zone unknown". Alternatives rejected: an `app_rules` sentinel only
 * exists for children (it hangs off child_device_policies), so elders and adults
 * would have nowhere to live; `audit_logs` is append-only history, not state.
 *
 * Pure module (no Prisma) so the codec and the "which device wins" rule are
 * unit-testable.
 */
import { isValidTimeZone } from "./localTime.js";

const SEP = "|";

export interface DeviceLocale {
  language: string | null;
  timeZone: string | null;
}

export function parseDeviceLocale(raw: string | null | undefined): DeviceLocale {
  if (!raw) return { language: null, timeZone: null };
  const i = raw.indexOf(SEP);
  const language = (i < 0 ? raw : raw.slice(0, i)).trim() || null;
  const tz = i < 0 ? "" : raw.slice(i + 1).trim();
  return { language, timeZone: isValidTimeZone(tz) ? tz : null };
}

export function encodeDeviceLocale(locale: DeviceLocale): string | null {
  const tz = locale.timeZone && isValidTimeZone(locale.timeZone) ? locale.timeZone : null;
  const lang = locale.language?.replace(SEP, "").trim() || null;
  if (!tz) return lang;
  return `${lang ?? ""}${SEP}${tz}`;
}

/**
 * Merge what the phone just reported into what is stored, keeping whatever the
 * phone did not send. Returns the new raw value, or `null` when nothing changed
 * (so the caller skips the write).
 */
export function mergeDeviceLocale(
  stored: string | null | undefined,
  incoming: { language?: string | null; timeZone?: string | null },
): string | null {
  const cur = parseDeviceLocale(stored);
  const next: DeviceLocale = {
    language: incoming.language !== undefined ? incoming.language : cur.language,
    timeZone: incoming.timeZone && isValidTimeZone(incoming.timeZone) ? incoming.timeZone : cur.timeZone,
  };
  const encoded = encodeDeviceLocale(next);
  return encoded === (stored ?? null) ? null : encoded;
}

export interface DeviceZoneRow {
  UserId: string;
  PushLanguage: string | null;
  LastSeenAt: Date | null;
}

/**
 * One zone per user from their devices: the most recently seen device that
 * reported a valid zone (a person who travels carries the phone that is in use).
 */
export function pickUserZones(rows: DeviceZoneRow[]): Map<string, string> {
  const best = new Map<string, { tz: string; seen: number }>();
  for (const r of rows) {
    const tz = parseDeviceLocale(r.PushLanguage).timeZone;
    if (!tz) continue;
    const seen = r.LastSeenAt?.getTime() ?? 0;
    const cur = best.get(r.UserId);
    if (!cur || seen > cur.seen) best.set(r.UserId, { tz, seen });
  }
  return new Map([...best].map(([k, v]) => [k, v.tz]));
}
