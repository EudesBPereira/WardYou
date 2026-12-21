/**
 * Regras de bateria do trajeto, puras (testes em tripBattery.test.ts).
 *
 * O app economiza bateria (apps/mobile/src/services/location/tripPowerRules.ts):
 * andando envia a cada 30-60 s; parado ou com bateria baixa, a cada 5 min. Cada
 * envio diz quando vem o proximo (`nextReportSeconds`). O servidor usa isso para
 * duas coisas:
 *  - nao cutucar (push silenciosa `trip-resume`) quem esta so parado: antes a
 *    cutucada saia com 2 min sem posicao, o que acordaria o celular parado a toa;
 *  - avisar os companheiros quando a bateria fica baixa e quando o celular
 *    provavelmente apagou, com a ultima posicao conhecida.
 */

export const LOW_BATTERY_PERCENT = 15;
export const DEAD_BATTERY_PERCENT = 10;
const DEFAULT_REPORT_SECONDS = 300;
const MIN_STALE_MS = 2 * 60_000;
const MIN_DEAD_MS = 10 * 60_000;

/** Intervalo informado pelo app, dentro de limites sensatos. */
export function clampReportSeconds(s: number | undefined): number | undefined {
  if (s == null || !Number.isFinite(s)) return undefined;
  return Math.min(Math.max(Math.round(s), 10), 30 * 60);
}

/** Sem posicao ha mais que isto = o servico do celular parou: vale cutucar. */
export function nudgeStaleMs(reportSeconds: number | undefined): number {
  if (!reportSeconds) return MIN_STALE_MS;
  return Math.max(MIN_STALE_MS, reportSeconds * 1500 + 60_000);
}

export function isLowBattery(level: number | null | undefined, charging: boolean | null | undefined): boolean {
  return level != null && level <= LOW_BATTERY_PERCENT && charging !== true;
}

/**
 * O ultimo envio veio com bateria quase no fim e o proximo nao chegou: o celular
 * provavelmente desligou. Espera dois ciclos e pelo menos 10 min, para nao
 * confundir com um tunel ou um envio atrasado.
 */
export function isLikelyDead(
  last: { BatteryLevel: number | null; IsCharging: boolean | null; ReceivedAt: Date },
  reportSeconds: number | undefined,
  now: number,
): boolean {
  if (last.BatteryLevel == null || last.BatteryLevel > DEAD_BATTERY_PERCENT || last.IsCharging === true) return false;
  const wait = Math.max(MIN_DEAD_MS, (reportSeconds ?? DEFAULT_REPORT_SECONDS) * 2000 + 2 * 60_000);
  return now - last.ReceivedAt.getTime() > wait;
}
