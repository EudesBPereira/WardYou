/**
 * Traduz o erro da exclusao de conta (K4) na chave i18n da mensagem.
 * Funcao pura: nao depende de React Native nem da classe ApiError (olha so a
 * forma do erro), para ser testada em Node.
 *
 * Importante: senha errada e 403, NUNCA 401 -- o cliente trata 401 como "token
 * vencido" e desloga.
 */
export type DeleteAccountErrorKey =
  | "privacy.deleteError.wrongPassword"
  | "privacy.deleteError.passwordRequired"
  | "privacy.deleteError.childrenWithoutGuardian"
  | "privacy.deleteError.tooMany"
  | "privacy.deleteError.network"
  | "privacy.deleteError.generic";

export function deleteAccountErrorKey(err: unknown): DeleteAccountErrorKey {
  const e = err as { name?: string; status?: number; code?: string } | null;
  if (e && e.name === "ApiError" && typeof e.status === "number") {
    if (e.status === 403 && e.code === "INVALID_PASSWORD") return "privacy.deleteError.wrongPassword";
    if (e.status === 400 && e.code === "PASSWORD_REQUIRED") return "privacy.deleteError.passwordRequired";
    if (e.status === 409 && e.code === "CHILDREN_WITHOUT_GUARDIAN") return "privacy.deleteError.childrenWithoutGuardian";
    if (e.status === 429) return "privacy.deleteError.tooMany";
    return "privacy.deleteError.generic";
  }
  // fetch() rejeita com TypeError quando nao ha rede.
  if (e && (e.name === "TypeError" || e.name === "AbortError")) return "privacy.deleteError.network";
  return "privacy.deleteError.generic";
}

/** Erros que ainda deixam o usuario tentar de novo dentro do mesmo dialogo. */
export function isRetryableInDialog(key: DeleteAccountErrorKey): boolean {
  return (
    key === "privacy.deleteError.wrongPassword" ||
    key === "privacy.deleteError.passwordRequired" ||
    key === "privacy.deleteError.network" ||
    key === "privacy.deleteError.generic"
  );
}
