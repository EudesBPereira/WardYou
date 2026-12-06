/**
 * Contas excluidas cujo access token (JWT, 15 min) ainda e valido
 * criptograficamente. `authenticate` e o handshake do Socket.IO consultam isto,
 * entao a exclusao vale NA HORA em vez de ao fim do token.
 *
 * Estado por PROCESSO (como o rate limit): com replica unica (decisao D7) basta.
 * Um restart perde a lista, mas o refresh ja nao existe e `IsActive = false`
 * derruba `/profile/me`; a janela residual e de no maximo ACCESS_TOKEN_MINUTES.
 * A TTL abaixo cobre o token mais longo possivel com folga.
 */
const TTL_MS = 60 * 60_000;
const revoked = new Map<string, number>();

export function revokeUserSessions(userId: string, now: number = Date.now()): void {
  for (const [id, until] of revoked) if (until <= now) revoked.delete(id);
  revoked.set(userId, now + TTL_MS);
}

export function isRevokedUser(userId: string | undefined, now: number = Date.now()): boolean {
  if (!userId) return false;
  const until = revoked.get(userId);
  if (until === undefined) return false;
  if (until <= now) {
    revoked.delete(userId);
    return false;
  }
  return true;
}
