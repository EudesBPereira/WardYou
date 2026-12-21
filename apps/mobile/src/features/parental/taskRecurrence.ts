/**
 * Recorrencia das tarefas. `recurringDays` usa a MESMA convencao de
 * `daysOfWeek` dos horarios (sono/bloqueio): bit0 = segunda ... bit6 = domingo;
 * 127 = todos os dias. Em tarefa recorrente legada, 0 tambem significa "todo dia".
 */
export const ALL_DAYS = 0b0111_1111;
export const WEEKDAYS_MON_FRI = 0b0001_1111;

export type RepeatMode = "once" | "daily" | "days";

/** Corpo enviado a API para o modo escolhido no modal. */
export function repeatPayload(
  mode: RepeatMode,
  days: number,
): { isRecurring: boolean; recurringDays: number } {
  if (mode === "once") return { isRecurring: false, recurringDays: 0 };
  if (mode === "daily") return { isRecurring: true, recurringDays: ALL_DAYS };
  return { isRecurring: true, recurringDays: days & ALL_DAYS };
}

/** Modo + dias a exibir para uma tarefa ja criada. */
export function describeRecurrence(task: { isRecurring: boolean; recurringDays: number }): {
  mode: RepeatMode;
  days: number;
} {
  if (!task.isRecurring) return { mode: "once", days: 0 };
  const days = (task.recurringDays ?? 0) & ALL_DAYS;
  if (days === 0 || days === ALL_DAYS) return { mode: "daily", days: ALL_DAYS };
  return { mode: "days", days };
}

/** Indices (0 = seg ... 6 = dom) dos dias marcados. */
export function daysToIndexes(days: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 7; i++) if (days & (1 << i)) out.push(i);
  return out;
}
