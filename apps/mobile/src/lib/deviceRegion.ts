import { getCalendars, getLocales } from "expo-localization";
import type { MeasurementSystem } from "./regional";

/** Relogio de 12 h? Lido a cada uso: a pessoa pode trocar nos ajustes do telefone.
 *  Sem informacao (alguns navegadores), 24 h, que nao e ambiguo. */
export function usesHour12(): boolean {
  return getCalendars()[0]?.uses24hourClock === false;
}

/** Primeiro dia da semana no formato do date-fns (0 = domingo). Sem informacao, segunda (ISO 8601). */
export function weekStartsOn(): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  const first = getCalendars()[0]?.firstWeekday; // 1 = domingo ... 7 = sabado
  return (first ? first - 1 : 1) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

export function measurementSystem(): MeasurementSystem {
  return getLocales()[0]?.measurementSystem ?? "metric";
}
