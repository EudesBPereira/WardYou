/**
 * Regras puras das tarefas diarias (recorrencia + placar). Sem Prisma e sem
 * relogio global: tudo recebe `now`/datas, para testar com node --test.
 *
 * Convencao de dias: a MESMA de `DaysOfWeek` dos horarios de sono/bloqueio e do
 * `localParts().dayBit` -- bit0 = segunda ... bit6 = domingo; 127 = todos.
 * Os dias sao os do fuso da CRIANCA (o do aparelho dela; ELDER_TZ so se desconhecido),
 * nunca o UTC do servidor.
 *
 * `RecurringDays` das tarefas legadas recorrentes vale 0 ("sem dias
 * escolhidos"): significa TODO DIA. Tarefa nao recorrente ignora o campo.
 */
import { localParts } from "./localTime.js";

export const ALL_DAYS = 0b0111_1111;

/** Grava o par (isRecurring, recurringDays) sempre de forma canonica. */
export function normalizeRecurrence(
  isRecurring: boolean | undefined,
  recurringDays: number | undefined,
): { isRecurring: boolean; recurringDays: number } {
  if (!isRecurring) return { isRecurring: false, recurringDays: 0 };
  const mask = (recurringDays ?? 0) & ALL_DAYS;
  return { isRecurring: true, recurringDays: mask === 0 ? ALL_DAYS : mask };
}

/** A tarefa vale no dia da semana `dayBit` (um unico bit, como localParts().dayBit)? */
export function isTaskDueOn(isRecurring: boolean, recurringDays: number, dayBit: number): boolean {
  if (!isRecurring) return true;
  return (normalizeRecurrence(true, recurringDays).recurringDays & dayBit) !== 0;
}

const bitIndex = (bit: number) => (bit > 0 ? Math.round(Math.log2(bit)) : 0);

/**
 * Proximo dia (0 = seg ... 6 = dom) em que a tarefa volta a valer, olhando a
 * partir de AMANHA. `null` quando ela ja vale hoje ou nao e recorrente.
 */
export function nextDueDayIndex(isRecurring: boolean, recurringDays: number, dayBit: number): number | null {
  if (isTaskDueOn(isRecurring, recurringDays, dayBit)) return null;
  const today = bitIndex(dayBit);
  for (let i = 1; i <= 7; i++) {
    const idx = (today + i) % 7;
    if (isTaskDueOn(true, recurringDays, 1 << idx)) return idx;
  }
  return null;
}

// ── Placar ──────────────────────────────────────────────────────────────────

export interface TaskCredit {
  /** Quando o tempo foi creditado (aprovacao). */
  at: Date;
  minutes: number;
}

export interface TaskScore {
  /** Minutos ganhos com tarefas hoje (dia local). */
  todayMinutes: number;
  /** Minutos ganhos desde a segunda-feira local desta semana. */
  weekMinutes: number;
  /** Dias seguidos (terminando hoje, ou ontem se hoje ainda nao teve) com >= 1 tarefa aprovada. */
  streakDays: number;
  /** Maior sequencia ja registrada. */
  bestStreakDays: number;
  /** Ja houve tarefa aprovada hoje? (a sequencia de hoje esta "garantida") */
  doneToday: boolean;
}

function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function computeTaskScore(credits: TaskCredit[], now: Date = new Date(), tz?: string | null): TaskScore {
  const nowParts = localParts(now, tz);
  const today = nowParts.date;
  const weekStart = addDays(today, -bitIndex(nowParts.dayBit));

  let todayMinutes = 0;
  let weekMinutes = 0;
  const days = new Set<string>();
  for (const c of credits) {
    const day = localParts(c.at, tz).date;
    if (day > today) continue; // relogio adiantado: nao conta futuro
    days.add(day);
    if (day === today) todayMinutes += c.minutes;
    if (day >= weekStart) weekMinutes += c.minutes;
  }

  // A sequencia ainda esta viva se hoje OU ontem teve tarefa: o dia de hoje
  // nao acabou, entao a crianca ainda pode salva-la.
  let cursor = days.has(today) ? today : addDays(today, -1);
  let streakDays = 0;
  while (days.has(cursor)) {
    streakDays++;
    cursor = addDays(cursor, -1);
  }

  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev !== null && addDays(prev, 1) === d ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }

  return { todayMinutes, weekMinutes, streakDays, bestStreakDays: best, doneToday: days.has(today) };
}
