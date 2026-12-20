/** Duracao curta e traduzida: 45 -> "45 min", 90 -> "1 h 30 min", 120 -> "2 h".
 *  Reusa as chaves ja existentes parental.minutes / parental.duration.* (4 idiomas). */
export function formatMinutes(t: (key: string, opts?: Record<string, unknown>) => string, min: number): string {
  const total = Math.max(0, Math.round(min));
  if (total < 60) return t("parental.minutes", { n: total });
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? t("parental.duration.h", { h }) : t("parental.duration.hm", { h, m });
}
