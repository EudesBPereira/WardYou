/**
 * Pedido de permissao do sistema que NAO confia no `canAskAgain` do Expo.
 *
 * No Android, o Expo deriva `canAskAgain` de `shouldShowRequestPermissionRationale`
 * e marca `denied` assim que o app JA PERGUNTOU uma vez (flag em SharedPreferences
 * que sobrevive a `install -r`). Esse par mente em dois casos comuns: a pessoa
 * fechou o dialogo sem responder (voltar/tocar fora) e o app reinstalado por
 * cima. Os dois dao `canAskAgain = false` com o sistema ainda disposto a
 * mostrar o dialogo. Visto em aparelho em 2026-12-06: a home dizia "permissao
 * negada" e o toque jogava direto nas Informacoes do app, sem nunca ter pedido.
 *
 * Regra daqui: SEMPRE tentar o pedido do sistema. Se ele voltar nao concedido
 * rapido demais para ter havido dialogo, o sistema nao mostrou nada (negativa
 * permanente de verdade) -- ai sim, Ajustes do app.
 */

/** Abaixo disto o sistema respondeu sem dialogo (o mais rapido que um humano
 *  recusa e bem acima: o dialogo leva ~300 ms so para animar a entrada). */
export const NO_DIALOG_MS = 400;

export function dialogWasShown(elapsedMs: number): boolean {
  return elapsedMs >= NO_DIALOG_MS;
}

export async function askSystemThenSettings<T extends { status: string }>(
  request: () => Promise<T>,
  openSettings: () => void,
  now: () => number = Date.now,
): Promise<T> {
  const t0 = now();
  const res = await request();
  if (res.status !== "granted" && !dialogWasShown(now() - t0)) openSettings();
  return res;
}
