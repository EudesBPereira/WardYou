// Regra pura do cartao "Convide o outro responsavel" (aba Familia).
// Sem imports: roda direto no node:test (ver guardianInvite.test.ts).

export interface InviteGuardianInput {
  /** Perfil do usuario atual (useMyProfile().appProfile). */
  appProfile: string;
  /** Papeis dos membros ATIVOS da familia (admin/guardian/child/elder/member/...). */
  activeRoles: readonly string[];
  /** Ja dispensou o cartao neste aparelho (storage persistente). */
  dismissed: boolean;
}

/** Mostra quando: o usuario e responsavel, a familia ja tem >=1 crianca, ele e o
 *  UNICO responsavel/admin e ainda nao dispensou. Lugar de estado e a home; o
 *  convite e uma sugestao, entao vive na aba Familia. */
export function shouldOfferGuardianInvite(i: InviteGuardianInput): boolean {
  if (i.dismissed || i.appProfile !== "guardian") return false;
  const children = i.activeRoles.filter((r) => r === "child" || r === "dependent").length;
  const responsibles = i.activeRoles.filter((r) => r === "admin" || r === "guardian").length;
  return children >= 1 && responsibles === 1;
}
