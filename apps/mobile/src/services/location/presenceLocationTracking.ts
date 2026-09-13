// Web stub: não há foreground-service / rastreamento em segundo plano do SO
// na web, então isto é no-op — mesma decisão de tripLocationTracking.ts. A
// presença no mapa web depende só do relatório em primeiro plano
// (useReportLocation), já existente. A implementação real fica em
// presenceLocationTracking.native.ts (resolvido em iOS/Android).

export interface TrackingNotification {
  title: string;
  body: string;
}

export async function ensurePresenceLocationTracking(
  _enabled: boolean,
  _notification: TrackingNotification,
): Promise<void> {
  /* no-op na web */
}

export async function stopPresenceLocationTracking(): Promise<void> {
  /* no-op na web */
}

/**
 * A tarefa de presença está rodando agora? `null` = não dá para medir (na
 * web ela nem existe) — mesmo critério da versão nativa.
 */
export async function isPresenceTrackingRunning(): Promise<boolean | null> {
  return null;
}
