/**
 * Regras puras das zonas seguras (dentro/fora e o texto do aviso).
 *
 * HISTERESE NA SAIDA: com o limiar unico (distancia <= raio), uma posicao
 * parada perto da borda oscila dentro/fora a cada leitura de GPS (erro tipico
 * de 10-50 m). Enquanto o aviso era so realtime isso passava despercebido;
 * com push, viraria uma rajada de "saiu/chegou". Entrar continua exigindo
 * estar dentro do raio; sair exige passar do raio MAIS uma folga.
 */
import type { PushKey, PushParam, PushParams } from "./pushMessages.js";

export const EXIT_MARGIN_MIN_M = 50;
export const EXIT_MARGIN_RATIO = 0.2;

export function exitMargin(radiusM: number): number {
  return Math.max(EXIT_MARGIN_MIN_M, radiusM * EXIT_MARGIN_RATIO);
}

/** Novo estado dentro/fora. `wasInside` null = primeira leitura (linha de base). */
export function nextInside(wasInside: boolean | null, distanceM: number, radiusM: number): boolean {
  if (wasInside === true) return distanceM <= radiusM + exitMargin(radiusM);
  return distanceM <= radiusM;
}

/** Push de chegada/saida para os adultos da familia (texto no catalogo, por idioma). */
export function zoneAlertSpec(personName: string | PushParam, zoneName: string, entered: boolean): { key: PushKey; params: PushParams } {
  return { key: entered ? "zone.entered" : "zone.left", params: { name: personName, zone: zoneName } };
}
