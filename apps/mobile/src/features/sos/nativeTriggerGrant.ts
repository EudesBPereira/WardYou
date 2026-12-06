/**
 * Prova, EM MEMORIA, de que o gatilho nativo do antifurto foi validado.
 *
 * Por que existe (E16 / 06 A3): `app/antifurto-triggered.tsx` confere o nonce
 * que so o detector nativo conhece e so entao manda a pessoa para `/sos`
 * passando `nativeTriggeredAt`. Mas `/sos` e uma rota publica do esquema
 * `wardyou://`: qualquer link `wardyou:///sos?nativeTriggeredAt=1` pularia a
 * conferencia e dispararia o SOS + trava. Entao a tela de SOS NAO confia no
 * parametro de URL sozinho -- exige que esta concessao, que so a rota validada
 * escreve, exista para aquele mesmo instante.
 *
 * Fica em memoria de proposito: some se o processo morrer, e um link externo
 * nunca consegue escreve-la.
 */
const GRANT_TTL_MS = 2 * 60_000;
const grants = new Map<string, number>();

/** Chamada SO pela rota que acabou de validar o nonce nativo. */
export function grantNativeTrigger(at: string): void {
  grants.set(at, Date.now());
}

/** O `nativeTriggeredAt` recebido por URL foi validado pelo nativo? */
export function hasNativeTriggerGrant(at: string): boolean {
  const grantedAt = grants.get(at);
  if (grantedAt === undefined) return false;
  if (Date.now() - grantedAt > GRANT_TTL_MS) {
    grants.delete(at);
    return false;
  }
  return true;
}
