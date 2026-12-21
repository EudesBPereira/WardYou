/** Is this medication scheduled for `now`'s weekday? bit0=Mon…bit6=Sun (JS
 *  getDay() has 0=Sunday); 0 is the legacy way of saying "every day". */
export function isForToday(daysOfWeek: number, now: Date): boolean {
  if (daysOfWeek === 0) return true;
  return (daysOfWeek & (1 << ((now.getDay() + 6) % 7))) !== 0;
}

/** Minutos de tolerancia depois do horario antes de chamar a dose de "atrasada". */
export const LATE_GRACE_MINUTES = 15;

function minutesOf(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Uma dose nao tomada esta atrasada quando o horario dela ja passou ha mais de
 * LATE_GRACE_MINUTES NO MESMO DIA. So faz sentido para as doses de HOJE (a home
 * so lista essas); nao ha "atrasada de ontem" aqui -- a aderencia de ontem nao
 * e mais acionavel.
 */
export function isDoseLate(time: string, taken: boolean, now: Date): boolean {
  if (taken) return false;
  const due = minutesOf(time);
  if (due === null) return false;
  return now.getHours() * 60 + now.getMinutes() >= due + LATE_GRACE_MINUTES;
}
