import { prisma } from "../db.js";
import { CONSENT_TYPE } from "./consentTypes.js";

/** Ano de nascimento declarado no cadastro (K1), ou null (conta antiga/Google). */
export async function getDeclaredBirthYear(userId: string): Promise<number | null> {
  const row = await prisma.user_consents.findFirst({
    where: { UserId: userId, Type: CONSENT_TYPE.AgeDeclaration },
    orderBy: { GrantedAt: "desc" },
    select: { Version: true },
  });
  const year = row ? Number(row.Version) : NaN;
  return Number.isInteger(year) ? year : null;
}

/** True quando o ano declarado indica menos de 18 anos (ano civil; nao inventa data). */
export function isMinorByBirthYear(birthYear: number | null, now: Date = new Date()): boolean {
  return birthYear !== null && now.getUTCFullYear() - birthYear < 18;
}
