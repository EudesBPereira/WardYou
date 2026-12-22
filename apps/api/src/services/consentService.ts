import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { withAdvisoryLock } from "../lib/dbLock.js";
import { ROLE, STATUS } from "./familyService.js";
import { writeAudit } from "./auditService.js";
import { localParts } from "../lib/localTime.js";
import { userTimeZone, userTimeZones } from "./timeZoneService.js";
import { getDeclaredBirthYear, isMinorByBirthYear } from "../lib/declaredAge.js";
import { pushToUsers } from "./pushService.js";

// ConsentType (legacy domain enum + tipos de 2026-12). Names are what the mobile
// client speaks. Definido em lib/consentTypes.ts (ver o motivo la).
import {
  CONSENT_TYPE,
  USER_SELF_SERVICE_TYPES,
  FAMILY_GRANTABLE_TYPES,
  type ConsentTypeName,
  type DisclosureKind,
} from "../lib/consentTypes.js";
export { CONSENT_TYPE };
export type { ConsentTypeName };
const CONSENT_TYPE_NAMES: Record<number, ConsentTypeName> = Object.fromEntries(
  Object.entries(CONSENT_TYPE).map(([k, v]) => [v, k as ConsentTypeName]),
) as Record<number, ConsentTypeName>;

// Exported: sos.ts reuses these to know who manages consent for a family
// (guardians/admins) and who is a managed dependent (the floor — see
// whoReceivesFamilySos below).
export const MANAGEMENT_ROLES = new Set<number>([ROLE.admin, ROLE.guardian]);
export const DEPENDENT_ROLES = new Set<number>([ROLE.child, ROLE.elder, ROLE.dependent]);
const STATUS_DISABLED = 2;
/** Papeis cujo consentimento o responsavel pode dar em nome da pessoa: so crianca. */
export const CONSENT_BY_GUARDIAN_ROLES = new Set<number>([ROLE.child]);

/**
 * Esta pessoa conta como CRIANCA para fins de consentimento por terceiro?
 * (politica de stalkerware da Play: so menor pode ser acompanhado, e so por responsavel)
 *  - o papel na familia precisa ser crianca; e
 *  - quem declarou, no cadastro, ter 18 anos ou mais NAO e crianca, seja qual for o
 *    papel que alguem lhe deu -- passa a regra de adulto (so o proprio consentimento).
 * Sem declaracao de idade (conta antiga) vale o papel: nao inventa idade.
 */
export function isTreatedAsChild(role: number | null, birthYear: number | null, now: Date = new Date()): boolean {
  if (role === null || !CONSENT_BY_GUARDIAN_ROLES.has(role)) return false;
  return birthYear === null || isMinorByBirthYear(birthYear, now);
}

/**
 * Consent types that default to ON (granted) in the absence of any row,
 * instead of the usual default-OFF/absent-means-not-granted rule that every
 * other type here follows. Keep this list short and deliberate; default-on is
 * the exception, not the pattern.
 *
 * - `SosReceive`: a life-safety alert must not be silent-by-default just
 *   because nobody has ever touched the toggle. See whoReceivesFamilySos.
 * - `LocationSharing` JA FOI default-on (decisao de 2026-09-13) e deixou de ser
 *   em 2026-12-06 (D4, pre-lancamento): compartilhar a PROPRIA posicao e opt-in
 *   para adulto -- LGPD (consentimento livre e inequivoco) e a politica de
 *   stalkerware da Play ("mesmo com permissao") proibem ligar por padrao. Sem
 *   linha = nao compartilha. Crianca continua coberta pelo consentimento
 *   parental (family_consents, gravado na aprovacao -- ver familyService).
 */
const DEFAULT_ON_TYPES = new Set<number>([CONSENT_TYPE.SosReceive]);

function resolveType(type: string, allowed?: Set<number>): number {
  // Accept the enum name ("LocationSharing") or its numeric value.
  let resolved: number | undefined;
  if (Object.prototype.hasOwnProperty.call(CONSENT_TYPE, type)) resolved = CONSENT_TYPE[type as ConsentTypeName];
  else {
    const n = Number(type);
    if (CONSENT_TYPE_NAMES[n]) resolved = n;
  }
  if (resolved === undefined) throw new AppError("ValidationError", "Tipo de consentimento inválido.", 400);
  if (allowed && !allowed.has(resolved)) {
    throw new AppError("INVALID_CONSENT_TYPE", "Este tipo de consentimento não pode ser gerenciado por aqui.", 400);
  }
  return resolved;
}

interface ConsentRow {
  Id: string;
  Type: number;
  Version: string;
  AllowedFromHour: number | null;
  AllowedToHour: number | null;
  GrantedAt: Date;
  RevokedAt: Date | null;
  IsActive: boolean;
}

function mapConsent(c: ConsentRow & { UserId?: string; GrantedByUserId?: string }) {
  return {
    id: c.Id,
    type: CONSENT_TYPE_NAMES[c.Type] ?? "DataAccess",
    version: c.Version,
    allowedFromHour: c.AllowedFromHour,
    allowedToHour: c.AllowedToHour,
    grantedAt: c.GrantedAt.toISOString(),
    revokedAt: c.RevokedAt?.toISOString() ?? null,
    isActive: c.IsActive,
    ...(c.UserId ? { userId: c.UserId } : {}),
    ...(c.GrantedByUserId ? { grantedByUserId: c.GrantedByUserId } : {}),
  };
}

function validate(version: string | undefined, from?: number | null, to?: number | null) {
  if (!version?.trim()) throw new AppError("ValidationError", "A versão do consentimento é obrigatória.");
  for (const h of [from, to]) {
    if (h !== undefined && h !== null && (h < 0 || h > 23)) {
      throw new AppError("ValidationError", "As horas permitidas devem estar entre 0 e 23.");
    }
  }
}

export interface AcceptConsentInput {
  version: string;
  allowedFromHour?: number | null;
  allowedToHour?: number | null;
}

/**
 * Tell the *other* guardians/admins in this user's families that they turned
 * their own location sharing on/off.
 *
 * Why it's a push and not just a UI state: when someone stops sharing, the map
 * simply goes quiet for them — from a co-parent's side that is indistinguishable
 * from a dead battery, a crash, or a bug. Announcing it makes the silence
 * *explained* instead of alarming. Guardians only (the people accountable for
 * the family), never the person who flipped it, and best-effort like every other
 * push — a delivery failure must not fail the consent change itself.
 */
async function notifyLocationSharingChange(userId: string, enabled: boolean): Promise<void> {
  try {
    const memberships = await prisma.family_members.findMany({
      where: { UserId: userId, Status: STATUS.active },
      select: { FamilyId: true },
    });
    const familyIds = [...new Set(memberships.map((m) => m.FamilyId))];
    if (familyIds.length === 0) return;

    const managers = await prisma.family_members.findMany({
      where: {
        FamilyId: { in: familyIds },
        Status: STATUS.active,
        Role: { in: [ROLE.admin, ROLE.guardian] },
        UserId: { not: null },
      },
      select: { UserId: true },
    });
    const recipients = managers
      .map((m) => m.UserId as string)
      .filter((id) => id && id !== userId);
    if (recipients.length === 0) return;

    const user = await prisma.users.findFirst({ where: { Id: userId }, select: { FullName: true } });
    const name = user?.FullName ?? "Um familiar";

    await pushToUsers(recipients, {
      title: enabled ? "Localização reativada" : "Localização desativada",
      body: enabled
        ? `${name} voltou a compartilhar a localização.`
        : `A localização de ${name} foi desativada.`,
      data: { type: "location-sharing", userId, enabled: String(enabled) },
    });
  } catch {
    /* best-effort: never break the consent change over a notification */
  }
}

export async function getMyConsents(userId: string) {
  const rows = await prisma.user_consents.findMany({
    where: { UserId: userId },
    orderBy: { GrantedAt: "desc" },
  });
  // A declaracao de idade e dado de cadastro, nao um toggle: fica fora da lista.
  const mapped = rows.filter((r) => r.Type !== CONSENT_TYPE.AgeDeclaration).map(mapConsent);

  // Crianca: o compartilhamento de localizacao dela e o consentimento PARENTAL
  // (family_consents), nao uma linha em user_consents. O aparelho da crianca decide
  // se roda a tarefa de presenca olhando ESTA lista; sem refletir o consentimento
  // parental ali, a posicao da crianca nunca seria enviada. Linha sintetica ("parental:...")
  // marca que nao foi ela quem concedeu. Adulto nunca recebe isto.
  if (!mapped.some((c) => c.type === "LocationSharing" && c.isActive) && (await hasParentalLocationConsent(userId))) {
    mapped.push({
      id: "parental:LocationSharing",
      type: "LocationSharing",
      version: "parental",
      allowedFromHour: null,
      allowedToHour: null,
      grantedAt: new Date(0).toISOString(),
      revokedAt: null,
      isActive: true,
    });
  }

  // Surface default-on types the user has never touched as already-active,
  // so the toggle in the app reflects reality (receiving) instead of lying
  // "off" just because no row exists yet. A synthetic id ("default:…") marks
  // it as implicit rather than a row the user actually granted.
  const present = new Set(mapped.map((c) => c.type));
  for (const domainType of DEFAULT_ON_TYPES) {
    const typeName = CONSENT_TYPE_NAMES[domainType];
    if (typeName && !present.has(typeName)) {
      mapped.push({
        id: `default:${typeName}`,
        type: typeName,
        version: "default",
        allowedFromHour: null,
        allowedToHour: null,
        grantedAt: new Date(0).toISOString(),
        revokedAt: null,
        isActive: true,
      });
    }
  }
  return mapped;
}

/** True quando esta pessoa e crianca (papel + idade declarada) e um responsavel concedeu LocationSharing por ela. */
async function hasParentalLocationConsent(userId: string): Promise<boolean> {
  const kids = await prisma.family_members.findMany({
    where: { UserId: userId, Role: ROLE.child, Status: STATUS.active },
    select: { FamilyId: true },
  });
  if (kids.length === 0) return false;
  if (!isTreatedAsChild(ROLE.child, await getDeclaredBirthYear(userId))) return false;
  for (const k of kids) {
    if (await hasActiveFamilyConsent(k.FamilyId, userId, "LocationSharing")) return true;
  }
  return false;
}

export async function accept(userId: string, type: string, input: AcceptConsentInput, ip?: string) {
  validate(input.version, input.allowedFromHour, input.allowedToHour);
  const domainType = resolveType(type, USER_SELF_SERVICE_TYPES);
  const now = new Date();

  // "Desativa os ativos e cria um novo" nao e atomico: aceites simultaneos (toque
  // duplo, dois aparelhos) deixavam VARIOS consentimentos ativos do mesmo tipo e
  // gravavam a prova (e a auditoria) em duplicidade. A trava por (usuario, tipo)
  // serializa: cada aceite desativa o anterior e sobra exatamente um ativo.
  const consent = await withAdvisoryLock(`consent:${userId}:${domainType}`, async (tx) => {
    await tx.user_consents.updateMany({
      where: { UserId: userId, Type: domainType, IsActive: true },
      data: { IsActive: false, RevokedAt: now },
    });
    return tx.user_consents.create({
      data: {
        Id: randomUUID(),
        UserId: userId,
        Type: domainType,
        Version: input.version.trim(),
        IpAddress: ip?.slice(0, 64) ?? null,
        AllowedFromHour: input.allowedFromHour ?? null,
        AllowedToHour: input.allowedToHour ?? null,
        CreatedAt: now,
        GrantedAt: now,
        IsActive: true,
      },
    });
  });
  await writeAudit({ actorUserId: userId, action: "ConsentGranted", sourceType: "Consent", targetUserId: userId, metadata: { type } });
  if (domainType === CONSENT_TYPE.LocationSharing) await notifyLocationSharingChange(userId, true);
  return mapConsent(consent);
}

/**
 * Registra no servidor o aceite de uma divulgacao em destaque (E2). O app grava
 * o aceite no aparelho e chama isto em seguida; aqui fica a prova que sobrevive
 * a desinstalacao e a troca de aparelho. Idempotente por (kind, versao): o
 * mesmo aceite reenviado nao cria linha nova.
 */
export async function recordDisclosure(userId: string, kind: DisclosureKind, textVersion: number, ip?: string) {
  const version = `${kind}:v${textVersion}`;
  const type = CONSENT_TYPE.PermissionDisclosure;
  // "Idempotente" so vale se a checagem e a gravacao forem exclusivas: o mesmo
  // aceite reenviado em paralelo criava uma linha por requisicao.
  const { row, isNew } = await withAdvisoryLock(`disclosure:${userId}:${kind}`, async (tx) => {
    const current = await tx.user_consents.findFirst({
      where: { UserId: userId, Type: type, IsActive: true, Version: version },
    });
    if (current) return { row: current, isNew: false };
    const now = new Date();
    // Versao anterior do texto do MESMO kind deixa de valer; os outros kinds ficam.
    await tx.user_consents.updateMany({
      where: { UserId: userId, Type: type, IsActive: true, Version: { startsWith: `${kind}:` } },
      data: { IsActive: false, RevokedAt: now },
    });
    const created = await tx.user_consents.create({
      data: {
        Id: randomUUID(),
        UserId: userId,
        Type: type,
        Version: version,
        IpAddress: ip?.slice(0, 64) ?? null,
        CreatedAt: now,
        GrantedAt: now,
        IsActive: true,
      },
    });
    return { row: created, isNew: true };
  });
  if (!isNew) return mapConsent(row);
  await writeAudit({
    actorUserId: userId,
    action: "ConsentGranted",
    sourceType: "Consent",
    targetUserId: userId,
    metadata: { type: "PermissionDisclosure", kind, textVersion },
  });
  return mapConsent(row);
}

export async function revoke(userId: string, type: string) {
  const domainType = resolveType(type, USER_SELF_SERVICE_TYPES);
  // D11: quem e crianca nao desliga a propria localizacao -- quem decide e o
  // responsavel (autonomia progressiva: o ajuste e dele, com aviso, nao da crianca).
  if (domainType === CONSENT_TYPE.LocationSharing && (await isChildAnywhere(userId))) {
    throw new AppError(
      "CHILD_CANNOT_REVOKE",
      "A localização de uma criança é gerenciada pelo responsável. Peça a ele para alterar.",
      403,
    );
  }
  const active = await prisma.user_consents.findMany({
    where: { UserId: userId, Type: domainType, IsActive: true },
    orderBy: { GrantedAt: "desc" },
  });
  if (active.length === 0) {
    if (!DEFAULT_ON_TYPES.has(domainType)) {
      throw new AppError("ConsentNotFound", "Nenhum consentimento ativo foi encontrado para este tipo.", 404);
    }
    // Default-on type with no row yet: the user is turning off something that
    // was only ever implicit. Persist an explicit opt-out row (IsActive:false)
    // rather than 404ing — this is what lets whoReceivesFamilySos() tell
    // "never touched" (still on) apart from "explicitly declined" (off).
    const now = new Date();
    const declined = await prisma.user_consents.create({
      data: {
        Id: randomUUID(),
        UserId: userId,
        Type: domainType,
        Version: "default",
        CreatedAt: now,
        GrantedAt: now,
        RevokedAt: now,
        IsActive: false,
      },
    });
    await writeAudit({ actorUserId: userId, action: "ConsentRevoked", sourceType: "Consent", targetUserId: userId, metadata: { type, fromImplicitDefault: true } });
    return mapConsent(declined);
  }
  await prisma.user_consents.updateMany({
    where: { UserId: userId, Type: domainType, IsActive: true },
    data: { IsActive: false, RevokedAt: new Date() },
  });
  await writeAudit({ actorUserId: userId, action: "ConsentRevoked", sourceType: "Consent", targetUserId: userId, metadata: { type } });
  if (domainType === CONSENT_TYPE.LocationSharing) await notifyLocationSharingChange(userId, false);
  return mapConsent({ ...active[0], IsActive: false, RevokedAt: new Date() });
}

async function requireMembership(familyId: string, userId: string, management: boolean) {
  const m = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: userId, Status: STATUS.active },
  });
  if (!m) throw new AppError("FamilyNotFound", "Família não encontrada para o usuário.", 404);
  if (management && !MANAGEMENT_ROLES.has(m.Role)) {
    throw new AppError("InsufficientRole", "Apenas administradores ou responsáveis podem gerenciar consentimentos.", 403);
  }
  return m;
}

export async function getFamilyConsents(userId: string, familyId: string) {
  await requireMembership(familyId, userId, false);
  const rows = await prisma.family_consents.findMany({
    where: { FamilyId: familyId },
    orderBy: { GrantedAt: "desc" },
  });
  return rows.map(mapConsent);
}

export interface GrantFamilyConsentInput extends AcceptConsentInput {
  type: string;
}

export async function grantFamilyConsent(
  grantedByUserId: string,
  familyId: string,
  targetUserId: string,
  input: GrantFamilyConsentInput,
  ip?: string,
) {
  await requireMembership(familyId, grantedByUserId, true);
  validate(input.version, input.allowedFromHour, input.allowedToHour);

  const target = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: targetUserId, Status: { not: STATUS_DISABLED } },
    select: { Id: true, Role: true },
  });
  if (!target) throw new AppError("FamilyMemberNotFound", "O usuário informado não pertence a esta família.", 404);

  const domainType = resolveType(input.type, FAMILY_GRANTABLE_TYPES);
  // D4: terceiro NAO consente por um adulto. Aqui a regra mora no portao de
  // escrita (nao conceder) e no de leitura (canShareForRole ignora o que ja
  // existia gravado) -- defesa dupla.
  if (!isTreatedAsChild(target.Role, await getDeclaredBirthYear(targetUserId))) {
    throw new AppError(
      "ADULT_OWN_CONSENT_REQUIRED",
      "Um adulto precisa ligar o compartilhamento no próprio aparelho. Ninguém consente por ele.",
      403,
    );
  }
  const now = new Date();

  // Mesma corrida do aceite do proprio usuario: trava por (familia, membro, tipo).
  const consent = await withAdvisoryLock(`family-consent:${familyId}:${targetUserId}:${domainType}`, async (tx) => {
    await tx.family_consents.updateMany({
      where: { FamilyId: familyId, UserId: targetUserId, Type: domainType, IsActive: true },
      data: { IsActive: false, RevokedAt: now },
    });
    return tx.family_consents.create({
      data: {
        Id: randomUUID(),
        FamilyId: familyId,
        UserId: targetUserId,
        GrantedByUserId: grantedByUserId,
        Type: domainType,
        Version: input.version.trim(),
        IpAddress: ip?.slice(0, 64) ?? null,
        AllowedFromHour: input.allowedFromHour ?? null,
        AllowedToHour: input.allowedToHour ?? null,
        CreatedAt: now,
        GrantedAt: now,
        IsActive: true,
      },
    });
  });
  await writeAudit({ actorUserId: grantedByUserId, action: "ConsentGranted", sourceType: "Consent", targetUserId, familyId, metadata: { type: input.type, scope: "family" } });
  return mapConsent(consent);
}

/**
 * Revoga um consentimento familiar ativo de um membro (a crianca, na pratica).
 * Admin revoga qualquer um; guardian so os que ele mesmo concedeu.
 */
export async function revokeFamilyConsent(actorUserId: string, familyId: string, targetUserId: string, type: string) {
  const actor = await requireMembership(familyId, actorUserId, true);
  const domainType = resolveType(type);
  const active = await prisma.family_consents.findMany({
    where: {
      FamilyId: familyId,
      UserId: targetUserId,
      Type: domainType,
      IsActive: true,
      ...(actor.Role === ROLE.admin ? {} : { GrantedByUserId: actorUserId }),
    },
    select: { Id: true },
  });
  if (active.length === 0) {
    throw new AppError("ConsentNotFound", "Nenhum consentimento ativo foi encontrado para este tipo.", 404);
  }
  await prisma.family_consents.updateMany({
    where: { Id: { in: active.map((r) => r.Id) } },
    data: { IsActive: false, RevokedAt: new Date() },
  });
  await writeAudit({ actorUserId, action: "ConsentRevoked", sourceType: "Consent", targetUserId, familyId, metadata: { type, scope: "family" } });
  return { revoked: active.length };
}

/**
 * Registra, no cadastro, o aceite de Termos+Privacidade (com a versao do texto,
 * IP e data/hora -- a prova que a LGPD pede) e, se veio, o ano de nascimento
 * declarado. Sem mudar schema: sao linhas de user_consents dos tipos
 * TermsAndPrivacy / AgeDeclaration (Version = versao / ano).
 */
export async function recordRegistrationConsents(
  userId: string,
  input: { termsVersion: string; birthYear?: number },
  ip?: string,
) {
  const now = new Date();
  const base = { UserId: userId, IpAddress: ip?.slice(0, 64) ?? null, CreatedAt: now, GrantedAt: now, IsActive: true };
  await prisma.user_consents.create({
    data: { Id: randomUUID(), Type: CONSENT_TYPE.TermsAndPrivacy, Version: input.termsVersion.trim().slice(0, 32), ...base },
  });
  if (input.birthYear !== undefined) {
    await prisma.user_consents.create({
      data: { Id: randomUUID(), Type: CONSENT_TYPE.AgeDeclaration, Version: String(input.birthYear), ...base },
    });
  }
  await writeAudit({
    actorUserId: userId,
    action: "ConsentGranted",
    sourceType: "Consent",
    targetUserId: userId,
    metadata: { type: "TermsAndPrivacy", version: input.termsVersion, ...(input.birthYear !== undefined ? { birthYear: input.birthYear } : {}) },
  });
}

/** Ha aceite ATIVO de Termos+Privacidade? Conta criada pelo Google nao passa
 *  pelo formulario de cadastro -- o app usa isto (via perfil) para cobrar o
 *  aceite antes de deixar a pessoa entrar. */
export async function hasAcceptedTerms(userId: string): Promise<boolean> {
  const row = await prisma.user_consents.findFirst({
    where: { UserId: userId, Type: CONSENT_TYPE.TermsAndPrivacy, IsActive: true },
    select: { Id: true },
  });
  return !!row;
}

/**
 * Aceite de Termos + ano de nascimento DEPOIS de a conta existir (cadastro pelo
 * Google, que cria a conta no primeiro login). Mesma prova do cadastro por
 * e-mail (recordRegistrationConsents). Idempotente: quem ja aceitou nao ganha
 * linha duplicada -- um toque duplo ou uma retentativa de rede nao sujam a prova.
 */
export async function acceptTermsAfterSignup(
  userId: string,
  input: { termsVersion: string; birthYear: number },
  ip?: string,
): Promise<{ recorded: boolean; isMinor: boolean }> {
  if (await hasAcceptedTerms(userId)) {
    return { recorded: false, isMinor: isMinorByBirthYear(await getDeclaredBirthYear(userId)) };
  }
  await recordRegistrationConsents(userId, input, ip);
  return { recorded: true, isMinor: isMinorByBirthYear(input.birthYear) };
}

/** True when the user holds an active child membership in any family. */
async function isChildAnywhere(userId: string): Promise<boolean> {
  const m = await prisma.family_members.findFirst({
    where: { UserId: userId, Role: ROLE.child, Status: STATUS.active },
    select: { Id: true },
  });
  if (!m) return false;
  // Quem declarou 18+ nao e crianca para este fim: um adulto SEMPRE pode parar de compartilhar.
  return isTreatedAsChild(ROLE.child, await getDeclaredBirthYear(userId));
}

/** Consentimento do PROPRIO idoso (ou de quem for) para dados de saude. */
export function hasHealthConsent(userId: string) {
  return hasActiveUserConsent(userId, "HealthData");
}

/** True when the family has an active LocationSharing/BatteryStatus consent for
 *  the member, respecting the optional allowed-hour window. Used by the map. */
export async function hasActiveFamilyConsent(familyId: string, userId: string, type: ConsentTypeName) {
  const consent = await prisma.family_consents.findFirst({
    where: { FamilyId: familyId, UserId: userId, Type: CONSENT_TYPE[type], IsActive: true },
    orderBy: { GrantedAt: "desc" },
  });
  if (!consent) return false;
  // A janela e do TITULAR: vale na hora local dele, nao na do servidor nem na de quem olha.
  const tz = consent.AllowedFromHour === null ? undefined : await userTimeZone(userId);
  return isAllowedNow(consent.AllowedFromHour, consent.AllowedToHour, new Date(), tz);
}

/**
 * Decisao pura: o aparelho/posicao/bateria de um membro pode ser exposto a OUTROS
 * membros da familia? (D4)
 *  - crianca: consentimento proprio OU parental (family_consents) -- o responsavel
 *    responde por ela;
 *  - adulto (admin/guardian/member/elder): SO o consentimento do proprio titular.
 *    Consentimento familiar gravado por terceiro e ignorado, e revogacao do
 *    titular vence (userConsent=false => ninguem ve).
 *  - sem papel (nao e membro ativo): nao.
 * O proprio titular ver a si mesmo NAO passa por aqui (o chamador trata `self`).
 */
export function decideShareWithFamily(p: {
  targetRole: number | null;
  userConsent: boolean;
  familyConsent: boolean;
  /** Ano de nascimento declarado do alvo (null = nao declarou). Maior de idade declarado deixa de ser "crianca". */
  targetBirthYear?: number | null;
  now?: Date;
}): boolean {
  if (p.targetRole === null) return false;
  if (isTreatedAsChild(p.targetRole, p.targetBirthYear ?? null, p.now)) return p.userConsent || p.familyConsent;
  return p.userConsent;
}

/** Aplica decideShareWithFamily lendo os consentimentos. `role` e o papel do alvo NESTA familia. */
export async function canShareForRole(familyId: string, userId: string, role: number | null, type: ConsentTypeName) {
  if (role === null) return false;
  const userConsent = await hasActiveUserConsent(userId, type);
  // Adulto: nem consulta o consentimento familiar. Crianca que declarou 18+ tambem nao
  // (o consentimento parental acaba com a menoridade) -- so le a idade quando ela importa.
  let familyConsent = false;
  let targetBirthYear: number | null = null;
  if (!userConsent && CONSENT_BY_GUARDIAN_ROLES.has(role)) {
    targetBirthYear = await getDeclaredBirthYear(userId);
    familyConsent = await hasActiveFamilyConsent(familyId, userId, type);
  }
  return decideShareWithFamily({ targetRole: role, userConsent, familyConsent, targetBirthYear });
}

/**
 * canShareForRole para varios alvos de uma vez: no maximo DUAS consultas, em vez
 * de uma a tres por membro. O mapa da familia e lido a cada 20 s por app aberto;
 * com a consulta por membro, uma familia de 6 custava 6 a 18 idas ao banco.
 * Mesma decisao (decideConsent / decideShareWithFamily), mesmas linhas, mesma
 * ordem. Chave do resultado: `${familyId}:${userId}`.
 */
export async function canShareForRoles(
  targets: { familyId: string; userId: string; role: number | null }[],
  type: ConsentTypeName,
): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  const live = targets.filter((t) => t.role !== null);
  for (const t of targets) if (t.role === null) out.set(`${t.familyId}:${t.userId}`, false);
  if (live.length === 0) return out;

  const domainType = CONSENT_TYPE[type];
  const userIds = [...new Set(live.map((t) => t.userId))];
  const rows = await prisma.user_consents.findMany({
    where: { UserId: { in: userIds }, Type: { in: [domainType, CONSENT_TYPE.AgeDeclaration] } },
    orderBy: { GrantedAt: "desc" },
    select: { UserId: true, Type: true, IsActive: true, AllowedFromHour: true, AllowedToHour: true, Version: true },
  });
  const now = new Date();
  // A janela horaria (AllowedFrom/To) e do titular, lida na hora local dele. So
  // busca os fusos se alguma linha realmente tem janela (o caso comum nao tem).
  const hasWindow = rows.some((r) => r.AllowedFromHour !== null && r.AllowedToHour !== null);
  const zones = hasWindow ? await userTimeZones(userIds) : new Map<string, string>();
  const userConsent = new Map<string, boolean>();
  const birthYear = new Map<string, number | null>();
  for (const id of userIds) {
    const mine = rows.filter((r) => r.UserId === id);
    userConsent.set(id, decideConsent(mine.filter((r) => r.Type === domainType), domainType, now, zones.get(id)));
    // Igual a getDeclaredBirthYear: a declaracao mais recente, se for um ano valido.
    const decl = mine.find((r) => r.Type === CONSENT_TYPE.AgeDeclaration);
    const year = decl ? Number(decl.Version) : NaN;
    birthYear.set(id, Number.isInteger(year) ? year : null);
  }

  // Consentimento familiar so importa para crianca sem consentimento proprio.
  const needFamily = live.filter((t) => !userConsent.get(t.userId) && CONSENT_BY_GUARDIAN_ROLES.has(t.role!));
  const familyConsent = new Map<string, boolean>();
  if (needFamily.length > 0) {
    const fRows = await prisma.family_consents.findMany({
      where: {
        FamilyId: { in: [...new Set(needFamily.map((t) => t.familyId))] },
        UserId: { in: [...new Set(needFamily.map((t) => t.userId))] },
        Type: domainType,
        IsActive: true,
      },
      orderBy: { GrantedAt: "desc" },
      select: { FamilyId: true, UserId: true, AllowedFromHour: true, AllowedToHour: true },
    });
    if (!hasWindow && fRows.some((r) => r.AllowedFromHour !== null && r.AllowedToHour !== null)) {
      for (const [k, v] of await userTimeZones([...new Set(fRows.map((r) => r.UserId))])) zones.set(k, v);
    }
    for (const r of fRows) {
      const key = `${r.FamilyId}:${r.UserId}`;
      // A mais recente decide, como em hasActiveFamilyConsent.
      if (!familyConsent.has(key)) familyConsent.set(key, isAllowedNow(r.AllowedFromHour, r.AllowedToHour, now, zones.get(r.UserId)));
    }
  }

  for (const t of live) {
    const key = `${t.familyId}:${t.userId}`;
    const own = userConsent.get(t.userId) ?? false;
    const asChild = !own && CONSENT_BY_GUARDIAN_ROLES.has(t.role!);
    out.set(
      key,
      decideShareWithFamily({
        targetRole: t.role,
        userConsent: own,
        familyConsent: asChild ? (familyConsent.get(key) ?? false) : false,
        targetBirthYear: asChild ? (birthYear.get(t.userId) ?? null) : null,
      }),
    );
  }
  return out;
}

/** Igual a canShareForRole, descobrindo o papel do alvo na familia (so membro ATIVO conta). */
export async function canShareWithFamily(familyId: string, userId: string, type: ConsentTypeName) {
  const m = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: userId, Status: STATUS.active },
    select: { Role: true },
  });
  return canShareForRole(familyId, userId, m?.Role ?? null, type);
}

/** True when the subject has an active user-level consent of this type. */
export async function hasActiveUserConsent(userId: string, type: ConsentTypeName) {
  const domainType = CONSENT_TYPE[type];
  // Le TODAS as linhas do tipo, nao so as ativas -- a distincao entre
  // "nunca decidiu" e "decidiu que nao" e o que torna o default-on seguro.
  const rows = await prisma.user_consents.findMany({
    where: { UserId: userId, Type: domainType },
    orderBy: { GrantedAt: "desc" },
    select: { IsActive: true, AllowedFromHour: true, AllowedToHour: true },
  });
  const windowed = rows.some((r) => r.AllowedFromHour !== null && r.AllowedToHour !== null);
  return decideConsent(rows, domainType, new Date(), windowed ? await userTimeZone(userId) : undefined);
}

export interface ConsentDecisionRow {
  IsActive: boolean;
  AllowedFromHour: number | null;
  AllowedToHour: number | null;
}

/**
 * Decisao pura por tras de hasActiveUserConsent, separada para ter teste
 * direto sem banco (mesmo padrao de resolveSosOptIns e
 * classifySosForLazySweep). `rows` sao TODAS as linhas daquele tipo para o
 * usuario, ativas ou nao -- e essa distincao que torna o default-on seguro.
 */
export function decideConsent(rows: ConsentDecisionRow[], domainType: number, now: Date, tz?: string): boolean {
  const ativo = rows.find((r) => r.IsActive);
  if (ativo) return isAllowedNow(ativo.AllowedFromHour, ativo.AllowedToHour, now, tz);
  // Existe linha, mas nenhuma ativa: a pessoa REVOGOU. Uma revogacao explicita
  // vence qualquer default -- sem isto, desligar o compartilhamento nao
  // desligaria nada, que e pior do que nunca ter tido a opcao.
  if (rows.length > 0) return false;
  // Nenhuma linha: ninguem nunca tocou no assunto. So aqui o default vale.
  // Antes de esta decisao considerar DEFAULT_ON_TYPES, getMyConsents mostrava
  // o toggle LIGADO enquanto o mapa continuava escondendo a pessoa -- a tela
  // dizia uma coisa e o servidor fazia outra.
  return DEFAULT_ON_TYPES.has(domainType);
}

function isAllowedNow(from: number | null, to: number | null, now: Date = new Date(), tz?: string): boolean {
  if (from === null || to === null || from === to) return true;
  // Hora LOCAL do titular (lib/localTime; ELDER_TZ se o fuso e desconhecido), como o resto do sistema
  // (horarios de bloqueio, silencio de madrugada). Com getUTCHours a janela
  // "22h-6h" que a pessoa escolhe valia 19h-3h (M-7, latente: o app ainda nao
  // envia janela, mas ligar o recurso traria o deslocamento junto).
  const hour = Number(localParts(now, tz).hhmm.slice(0, 2));
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

/**
 * Which of these family members should actually receive a family SOS push
 * (the "Receber SOS" / SosReceive preference), batched into one query.
 *
 * This is deliberately the *opposite* default from hasActiveUserConsent: SOS
 * delivery is opt-out, not opt-in. A member who has never touched the toggle
 * (no row at all) is assumed to want to know when a relative is in danger —
 * only an explicit revoke (a real, inactive row — see revoke()'s
 * DEFAULT_ON_TYPES branch) silences it for them. Getting this backwards would
 * make a life-safety alert silent by default for every family that never
 * opened the consent screen, which is worse than having no toggle at all.
 *
 * This does NOT apply the guardian floor (admins/guardians always receiving a
 * dependent's SOS regardless of their own preference) — that's a family-role
 * question the caller (sos.ts) layers on top, since it needs the triggerer's
 * role too.
 */
export async function whoReceivesFamilySos(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await prisma.user_consents.findMany({
    where: { UserId: { in: userIds }, Type: CONSENT_TYPE.SosReceive },
    orderBy: { GrantedAt: "desc" },
    select: { UserId: true, IsActive: true, GrantedAt: true },
  });
  return resolveSosOptIns(userIds, rows);
}

/**
 * Pure decision behind whoReceivesFamilySos, split out for unit testing
 * without a database: given every candidate's SosReceive rows (any order —
 * this sorts by GrantedAt itself) decide who is currently opted in.
 * Absence of any row defaults to "opted in" — see whoReceivesFamilySos above
 * for why the default must be on for this specific consent type.
 */
export function resolveSosOptIns(
  userIds: string[],
  rows: { UserId: string; IsActive: boolean; GrantedAt: Date }[],
): Set<string> {
  const sorted = [...rows].sort((a, b) => b.GrantedAt.getTime() - a.GrantedAt.getTime());
  const latestByUser = new Map<string, boolean>();
  for (const r of sorted) {
    if (!latestByUser.has(r.UserId)) latestByUser.set(r.UserId, r.IsActive);
  }
  return new Set(userIds.filter((id) => latestByUser.get(id) ?? true));
}
