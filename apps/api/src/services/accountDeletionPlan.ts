/**
 * Regra PURA do que acontece com uma familia quando um membro some (exclusao de
 * conta). Sem Prisma de proposito: e a parte que decide se alguem fica sem
 * responsavel, e por isso tem teste direto.
 */
import { ROLE } from "./familyService.js";

export interface RemainingMember {
  memberId: string;
  userId: string | null;
  role: number;
  joinedAt: Date;
}

export type FamilyPlan =
  | { action: "keep" }
  | { action: "delete-family" }
  /** Sobraram so idosos/dependentes sem nenhum adulto gestor: a familia e encerrada. */
  | { action: "dissolve" }
  | { action: "promote"; memberId: string; userId: string | null; from: number }
  /** Sobraram criancas e nenhum adulto: nao se apaga nada, o usuario precisa resolver. */
  | { action: "block"; code: "CHILDREN_WITHOUT_GUARDIAN" };

function earliest(list: RemainingMember[]): RemainingMember | undefined {
  return [...list].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())[0];
}

/**
 * @param leavingRole papel de quem esta saindo na familia
 * @param remaining   membros ATIVOS que ficam (ja sem quem esta saindo)
 *
 * 1. ninguem fica                           -> apaga a familia;
 * 2. quem sai nao gere (membro/crianca/...) -> segue como esta;
 * 3. fica um admin                          -> segue;
 * 4. senao o guardian mais antigo vira admin; senao o `member` mais antigo;
 * 5. senao, se ficam criancas              -> BLOQUEIA (409): crianca nunca fica sem adulto por efeito colateral;
 * 6. senao (so idosos/dependentes)         -> encerra a familia.
 */
export function planFamilyAfterRemoval(leavingRole: number, remaining: RemainingMember[]): FamilyPlan {
  if (remaining.length === 0) return { action: "delete-family" };
  if (leavingRole !== ROLE.admin && leavingRole !== ROLE.guardian) return { action: "keep" };
  if (remaining.some((m) => m.role === ROLE.admin)) return { action: "keep" };

  const guardian = earliest(remaining.filter((m) => m.role === ROLE.guardian));
  if (guardian) return { action: "promote", memberId: guardian.memberId, userId: guardian.userId, from: ROLE.guardian };
  const adult = earliest(remaining.filter((m) => m.role === ROLE.member));
  if (adult) return { action: "promote", memberId: adult.memberId, userId: adult.userId, from: ROLE.member };

  if (remaining.some((m) => m.role === ROLE.child)) return { action: "block", code: "CHILDREN_WITHOUT_GUARDIAN" };
  return { action: "dissolve" };
}

/** Chaves do MetadataJson que sobrevivem a anonimizacao (registro de acesso + elo com o SOS). */
export const AUDIT_KEYS_KEPT_AFTER_ERASURE = ["ip", "port", "forwardedFor", "sosId"] as const;

/** Espelho em JS do que o SQL de anonimizacao faz — usado so para teste/documentacao da regra. */
export function anonymizeAuditMetadata(meta: unknown): Record<string, unknown> | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const out: Record<string, unknown> = {};
  for (const k of AUDIT_KEYS_KEPT_AFTER_ERASURE) {
    if (k in (meta as Record<string, unknown>)) out[k] = (meta as Record<string, unknown>)[k];
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** E-mail sentinela de uma conta excluida (UNIQUE preservado, dominio reservado `.invalid`). */
export function deletedEmail(userId: string): string {
  return `deleted-${userId}@deleted.wardyou.invalid`;
}
