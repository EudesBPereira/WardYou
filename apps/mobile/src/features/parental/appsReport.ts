/**
 * Quando a tarefa de segundo plano pode PULAR o envio da lista de apps.
 *
 * FIXED 2026-12-22 (Redmi): o aparelho guardava so a "impressao" da ultima lista
 * enviada e, em segundo plano, so reenviava se ela mudasse. O banco do QA foi
 * recriado vazio em 2026-12-20; o telefone seguiu achando que o servidor tinha a
 * lista e nunca mais mandou -- o responsavel via so os 5 apps que configurou.
 * Qualquer perda do lado do servidor (restauracao, crianca removida e
 * readicionada) faria o mesmo. Agora a lista igual so e pulada por 24 h.
 */
export const APPS_RESEND_MS = 24 * 60 * 60 * 1000;

/** Valor gravado: `<impressao>@<ms do envio>`. */
export function appsSentRecord(list: string, now: number): string {
  return `${list}@${now}`;
}

export function canSkipAppsReport(stored: string | null, list: string, now: number): boolean {
  if (!stored) return false;
  const at = stored.lastIndexOf("@");
  // Formato antigo (sem data): reenvia uma vez para sair do estado preso.
  if (at < 0) return false;
  const sentAt = Number(stored.slice(at + 1));
  if (stored.slice(0, at) !== list || !Number.isFinite(sentAt)) return false;
  return now - sentAt >= 0 && now - sentAt < APPS_RESEND_MS;
}
