// Logica pura (sem expo/React Native): como cada regiao escreve hora, distancia e
// semana. Quem le o aparelho e `deviceRegion.ts`; as telas usam os dois juntos via
// `formatTime.ts`. Regra: o que se GUARDA e neutro ("HH:mm", metros, bit0 = segunda);
// so o que se MOSTRA segue o aparelho.

export type MeasurementSystem = "metric" | "us" | "uk";

/** "22:05" -> "22:05" ou "10:05 PM". Valor que nao for "HH:mm" volta como veio. */
export function clockText(hhmm: string, hour12: boolean): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m || !hour12) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Hora cheia numa celula estreita: "22" ou "10 PM". */
export function hourText(h: number, hour12: boolean): string {
  if (!hour12) return String(h).padStart(2, "0");
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
}

/** Distancia curta com unidade: "150 m", "1.2 km", "490 ft", "0.7 mi". */
export function distanceText(meters: number, system: MeasurementSystem, locale: string): string {
  const num = (v: number) => {
    const o = { maximumFractionDigits: v < 10 ? 1 : 0 };
    try {
      return v.toLocaleString(locale, o);
    } catch {
      return String(Math.round(v * 10) / 10);
    }
  };
  if (system === "us") {
    const feet = meters * 3.28084;
    // Abaixo de 1000 pes em pes, arredondado de 10 em 10 (164 ft nao diz nada a mais que 160).
    return feet < 1000 ? `${Math.round(feet / 10) * 10} ft` : `${num(meters / 1609.344)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  return system === "uk" ? `${num(meters / 1609.344)} mi` : `${num(meters / 1000)} km`;
}

/** Indices (0 = seg ... 6 = dom) na ordem em que a regiao comeca a semana.
 *  `weekStartsOn` como no date-fns: 0 = domingo, 1 = segunda, 6 = sabado. */
export function weekOrder(weekStartsOn: number): number[] {
  const first = (weekStartsOn + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => (first + i) % 7);
}

/** Rua e numero na ordem do pais ("111 8th Avenue", "Hauptstrasse 5", "Rua Augusta, 100").
 *  A ordem vem do endereco completo que o sistema montou; sem ele, "rua, numero". */
export function streetLine(street?: string | null, number?: string | null, full?: string | null): string {
  if (!street || !number) return street || number || "";
  for (const line of [`${number} ${street}`, `${number}, ${street}`, `${street} ${number}`]) {
    if (full?.includes(line)) return line;
  }
  return `${street}, ${number}`;
}
