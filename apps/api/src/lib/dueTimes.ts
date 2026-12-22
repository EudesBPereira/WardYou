import { localParts } from "./localTime.js";

/**
 * What fell due since the scheduler last looked. The scheduler used to compare
 * "HH:mm == now" once per 60s tick, and a timer that drifts a few ms per tick
 * eventually jumps over a whole minute (10:00:59 -> 10:02:00): the dose at
 * 10:01 was never announced. Same for a restart or deploy during that minute.
 */
export interface LocalMinute {
  at: Date;
  date: string;
  hhmm: string;
  dayBit: number;
}

const MINUTE = 60_000;

/** Every local minute in (after, until] in zone `tz`, oldest first. */
export function localMinutesBetween(after: Date, until: Date, tz?: string | null): LocalMinute[] {
  const out: LocalMinute[] = [];
  for (let t = Math.floor(after.getTime() / MINUTE) * MINUTE + MINUTE; t <= until.getTime(); t += MINUTE) {
    const at = new Date(t);
    out.push({ at, ...localParts(at, tz) });
  }
  return out;
}

export interface MedicationSchedule {
  Id: string;
  Times: string;
  DaysOfWeek: number;
  CreatedAt: Date;
}

/** Doses due in those minutes. A dose from before the reminder existed is not
 *  due: the caregiver saving "10:00" at 10:05 must not ring the phone at once. */
export function dueDoses<M extends MedicationSchedule>(meds: M[], minutes: LocalMinute[]) {
  const out: { med: M; hhmm: string; date: string }[] = [];
  for (const m of minutes) {
    for (const med of meds) {
      if (med.CreatedAt.getTime() >= m.at.getTime() + MINUTE) continue;
      // DaysOfWeek 0 = every day (legacy convention), otherwise Monday-bit mask.
      if (med.DaysOfWeek !== 0 && (med.DaysOfWeek & m.dayBit) === 0) continue;
      if (!med.Times.split(",").some((t) => t.trim() === m.hhmm)) continue;
      out.push({ med, hhmm: m.hhmm, date: m.date });
    }
  }
  return out;
}

/** "HH:mm" + minutes, clamped to the same day. */
export function isWithinCatchUp(hhmm: string, target: string, windowMinutes: number): boolean {
  const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const late = toMin(hhmm) - toMin(target);
  return late >= 0 && late < windowMinutes;
}
