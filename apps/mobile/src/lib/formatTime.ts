import i18n from "@/i18n";
import { dateLocale } from "@/lib/dateLocale";
import { measurementSystem, usesHour12 } from "@/lib/deviceRegion";
import { clockText, distanceText } from "@/lib/regional";

/**
 * Achado de QA 2026-09-11: "Atividade recente" (app/privacy.tsx) e o
 * `closedLabel` de uma viagem (features/trips/queries.ts) chamavam
 * `toLocaleString()` NU -- sem locale, sem opcoes -- o que usa o idioma do
 * SISTEMA OPERACIONAL do aparelho, nao o idioma que o proprio app escolheu
 * (i18next). Resultado visto em campo: app inteiro em portugues, mas a data
 * saindo em formato americano "9/11/2026, 6:55:14 PM" (M/D/AAAA + AM/PM) --
 * facil de ler "9/11" como 9 de novembro quando e 11 de setembro. Usa o
 * idioma ATUAL do app (i18n.language: "pt"/"en"/"es"/"fr", aceitos como BCP-47
 * validos) em vez de deixar o SO decidir, com dia/mes/ano de 2 digitos na ordem da
 * regiao do aparelho. A hora segue o relogio do telefone (12 h com AM/PM ou 24 h).
 */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(dateLocale(i18n.language), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: usesHour12(),
  });
}

/** Dia, mes e hora, sem ano ("26/12, 19:40"). */
export function formatDayTime(iso: string): string {
  return new Date(iso).toLocaleString(dateLocale(i18n.language), {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: usesHour12(),
  });
}

/** So a hora de um instante. */
export function formatClock(at: string | number | Date): string {
  return new Date(at).toLocaleTimeString(dateLocale(i18n.language), { hour: "2-digit", minute: "2-digit", hour12: usesHour12() });
}

/** Horario guardado como "HH:mm" (sono, bloqueio, remedio) do jeito que o aparelho escreve hora. */
export function clockLabel(hhmm: string): string {
  return clockText(hhmm, usesHour12());
}

/** Metros -> "150 m" / "490 ft", na unidade da regiao do aparelho. */
export function formatDistance(meters: number): string {
  return distanceText(meters, measurementSystem(), dateLocale(i18n.language));
}

/**
 * "HH:mm" for a timestamp from today (device-local calendar day), else
 * "DD/MM, HH:mm".
 *
 * Bug de campo #5: trip member "last seen" always rendered as a bare
 * time-of-day ("Visto às 7:18 PM"), even for a fix reported the previous
 * evening. Next to the current clock that reads as an impossible *future*
 * timestamp instead of what it actually is — a stale, ~20h-old position.
 * Including the date whenever it isn't today removes the illusion.
 */
export function formatSeenAt(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  // Mesmo idioma do app, nao o do SO -- ver formatDateTime acima.
  return sameDay ? formatClock(d) : formatDayTime(iso);
}
