import { randomInt, randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { AppError } from "../lib/errors.js";
import { withAdvisoryLock } from "../lib/dbLock.js";
import { writeAudit } from "./auditService.js";
import { emitToUser, emitToUsers, joinUserToFamilyRoom, removeUserFromFamilyRoom } from "../realtime.js";
import { pushToUser, pushToUsers } from "./pushService.js";
import { inviteCodeFailures } from "../lib/rateLimit.js";
import { CONSENT_TYPE } from "../lib/consentTypes.js";
import { decodeInviteRole, inviteRolePrefix } from "../lib/inviteRole.js";
import { getDeclaredBirthYear, isMinorByBirthYear } from "../lib/declaredAge.js";

// Family member enums (ints in the DB, legacy EF values) -- em familyRoles.ts.
import { ROLE, ROLE_NAMES, STATUS, LINK_TYPE } from "./familyRoles.js";
export { ROLE, ROLE_NAMES, STATUS, LINK_TYPE };

/**
 * Ha quanto tempo atras um sinal ainda conta como "online".
 *
 * ACOPLADO a cadencia do rastreamento de presenca (12 min, ver
 * apps/mobile/src/services/location/presenceLocationTracking.native.ts).
 * Precisa ser MAIOR que ela, senao o membro pisca: com a janela antiga de 5
 * min e batidas a cada 12, qualquer pessoa apareceria "offline" por ~7 de cada
 * 12 minutos -- inclusive parada em casa, com tudo funcionando. Num app cuja
 * promessa e "ver a familia no mapa", um selo que mente a maior parte do tempo
 * e pior que nao ter selo.
 *
 * 15 min = uma batida (12) mais folga. Uma batida perdida vira "offline", que
 * e honesto: significa mesmo que faz tempo que nao ouvimos o aparelho.
 * Mexeu num, mexa no outro.
 */
const ONLINE_WINDOW_MS = 15 * 60_000;
const LOW_BATTERY = 15;
/** Papeis de adulto autonomo (o idoso tambem e adulto: consente por si -- D6). */
const ADULT_ROLES = new Set<number>([ROLE.admin, ROLE.guardian, ROLE.member, ROLE.elder]);
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Base do link de convite. Antes era fixa em `https://app.wardyou.com/join`,
 *  dominio que NAO tem DNS — todo convite compartilhado levava a lugar nenhum.
 *  Agora cai para a landing da propria API, que funciona hoje. */
const inviteBaseUrl = () =>
  env.INVITE_BASE_URL ?? `${(env.PUBLIC_API_URL ?? "").replace(/\/+$/, "")}/join`;

export function presence(lastSeenAt: Date | null, battery: number | null): "online" | "offline" | "alert" {
  if (battery !== null && battery <= LOW_BATTERY) return "alert";
  if (lastSeenAt && Date.now() - lastSeenAt.getTime() <= ONLINE_WINDOW_MS) return "online";
  return "offline";
}

export function roleToInt(role?: string): number {
  if (!role) return ROLE.member;
  const key = role.toLowerCase() as keyof typeof ROLE;
  return key in ROLE ? ROLE[key] : ROLE.member;
}

interface MemberRow {
  Id: string;
  FamilyId: string;
  UserId: string | null;
  Role: number;
  Status: number;
  DisplayName: string;
  Age: number | null;
  RelationshipLabel: string | null;
  BatteryLevel: number | null;
  LastLocationLabel: string | null;
  LastSeenAt: Date | null;
  users?: { FullName: string; AvatarUrl?: string | null } | null;
}

export function mapMember(m: MemberRow) {
  const realName = m.users?.FullName?.trim() || null;
  const rawDisplayName = m.DisplayName?.trim() || "";
  // `DisplayName` was, until the nickname feature, ALWAYS a verbatim copy of
  // the real name written once at join/create time (see createFamily/
  // joinFamily below) — so it can't be trusted on its own to mean "this member
  // has a custom nickname". Treat it as a real nickname only when it actually
  // differs from the account's current name; otherwise report no nickname
  // (empty string) so the edit UI doesn't show a "custom" value nobody typed.
  const nickname = rawDisplayName && rawDisplayName !== realName ? rawDisplayName : "";
  return {
    id: m.Id,
    familyId: m.FamilyId,
    userId: m.UserId,
    displayName: rawDisplayName || realName || "Membro",
    /** Raw nickname only (empty when none was explicitly set) — for editing. */
    nickname,
    avatarUrl: m.users?.AvatarUrl ?? null,
    role: ROLE_NAMES[m.Role] ?? "member",
    // Presence (online/offline/alert) for the UI, plus the membership state so
    // the app can surface pending invites awaiting approval.
    status: presence(m.LastSeenAt, m.BatteryLevel),
    membershipStatus: m.Status === STATUS.pendingInvite ? "pending" : "active",
    age: m.Age,
    relationshipLabel: m.RelationshipLabel,
    batteryLevel: m.BatteryLevel,
    lastLocationLabel: m.LastLocationLabel,
    lastSeenAt: m.LastSeenAt?.toISOString() ?? null,
  };
}

function randomCode(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

async function uniqueFamilyInviteCode(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = randomCode(8);
    const taken = await prisma.families.findFirst({ where: { InviteCode: code }, select: { Id: true } });
    if (!taken) return code;
  }
  throw new AppError("CodeGenerationFailed", "Não foi possível gerar um código de convite.", 500);
}

async function uniqueInvitationCode(role?: number): Promise<string> {
  for (let i = 0; i < 20; i++) {
    // Convite com papel: 1 caractere de papel + 10 aleatorios (ver lib/inviteRole.ts).
    const code = inviteRolePrefix(role) + randomCode(10);
    const taken = await prisma.family_invites.findFirst({ where: { InviteCode: code }, select: { Id: true } });
    if (!taken) return code;
  }
  throw new AppError("CodeGenerationFailed", "Não foi possível gerar um código de convite.", 500);
}

function inviteLink(code: string): string {
  return `${inviteBaseUrl()}?familyInvite=${encodeURIComponent(code)}`;
}

async function requireUser(userId: string) {
  const user = await prisma.users.findFirst({ where: { Id: userId } });
  if (!user || !user.IsActive) throw new AppError("Unauthorized", "Usuário não autenticado.", 401);
  return user;
}

/** Active (non-disabled) membership of the user in the family, or 404/403. */
async function requireAdmin(familyId: string, userId: string) {
  const membership = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: userId, Status: { not: STATUS.disabled } },
  });
  if (!membership) throw new AppError("FamilyNotFound", "Família não encontrada para o usuário.", 404);
  if (membership.Status !== STATUS.active) {
    throw new AppError("FamilyAccessPending", "Sua entrada nesta família ainda precisa ser aprovada.", 403);
  }
  if (membership.Role !== ROLE.admin) {
    throw new AppError("Forbidden", "Apenas administradores podem executar esta ação.", 403);
  }
  return membership;
}

async function familyWithMembers(familyId: string) {
  const family = await prisma.families.findFirst({
    where: { Id: familyId },
    include: {
      family_members: {
        where: { Status: { not: STATUS.disabled } },
        orderBy: { JoinedAt: "asc" },
        include: { users: { select: { FullName: true, AvatarUrl: true } } },
      },
    },
  });
  if (!family) throw new AppError("FamilyNotFound", "Família não encontrada.", 404);
  return {
    id: family.Id,
    name: family.Name,
    description: family.Description,
    inviteCode: family.InviteCode,
    createdAt: family.CreatedAt.toISOString(),
    updatedAt: family.UpdatedAt?.toISOString() ?? null,
    members: family.family_members.map(mapMember),
  };
}

export async function createFamily(userId: string, input: { name: string; description?: string }) {
  const user = await requireUser(userId);
  if (!input.name?.trim()) throw new AppError("ValidationError", "Nome da família é obrigatório.");

  const familyId = randomUUID();
  const now = new Date();
  await prisma.families.create({
    data: {
      Id: familyId,
      Name: input.name.trim(),
      Description: input.description?.trim() || null,
      InviteCode: await uniqueFamilyInviteCode(),
      CreatedAt: now,
      family_members: {
        create: {
          Id: randomUUID(),
          UserId: user.Id,
          Role: ROLE.admin,
          Status: STATUS.active,
          LinkType: LINK_TYPE.accountLinked,
          DisplayName: user.FullName,
          RelationshipLabel: "Administrador da família",
          JoinedAt: now,
          LastSeenAt: now,
        },
      },
    },
  });
  await writeAudit({ actorUserId: user.Id, action: "FamilyCreated", sourceType: "Family", familyId, metadata: { name: input.name.trim() } });
  return familyWithMembers(familyId);
}

export async function listMyFamilies(userId: string) {
  const memberships = await prisma.family_members.findMany({
    where: { UserId: userId, Status: { not: STATUS.disabled } },
    include: {
      families: {
        include: { _count: { select: { family_members: { where: { Status: { not: STATUS.disabled } } } } } },
      },
    },
  });
  return memberships
    .map((m) => ({
      id: m.families.Id,
      name: m.families.Name,
      description: m.families.Description,
      inviteCode: m.families.InviteCode,
      createdAt: m.families.CreatedAt.toISOString(),
      updatedAt: m.families.UpdatedAt?.toISOString() ?? null,
      memberCount: m.families._count.family_members,
      myRole: ROLE_NAMES[m.Role] ?? "member",
      myStatus: m.Status,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getFamily(userId: string, familyId: string) {
  // So membro ATIVO le a familia: quem so tem o codigo de convite (pendente de
  // aprovacao) nao pode listar membros nem posicoes.
  const membership = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: userId, Status: STATUS.active },
    select: { Id: true },
  });
  if (!membership) throw new AppError("FamilyNotFound", "Família não encontrada para o usuário.", 404);
  return familyWithMembers(familyId);
}

/** Reuse the latest active, unused, unexpired invite or create one. */
export async function getOrCreateInvite(userId: string, familyId: string, email?: string, role?: string) {
  await requireAdmin(familyId, userId);
  // K8: convite com papel. So papeis "convidaveis" (nao se convida admin).
  let wantedRole: number | undefined;
  if (role !== undefined) {
    wantedRole = roleToInt(role);
    if (!inviteRolePrefix(wantedRole)) {
      throw new AppError("ValidationError", "Este papel não pode ser atribuído por convite.", 400);
    }
  }
  const candidates = await prisma.family_invites.findMany({
    where: { FamilyId: familyId, IsActive: true, IsUsed: false, ExpiresAt: { gt: new Date() } },
    orderBy: { ExpiresAt: "desc" },
  });
  // Reaproveita so um convite do MESMO papel (ou sem papel, quando nao pediu um).
  const existing = candidates.find((c) => decodeInviteRole(c.InviteCode) === (wantedRole ?? null));
  const invite = existing ?? (await createInviteRow(userId, familyId, email, 72, wantedRole));
  return {
    role: decodeInviteRole(invite.InviteCode) !== null ? ROLE_NAMES[decodeInviteRole(invite.InviteCode)!] : null,
    id: invite.Id,
    familyId: invite.FamilyId,
    email: invite.Email?.trim() || null,
    inviteCode: invite.InviteCode,
    inviteLink: inviteLink(invite.InviteCode),
    expiresAt: invite.ExpiresAt.toISOString(),
    isActive: invite.IsActive,
    isUsed: invite.IsUsed,
  };
}

async function createInviteRow(userId: string, familyId: string, email?: string, expiresInHours = 72, role?: number) {
  const now = new Date();
  return prisma.family_invites.create({
    data: {
      Id: randomUUID(),
      FamilyId: familyId,
      CreatedByUserId: userId,
      Email: email?.trim().toLowerCase() || "",
      InviteCode: await uniqueInvitationCode(role),
      CreatedAt: now,
      ExpiresAt: new Date(now.getTime() + expiresInHours * 60 * 60_000),
      IsActive: true,
      IsUsed: false,
    },
  });
}

export async function joinFamily(userId: string, inviteCode: string, role?: string) {
  const user = await requireUser(userId);
  if (!inviteCode?.trim()) throw new AppError("ValidationError", "Informe um código de convite válido.");

  inviteCodeFailures.assertAllowed(userId);
  const bodyRole = roleToInt(role);
  const code = inviteCode.trim().toUpperCase();

  // Resolve by generated invite (family_invites) first, then by the family's
  // permanent invite code. Generated invites are single-use + expiring.
  let familyId: string | null = null;
  let inviteRole: number | null = null;
  const invite = await prisma.family_invites.findFirst({ where: { InviteCode: code, IsActive: true } });
  if (invite) {
    if (invite.IsUsed || invite.ExpiresAt <= new Date()) {
      throw new AppError("InvalidInvitation", "O convite informado está expirado ou já foi utilizado.", 400);
    }
    if (invite.Email && invite.Email.toLowerCase() !== user.Email.toLowerCase()) {
      throw new AppError("InvalidInvitation", "O convite informado não pertence a este usuário.", 403);
    }
    familyId = invite.FamilyId;
    inviteRole = decodeInviteRole(invite.InviteCode);
  } else {
    const family = await prisma.families.findFirst({ where: { InviteCode: code }, select: { Id: true } });
    if (!family) {
      // Brute force do codigo permanente de 8 caracteres: conta so os erros.
      inviteCodeFailures.hit(userId);
      throw new AppError("FamilyNotFound", "Nenhuma família foi encontrada para o código informado.", 404);
    }
    familyId = family.Id;
  }

  // K8: o papel que o admin escolheu ao emitir o convite vence o do corpo da
  // requisicao. Sem papel no convite, vale o declarado — mas um self-service join
  // so pode declarar dependent/member/child/elder: admin/guardian so quem ja e
  // admin concede (convite emitido por ele, ou aprovacao), nunca por auto-declaracao.
  const requestedRole = inviteRole ?? bodyRole;
  if (inviteRole === null && (requestedRole === ROLE.admin || requestedRole === ROLE.guardian)) {
    throw new AppError("ValidationError", "Este papel só pode ser concedido por um administrador.", 400);
  }

  const now = new Date();
  const memberData = {
    Role: requestedRole,
    Status: STATUS.pendingInvite,
    LinkType: LINK_TYPE.pendingInvite,
    DisplayName: user.FullName,
    JoinedAt: now,
  };
  const joiningFamilyId = familyId;

  // Duas corridas aqui, ambas "ler, checar, gravar" sem indice unico no schema:
  //  1. o MESMO usuario entrando varias vezes ao mesmo tempo (toque duplo) criava
  //     uma linha de membro por requisicao -- a trava por (familia, usuario) as
  //     serializa e a segunda ja encontra a primeira (409 AlreadyFamilyMember);
  //  2. o convite gerado e de USO UNICO, mas usuarios diferentes com o mesmo codigo
  //     passavam todos pela checagem IsUsed e entravam -- o limite era furado. O
  //     convite agora e "consumido" por um update condicional (ainda nao usado)
  //     na mesma transacao que cria o membro: quem perde recebe 400 InvalidInvitation.
  const member = await withAdvisoryLock(`family-join:${joiningFamilyId}:${user.Id}`, async (tx) => {
    const existing = await tx.family_members.findFirst({ where: { FamilyId: joiningFamilyId, UserId: user.Id } });
    if (existing && existing.Status !== STATUS.disabled) {
      throw new AppError("AlreadyFamilyMember", "O usuário já participa desta família.", 409);
    }
    if (invite) {
      const consumed = await tx.family_invites.updateMany({
        where: { Id: invite.Id, IsUsed: false, IsActive: true },
        data: { IsUsed: true, IsActive: false, UsedAt: now },
      });
      if (consumed.count === 0) {
        throw new AppError("InvalidInvitation", "O convite informado está expirado ou já foi utilizado.", 400);
      }
    }
    if (existing) return tx.family_members.update({ where: { Id: existing.Id }, data: memberData });
    return tx.family_members.create({
      data: { Id: randomUUID(), FamilyId: joiningFamilyId, UserId: user.Id, ...memberData },
    });
  });

  // Notify the family's admins/guardians in real time so the pending request
  // surfaces immediately (Home banner + Família tab) instead of only on their
  // next manual refresh. (Real OS push when the app is closed still needs FCM,
  // which isn't wired server-side yet.)
  const managers = await prisma.family_members.findMany({
    where: {
      FamilyId: familyId,
      Status: STATUS.active,
      Role: { in: [ROLE.admin, ROLE.guardian] },
      UserId: { not: null },
    },
    select: { UserId: true },
  });
  const managerIds = managers.map((m) => m.UserId!).filter(Boolean);
  emitToUsers(managerIds, "FamilyJoinRequested", { familyId, memberId: member.Id, displayName: user.FullName });
  // OS push (works with the app closed) in addition to the in-app realtime.
  pushToUsers(managerIds, {
    title: "Novo pedido de entrada",
    body: `${user.FullName} pediu para entrar na sua família.`,
    data: { type: "family-join", familyId },
  });

  return mapMember(member);
}

async function memberForAdmin(familyId: string, memberId: string, adminUserId: string) {
  await requireAdmin(familyId, adminUserId);
  const member = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, Id: memberId, Status: { not: STATUS.disabled } },
    include: { users: { select: { FullName: true, AvatarUrl: true } } },
  });
  if (!member) throw new AppError("FamilyMemberNotFound", "Membro da família não encontrado.", 404);
  return member;
}

const memberAlreadyDecided = () =>
  new AppError("MembershipAlreadyDecided", "Este pedido já foi decidido por outro administrador.", 409);

/**
 * Approve a pending join request (admin only). The admin may set the member's
 * role at approval time — this is the moment the app experience for that
 * person is decided (child mode, elder mode, guardian, member).
 */
export async function approveMember(
  adminUserId: string,
  familyId: string,
  memberId: string,
  role?: string,
  opts: { parentalConsent?: { textVersion: string }; ip?: string } = {},
) {
  const member = await memberForAdmin(familyId, memberId, adminUserId);
  if (!member.UserId) {
    throw new AppError("ValidationError", "Perfis gerenciados sem conta vinculada não precisam de aprovação.", 400);
  }
  const requestedRole = role !== undefined ? roleToInt(role) : undefined;
  if (requestedRole === ROLE.admin) {
    throw new AppError("ValidationError", "Não é possível aprovar um membro como administrador.", 400);
  }
  // K2: o papel FINAL e o escolhido na aprovacao ou, sem escolha, o pretendido
  // (convite com papel / pedido). Crianca -- ou quem declarou ser menor de 18 no
  // cadastro, em qualquer papel -- so entra com consentimento parental ESPECIFICO,
  // com a versao do texto gravada (ECA Digital / LGPD art. 14).
  const finalRole = requestedRole ?? member.Role;
  // Re-aprovar quem JA e ativo nao e atalho para trocar o papel de um adulto.
  assertActiveRoleChangeAllowed(member, finalRole);
  if (finalRole === ROLE.child) await assertChildRoleAllowedByAge(member.UserId);
  const declaredMinor = isMinorByBirthYear(await getDeclaredBirthYear(member.UserId));
  const textVersion = opts.parentalConsent?.textVersion?.trim();
  if ((finalRole === ROLE.child || declaredMinor) && !textVersion) {
    throw new AppError(
      "PARENTAL_CONSENT_REQUIRED",
      "Para aprovar uma criança é preciso registrar o consentimento parental.",
      400,
    );
  }
  // A decisao so vale se o membro AINDA estiver no estado em que foi lido: dois
  // admins decidindo ao mesmo tempo (aprovar x aprovar, aprovar x recusar) nao
  // podem se sobrescrever em silencio -- antes a ultima gravacao vencia, a recusa
  // "bem-sucedida" deixava o membro ativo, e a aprovacao em dobro gravava o
  // consentimento parental e avisava o membro duas vezes. Quem perde recebe 409.
  const claimed = await prisma.family_members.updateMany({
    where: { Id: member.Id, Status: member.Status, Role: member.Role },
    data: {
      Status: STATUS.active,
      LinkType: LINK_TYPE.accountLinked,
      LastSeenAt: member.LastSeenAt ?? new Date(),
      ...(requestedRole !== undefined ? { Role: requestedRole } : {}),
    },
  });
  if (claimed.count === 0) throw memberAlreadyDecided();
  const updated = await prisma.family_members.findUniqueOrThrow({
    where: { Id: member.Id },
    include: { users: { select: { FullName: true, AvatarUrl: true } } },
  });
  // The approved member's own device is likely sitting on the "pending approval"
  // screen (or the onboarding one) — nudge it to refetch /profile/me so it flips
  // into the right mode immediately instead of waiting for a restart.
  if (updated.UserId && textVersion && (finalRole === ROLE.child || declaredMinor)) {
    await recordParentalConsent({
      grantedByUserId: adminUserId,
      familyId,
      childUserId: updated.UserId,
      textVersion,
      ip: opts.ip,
      // A localizacao so entra por consentimento parental quando o papel final e
      // crianca; menor declarado com outro papel segue a regra de adulto (D4).
      grantLocation: finalRole === ROLE.child,
    });
  }
  if (updated.UserId) {
    joinUserToFamilyRoom(updated.UserId, familyId);
    emitToUser(updated.UserId, "MembershipApproved", { familyId });
    pushToUser(updated.UserId, {
      title: "Entrada aprovada",
      body: "Você já faz parte da família no WardYou.",
      data: { type: "membership-approved", familyId },
    });
  }
  return mapMember(updated);
}

/**
 * "Crianca" e o unico papel cuja localizacao um terceiro (o responsavel) libera por
 * consentimento parental -- e a politica de stalkerware da Play so admite monitorar
 * MENOR, por responsavel. Entao o papel crianca so e atribuivel a quem declarou, no
 * cadastro, ter menos de 18 anos. Sem declaracao ou com 18+: recusa. Regra pura, testada.
 */
export function childRoleBlockedByAge(birthYear: number | null, now: Date = new Date()): boolean {
  return !isMinorByBirthYear(birthYear, now);
}

async function assertChildRoleAllowedByAge(userId: string) {
  if (childRoleBlockedByAge(await getDeclaredBirthYear(userId))) {
    throw new AppError(
      "CHILD_ROLE_REQUIRES_MINOR",
      "O papel de criança só vale para quem declarou ter menos de 18 anos no cadastro. Um adulto compartilha a própria localização, por conta própria.",
      409,
    );
  }
}

/** Ver comentario em setMemberRole. So vale para membro ATIVO com conta (pendente nao tem o que proteger). */
function assertActiveRoleChangeAllowed(member: { UserId: string | null; Role: number; Status: number }, newRole: number) {
  if (
    member.Status === STATUS.active &&
    member.UserId &&
    member.Role !== newRole &&
    ADULT_ROLES.has(member.Role) &&
    (newRole === ROLE.child || newRole === ROLE.elder || newRole === ROLE.dependent)
  ) {
    throw new AppError(
      "ROLE_CHANGE_NEEDS_MEMBER_CONSENT",
      "Um adulto ativo só pode virar criança ou idoso se aceitar. Convide novamente com o papel desejado.",
      409,
    );
  }
}

/**
 * Grava o consentimento parental (family_consents tipo ParentalConsent, versao do
 * texto + IP + data/hora) e, para crianca, o LocationSharing familiar que ele
 * cobre. Escreve direto no prisma: importar o consentService aqui criaria um ciclo
 * de modulos (ele ja importa deste arquivo).
 */
async function recordParentalConsent(p: {
  grantedByUserId: string;
  familyId: string;
  childUserId: string;
  textVersion: string;
  ip?: string;
  grantLocation: boolean;
}) {
  const now = new Date();
  const version = p.textVersion.slice(0, 32);
  const types = [CONSENT_TYPE.ParentalConsent, ...(p.grantLocation ? [CONSENT_TYPE.LocationSharing] : [])];
  await prisma.family_consents.updateMany({
    where: { FamilyId: p.familyId, UserId: p.childUserId, Type: { in: types }, IsActive: true },
    data: { IsActive: false, RevokedAt: now },
  });
  await prisma.family_consents.createMany({
    data: types.map((type) => ({
      Id: randomUUID(),
      FamilyId: p.familyId,
      UserId: p.childUserId,
      GrantedByUserId: p.grantedByUserId,
      Type: type,
      Version: version,
      IpAddress: p.ip?.slice(0, 64) ?? null,
      CreatedAt: now,
      GrantedAt: now,
      IsActive: true,
    })),
  });
  await writeAudit({
    actorUserId: p.grantedByUserId,
    action: "ConsentGranted",
    sourceType: "Consent",
    targetUserId: p.childUserId,
    familyId: p.familyId,
    metadata: { type: "ParentalConsent", textVersion: version, scope: "family", locationSharing: p.grantLocation },
  });
}

/**
 * Change an active member's role (admin only). Guards the last admin so a
 * family can never end up without one; promoting a second admin is allowed
 * (e.g. both parents managing the family).
 */
export async function setMemberRole(adminUserId: string, familyId: string, memberId: string, role: string) {
  const member = await memberForAdmin(familyId, memberId, adminUserId);
  if (member.Status !== STATUS.active) {
    throw new AppError("ValidationError", "Aprove o membro antes de alterar o papel.", 400);
  }
  const newRole = roleToInt(role);
  // Adulto ATIVO nao vira crianca/idoso/dependente por decisao do admin: isso muda
  // o que os outros podem ver dele (localizacao, saude) e quanto ele e controlado,
  // entao so ele pode aceitar. Dentro do schema, o caminho e: convite novo com o
  // papel (K8) -> aprovacao (para crianca, com consentimento parental).
  assertActiveRoleChangeAllowed(member, newRole);
  if (newRole === ROLE.child && member.Role !== ROLE.child && member.UserId) {
    await assertChildRoleAllowedByAge(member.UserId);
  }
  // "Sempre ao menos um admin" e contar os outros e depois gravar: dois admins se
  // rebaixando ao mesmo tempo viam, cada um, o OUTRO como admin restante, os dois
  // passavam e a familia ficava sem nenhum administrador (reproduzido: 2 admins ->
  // 0). A trava por familia serializa contagem + gravacao; o segundo ja conta o
  // primeiro como rebaixado e recebe 409.
  const updated = await withAdvisoryLock(`family-admins:${familyId}`, async (tx) => {
    if (member.Role === ROLE.admin && newRole !== ROLE.admin) {
      const otherAdmins = await tx.family_members.count({
        where: { FamilyId: familyId, Role: ROLE.admin, Status: STATUS.active, Id: { not: member.Id } },
      });
      if (otherAdmins === 0) {
        throw new AppError("Conflict", "A família precisa de ao menos um administrador.", 409);
      }
    }
    return tx.family_members.update({
      where: { Id: member.Id },
      data: { Role: newRole },
      include: { users: { select: { FullName: true, AvatarUrl: true } } },
    });
  });
  if (updated.UserId) emitToUser(updated.UserId, "MemberRoleChanged", { familyId });
  return mapMember(updated);
}

/**
 * Guardian/admin sets (or clears) a member's profile photo — children and
 * elders rarely set their own, and the guardian's screens are where the face
 * actually matters (map pins, member lists). Same validation as the
 * self-service avatar: https URL or a small data URI, size-capped.
 */
const MAX_AVATAR_LENGTH = 400_000;

export async function setMemberAvatar(
  actorUserId: string,
  familyId: string,
  memberId: string,
  avatarUrl: string | null,
) {
  const actor = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: actorUserId, Status: STATUS.active },
  });
  if (!actor || (actor.Role !== ROLE.admin && actor.Role !== ROLE.guardian)) {
    throw new AppError("Forbidden", "Apenas responsáveis podem alterar a foto de um membro.", 403);
  }
  const member = await prisma.family_members.findFirst({ where: { Id: memberId, FamilyId: familyId } });
  if (!member) throw new AppError("MemberNotFound", "Membro não encontrado.", 404);
  if (!member.UserId) {
    throw new AppError("ValidationError", "Este membro ainda não tem uma conta vinculada.", 400);
  }

  let value: string | null = null;
  if (avatarUrl) {
    const trimmed = avatarUrl.trim();
    const ok = /^https:\/\//i.test(trimmed) || /^data:image\/(png|jpe?g|webp);base64,/i.test(trimmed);
    if (!ok) throw new AppError("InvalidAvatar", "Formato de imagem inválido.", 400);
    if (trimmed.length > MAX_AVATAR_LENGTH) throw new AppError("AvatarTooLarge", "A imagem é muito grande.", 413);
    value = trimmed;
  }

  await prisma.users.update({ where: { Id: member.UserId }, data: { AvatarUrl: value } });
  const updated = await prisma.family_members.findFirst({
    where: { Id: member.Id },
    include: { users: { select: { FullName: true, AvatarUrl: true } } },
  });
  emitToUser(member.UserId, "ProfileUpdated", { familyId });
  await writeAudit({
    actorUserId,
    action: "ParentalPolicyUpdated",
    sourceType: "Family",
    targetUserId: member.UserId,
    familyId,
    metadata: { change: "memberAvatar", cleared: value === null },
  });
  return updated ? mapMember(updated) : null;
}

const MAX_NICKNAME_LENGTH = 60;

/**
 * Admin/guardian sets (or clears) how a member's name shows up across the app
 * — the "apelido" feature. Reuses `family_members.DisplayName`, a column that
 * already existed and was already read everywhere a member's name is shown
 * (`mapMember`), but was only ever *written* once, at join/create time, as a
 * copy of the account's real name — so today it's indistinguishable from
 * `users.FullName` and can't be used to tell apart two members who share a
 * name (the field report this fixes: two "Tatiane Silva" in one family,
 * dangerous specifically in the Consent Center where an admin grants/revokes
 * location sharing "on behalf of" a member).
 *
 * Editing is restricted to the family's admin/guardian, same as the avatar
 * (`setMemberAvatar`) — this is the responsible person's label for how they
 * (and everyone else in the family) tell members apart, not a personal
 * profile field, so a child can't quietly rename themself on a parent's
 * device. Clearing it (empty string) falls back to the real name, same as
 * before this feature existed — nickname is opt-in, never required.
 */
export async function setMemberNickname(
  actorUserId: string,
  familyId: string,
  memberId: string,
  nickname: string | null,
) {
  const actor = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: actorUserId, Status: STATUS.active },
  });
  if (!actor || (actor.Role !== ROLE.admin && actor.Role !== ROLE.guardian)) {
    throw new AppError("Forbidden", "Apenas responsáveis podem definir o apelido de um membro.", 403);
  }
  const member = await prisma.family_members.findFirst({ where: { Id: memberId, FamilyId: familyId } });
  if (!member) throw new AppError("MemberNotFound", "Membro não encontrado.", 404);

  const trimmed = nickname?.trim() ?? "";
  if (trimmed.length > MAX_NICKNAME_LENGTH) {
    throw new AppError("ValidationError", `Apelido muito longo (máx. ${MAX_NICKNAME_LENGTH} caracteres).`, 400);
  }

  const updated = await prisma.family_members.update({
    where: { Id: member.Id },
    data: { DisplayName: trimmed },
    include: { users: { select: { FullName: true, AvatarUrl: true } } },
  });
  if (updated.UserId) emitToUser(updated.UserId, "ProfileUpdated", { familyId });
  await writeAudit({
    actorUserId,
    action: "ParentalPolicyUpdated",
    sourceType: "Family",
    targetUserId: member.UserId,
    familyId,
    metadata: { change: "memberNickname", cleared: trimmed === "" },
  });
  return mapMember(updated);
}

/** Reject a pending join request — soft-disable the membership (admin only). */
export async function rejectMember(adminUserId: string, familyId: string, memberId: string) {
  const member = await memberForAdmin(familyId, memberId, adminUserId);
  // Only a request can be rejected. Someone already in goes through
  // familyExitService, which keeps an admin in place and frees a child's phone.
  if (member.Status === STATUS.active) throw memberAlreadyDecided();
  // Condicional pelo mesmo motivo da aprovacao (ver approveMember).
  const claimed = await prisma.family_members.updateMany({
    where: { Id: member.Id, Status: member.Status },
    data: { Status: STATUS.disabled },
  });
  if (claimed.count === 0) throw memberAlreadyDecided();
  const updated = await prisma.family_members.findUniqueOrThrow({
    where: { Id: member.Id },
    include: { users: { select: { FullName: true, AvatarUrl: true } } },
  });
  // Sockets ja conectados continuariam na sala ate reconectar.
  if (updated.UserId) removeUserFromFamilyRoom(updated.UserId, familyId);
  return mapMember(updated);
}
