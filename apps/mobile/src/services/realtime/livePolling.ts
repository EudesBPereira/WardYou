/**
 * Intervalo de consulta periodica conforme o tempo real (Socket.IO) esteja
 * conectado. Puro, para teste.
 *
 * Com o socket de pe, o servidor ja avisa cada posicao nova e cada SOS
 * (LocationUpdated, SosTriggered, SosUpdated); a consulta periodica vira so
 * reserva. Medido no QA em 2026-12-21: as telas abertas (mapa a cada 20 s,
 * SOS a cada 20 e 30 s) eram a maior parte da carga, e uma replica saturava
 * em ~25 pedidos/s. Sem socket, volta ao ritmo curto de antes.
 *
 * Para o SOS ha ainda o push de alta prioridade: tres caminhos independentes.
 */
export const LIVE_POLL = {
  familyMap: { offline: 20_000, live: 120_000 },
  sosActive: { offline: 20_000, live: 60_000 },
  sosIncoming: { offline: 30_000, live: 60_000 },
} as const;

export function pollInterval(rule: { offline: number; live: number }, realtimeConnected: boolean): number {
  return realtimeConnected ? rule.live : rule.offline;
}
