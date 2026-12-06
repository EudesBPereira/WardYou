// Papel pretendido carregado DENTRO do codigo de convite (K8).
//
// family_invites nao tem coluna de papel e o schema e congelado, entao o papel
// viaja no proprio codigo: convite com papel tem 11 caracteres e o primeiro e o
// papel; convite sem papel segue com 10 (e o codigo permanente da familia, com 8).
// Por ser decodificado no servidor, nao da para um link adulterado trocar o papel
// de um convite que o admin emitiu como "crianca" -- e o papel ainda e so a
// INTENCAO: quem decide e a aprovacao do admin.
import { ROLE } from "../services/familyRoles.js";

const ROLE_TO_CHAR: Record<number, string> = {
  [ROLE.child]: "C",
  [ROLE.elder]: "E",
  [ROLE.member]: "M",
  [ROLE.guardian]: "G",
};
const CHAR_TO_ROLE: Record<string, number> = Object.fromEntries(
  Object.entries(ROLE_TO_CHAR).map(([role, ch]) => [ch, Number(role)]),
);

/** Tamanho do codigo de convite COM papel (prefixo + 10 aleatorios). */
export const ROLE_INVITE_CODE_LENGTH = 11;

/** Papeis que um convite pode carregar (admin nao: nao se convida ninguem como admin). */
export const INVITABLE_ROLES = ["child", "elder", "member", "guardian"] as const;

export function inviteRolePrefix(role: number | undefined): string {
  return role === undefined ? "" : (ROLE_TO_CHAR[role] ?? "");
}

/** Papel (int) que o codigo carrega, ou null quando e um convite sem papel. */
export function decodeInviteRole(code: string): number | null {
  if (code.length !== ROLE_INVITE_CODE_LENGTH) return null;
  return CHAR_TO_ROLE[code[0]!.toUpperCase()] ?? null;
}
