/**
 * Quando o SOS insiste em sair. Puro, para teste.
 *
 * Em 2026-12-21 um SOS disparado sem rede ficou "Enviando o alerta..." para
 * sempre e nunca chegou, nem com a rede de volta: o OkHttp do React Native nao
 * tem tempo limite (o pedido pendurava) e havia so duas novas tentativas.
 * Agora cada tentativa tem tempo limite curto e falha de REDE e reenviada por
 * ~30 min. Repetir e seguro: o servidor junta SOS duplicados.
 */
export type SosFailure = "client" | "server" | "network";

/** Tempo limite de cada tentativa de envio. */
export const SOS_ATTEMPT_TIMEOUT_MS = 15_000;
/** Por quanto tempo uma falha de rede continua sendo reenviada. */
export const SOS_NETWORK_RETRY_WINDOW_MS = 30 * 60_000;
const SERVER_RETRIES = 4;
const DELAYS_MS = [2_000, 5_000, 10_000];
const STEADY_DELAY_MS = 15_000;

/** `failures` = quantas tentativas ja falharam; `elapsedMs` = desde a primeira. */
export function shouldRetrySos(failures: number, kind: SosFailure, elapsedMs: number): boolean {
  if (kind === "client") return false; // 4xx: o servidor recusou, insistir nao muda
  if (kind === "server") return failures < SERVER_RETRIES;
  return elapsedMs < SOS_NETWORK_RETRY_WINDOW_MS;
}

export function sosRetryDelay(failures: number): number {
  return DELAYS_MS[failures - 1] ?? STEADY_DELAY_MS;
}
