/**
 * "A posição mostrada pode não ser a de agora" — item pedido pelo fundador
 * (2026-09-11) depois de confirmar por código que o rastreamento de
 * localização SÓ existia: (a) durante uma viagem ativa, com a permissão de
 * segundo plano concedida, ou (b) enquanto o app está aberto na Home da
 * criança (heartbeat de 60s via setInterval, morre no fechamento do app).
 * Fora dessas duas janelas, NADA reportava posição.
 *
 * ATUALIZADO 2026-09-13: existe agora uma TERCEIRA janela — a tarefa de
 * presença (`presenceLocationTracking.native.ts` + `usePresenceLocationBroadcast`),
 * que reporta com o app fechado, fora de viagem, enquanto o próprio membro
 * não desligar "Compartilhar localização". Isto reduz bastante os casos de
 * posição velha, mas NÃO os elimina: a cadência é de ~12min (não instantânea
 * como a de viagem), a tarefa fica pausada durante uma viagem ativa (a de
 * viagem cobre nesse período) e exige a permissão "o tempo todo" — sem ela,
 * ou com o consentimento desligado, a lacuna documentada aqui continua
 * existindo exatamente como antes. Este aviso visual continua necessário.
 *
 * Consequência real: o responsável pode abrir o mapa e ver a posição de
 * ONTEM, ao lado de um selo "Online agora" vindo do heartbeat (presença) —
 * dois fatos verdadeiros que, lidos juntos, sugerem um terceiro que é falso
 * ("está aqui agora"). `family/[memberId].tsx` já separa os dois rótulos;
 * isto adiciona o destaque visual que falta quando a posição está velha o
 * bastante pra a suposição de atualidade deixar de ser razoável.
 */

/** Acima disto, uma legenda de "visto às HH:mm" deixa de ser suficiente —
 *  precisa de destaque visual, nao so o timestamp cru. 30min: generoso o
 *  bastante para nao acender por um app fechado ha poucos minutos, apertado
 *  o bastante para nao deixar "a posicao de ontem" passar em silencio. */
export const LOCATION_STALE_THRESHOLD_MS = 30 * 60_000;

export function isLocationStale(capturedAtIso: string | null | undefined, now: Date = new Date()): boolean {
  if (!capturedAtIso) return false; // sem timestamp nenhum: nada a marcar como velho aqui
  const capturedAt = new Date(capturedAtIso).getTime();
  if (Number.isNaN(capturedAt)) return false;
  return now.getTime() - capturedAt > LOCATION_STALE_THRESHOLD_MS;
}
