/**
 * Regras PURAS da tarefa de presenca em segundo plano (presenceLocationTracking.native.ts).
 * Ficam aqui, sem importar nada nativo, para o `node --test` conseguir carrega-las.
 *
 * Todas existem para a mesma finalidade: o log `[wardyou-presence]` dizer o RESULTADO de cada
 * etapa (evento recebido, idade da posicao, status do POST, tempo desde o ultimo envio aceito)
 * em vez de so a intencao -- ver CLAUDE.md ("logue o resultado, nao a intencao").
 */

/** 8 primeiros caracteres do eventId do expo-task-manager (o mesmo prefixo que o log nativo
 *  `wardyou-presence: taskmgr: ...` imprime), para casar a linha nativa com a linha do JS. */
export function shortEventId(eventId: unknown): string {
  return typeof eventId === "string" && eventId.length > 0 ? eventId.slice(0, 8) : "?";
}

/** Idade da posicao em ms (`null` se o carimbo nao for um numero finito). Nunca negativa:
 *  relogio do aparelho adiantado em relacao ao carimbo do fix nao vira "idade do futuro". */
export function fixAgeMs(timestamp: unknown, now: number): number | null {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return null;
  return Math.max(0, now - timestamp);
}

/** Bateria 0-100 inteira a partir do `getBatteryLevelAsync` (0..1; -1 = indisponivel). */
export function batteryPercentFromLevel(level: unknown): number | null {
  if (typeof level !== "number" || !Number.isFinite(level) || level < 0) return null;
  return Math.min(100, Math.max(0, Math.round(level * 100)));
}

/** `status` do POST: 0 = a requisicao nem teve resposta (rede/DNS/TLS). */
export function isPostOk(status: number): boolean {
  return status >= 200 && status < 300;
}

export function describePostStatus(status: number): string {
  if (isPostOk(status)) return `ok (${status})`;
  if (status === 0) return "sem resposta (rede/DNS/TLS)";
  if (status === 401) return "401 (token recusado)";
  if (status >= 500) return `${status} (erro do servidor)`;
  return `recusado status=${status}`;
}

/** Minutos inteiros entre dois instantes; `null` se nunca houve envio aceito. */
export function minutesSince(timestamp: number | null, now: number): number | null {
  if (timestamp == null || !Number.isFinite(timestamp)) return null;
  return Math.max(0, Math.floor((now - timestamp) / 60_000));
}

/** Texto do "ultimo envio aceito" para o log de entrada da tarefa. */
export function describeLastOk(timestamp: number | null, now: number): string {
  const min = minutesSince(timestamp, now);
  return min == null ? "nenhum envio aceito registrado ainda" : `ultimo envio aceito ha ${min} min`;
}
