/**
 * "Ha X min" sem depender de Intl.RelativeTimeFormat (nem sempre presente no
 * Hermes). Devolve so a quantidade e a unidade; quem exibe monta o texto com
 * i18n (chaves `time.ago.*`), para os 4 idiomas.
 */
export type AgoUnit = "now" | "minutes" | "hours" | "days";
export interface AgoParts {
  unit: AgoUnit;
  value: number;
}

export function agoParts(iso: string | null | undefined, now: Date = new Date()): AgoParts | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const diffMs = Math.max(0, now.getTime() - then);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return { unit: "now", value: 0 };
  if (minutes < 60) return { unit: "minutes", value: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { unit: "hours", value: hours };
  return { unit: "days", value: Math.floor(hours / 24) };
}
