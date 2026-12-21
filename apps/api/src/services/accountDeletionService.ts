import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { verifyPassword } from "../lib/password.js";
import { AttemptLimiter } from "../lib/rateLimit.js";
import { withKeyedLock } from "../lib/keyedLock.js";
import { revokeUserSessions } from "../lib/revokedUsers.js";
import { disconnectUser, emitToUsers } from "../realtime.js";
import { AUDIT_ACTION, writeAudit } from "./auditService.js";
import { ROLE, STATUS } from "./familyService.js";
import { pushDevicesOf, pushToDevices, pushToUsers } from "./pushService.js";
import { deletedEmail, planFamilyAfterRemoval, type FamilyPlan } from "./accountDeletionPlan.js";

type Tx = Prisma.TransactionClient;

const MANAGER_ROLES = [ROLE.admin, ROLE.guardian];
const DELETED_NAME = "Conta excluída";
const SOS_OPEN = [1, 2]; // Active, Acknowledged
const SOS_CLOSED = 3;

/** Senha errada na confirmacao de exclusao: 10 a cada 15 min por conta. */
const deleteFailures = new AttemptLimiter(10, 15 * 60_000);

/**
 * A conta foi criada pelo login Google e nunca teve senha definida? O hash de
 * quem entra pelo Google e aleatorio (nao da para distinguir pelo hash), entao o
 * sinal vem da auditoria: cadastro com `loginMethod = external-google` e nenhuma
 * redefinicao de senha depois. Quem nao e detectado como "so-Google" precisa da
 * senha — um usuario Google antigo nesse caso define uma por "esqueci a senha".
 */
export async function isGoogleOnlyAccount(userId: string): Promise<boolean> {
  const registered = await prisma.audit_logs.findFirst({
    where: { ActorUserId: userId, Action: AUDIT_ACTION.UserRegistered },
    orderBy: { CreatedAt: "asc" },
    select: { MetadataJson: true },
  });
  const via = (registered?.MetadataJson as { loginMethod?: string } | null)?.loginMethod;
  if (via !== "external-google") return false;
  const definedPassword = await prisma.audit_logs.findFirst({
    where: { ActorUserId: userId, Action: AUDIT_ACTION.PasswordReset },
    select: { Id: true },
  });
  return !definedPassword;
}

async function assertCanDeleteSelf(userId: string, password: string | undefined) {
  const user = await prisma.users.findFirst({ where: { Id: userId } });
  if (!user || !user.IsActive) throw new AppError("UserNotFound", "Usuário não encontrado.", 404);
  if (await isGoogleOnlyAccount(userId)) return user;
  if (!password) {
    throw new AppError("PASSWORD_REQUIRED", "Informe sua senha para confirmar a exclusão da conta.", 400);
  }
  deleteFailures.assertAllowed(userId);
  if (!verifyPassword(password, user.PasswordHash)) {
    deleteFailures.hit(userId);
    // 403, nao 401: o cliente trata 401 como "token vencido" e desloga.
    throw new AppError("INVALID_PASSWORD", "Senha incorreta.", 403);
  }
  deleteFailures.reset(userId);
  return user;
}

interface ErasureNotifications {
  userName: string;
  /** Responsaveis a avisar quando a conta apagada era de crianca. */
  guardianIds: string[];
  isChild: boolean;
  familyIdForGuardians: string | null;
  promoted: { userId: string; familyId: string }[];
  dissolved: { userId: string; familyId: string }[];
  familyIds: string[];
}

/**
 * O apagamento propriamente dito. TUDO numa transacao: ou a conta some inteira
 * ou nada muda (inclusive o bloqueio `CHILDREN_WITHOUT_GUARDIAN`, decidido antes
 * da primeira escrita). Ver docs/launch/05-backend-seguranca.md §5.2 e
 * docs/launch/impl/A2.md para o desenho por tabela.
 *
 * Estrategia: ANONIMIZAR `users` no lugar (varias FKs para users nao tem
 * ON DELETE) e APAGAR tudo o que e dado pessoal dependente. Cascatas do banco
 * so disparam ao apagar o usuario, o que nao fazemos — por isso cada tabela
 * e tratada aqui explicitamente.
 */
async function eraseAccount(tx: Tx, userId: string): Promise<ErasureNotifications> {
  const user = await tx.users.findFirst({ where: { Id: userId }, select: { FullName: true } });
  if (!user) throw new AppError("UserNotFound", "Usuário não encontrado.", 404);

  // ── 1. Planejamento (so leitura): nada e escrito se algo bloquear ──────────
  const memberships = await tx.family_members.findMany({
    where: { UserId: userId },
    select: { Id: true, FamilyId: true, Role: true, Status: true },
  });
  const plans = new Map<string, FamilyPlan>(); // por FamilyId
  const familyIds = [...new Set(memberships.map((m) => m.FamilyId))];
  for (const m of memberships) {
    if (m.Status !== STATUS.active) continue;
    const remaining = await tx.family_members.findMany({
      where: { FamilyId: m.FamilyId, Status: STATUS.active, UserId: { not: userId } },
      select: { Id: true, UserId: true, Role: true, JoinedAt: true },
    });
    const plan = planFamilyAfterRemoval(
      m.Role,
      remaining.map((r) => ({ memberId: r.Id, userId: r.UserId, role: r.Role, joinedAt: r.JoinedAt })),
    );
    if (plan.action === "block") {
      throw new AppError(
        plan.code,
        "Esta conta é a única responsável por crianças da família. Exclua primeiro as contas das crianças ou convide outro responsável.",
        409,
      );
    }
    plans.set(m.FamilyId, plan);
  }

  const childMemberships = memberships.filter((m) => m.Role === ROLE.child && m.Status === STATUS.active);
  const guardianRows =
    childMemberships.length === 0
      ? []
      : await tx.family_members.findMany({
          where: {
            FamilyId: { in: childMemberships.map((m) => m.FamilyId) },
            Status: STATUS.active,
            Role: { in: MANAGER_ROLES },
            UserId: { not: null },
          },
          select: { UserId: true },
        });
  const guardianIds = [...new Set(guardianRows.map((g) => g.UserId!).filter((id) => id !== userId))];

  // ── 2. SOS: encerra os abertos e solta a posicao (a linha fica, sem coordenadas) ──
  const now = new Date();
  await tx.sos_events.updateMany({
    where: { TriggeredByUserId: userId, Status: { in: SOS_OPEN } },
    data: { Status: SOS_CLOSED, ClosedAt: now, ClosedByUserId: userId },
  });
  await tx.sos_events.updateMany({ where: { TriggeredByUserId: userId }, data: { LocationEventId: null } });

  // ── 3. Aparelhos, tokens, localizacao ──────────────────────────────────────
  const deviceIds = (await tx.devices.findMany({ where: { UserId: userId }, select: { Id: true } })).map((d) => d.Id);
  if (deviceIds.length > 0) {
    await tx.audit_logs.updateMany({ where: { DeviceId: { in: deviceIds } }, data: { DeviceId: null } });
  }
  await tx.remote_commands.deleteMany({
    where: {
      OR: [
        { RequestedByUserId: userId },
        { TargetUserId: userId },
        ...(deviceIds.length > 0 ? [{ TargetDeviceId: { in: deviceIds } }] : []),
      ],
    },
  });
  await tx.refresh_tokens.deleteMany({
    where: { OR: [{ UserId: userId }, ...(deviceIds.length > 0 ? [{ DeviceId: { in: deviceIds } }] : [])] },
  });
  await tx.location_events.deleteMany({ where: { UserId: userId } });
  await tx.app_usage_summaries.deleteMany({ where: { ChildUserId: userId } });
  await tx.devices.deleteMany({ where: { UserId: userId } }); // PushToken some junto

  // ── 4. Consentimentos ──────────────────────────────────────────────────────
  await tx.user_consents.deleteMany({ where: { UserId: userId } });
  await tx.family_consents.deleteMany({ where: { UserId: userId } });
  await tx.consent_grants.deleteMany({ where: { OR: [{ SubjectUserId: userId }, { GrantedToUserId: userId }] } });

  // ── 5. Zonas, saude, controle parental ─────────────────────────────────────
  await tx.safety_zone_members.deleteMany({ where: { UserId: userId } });
  await tx.safety_zone_occupancies.deleteMany({ where: { UserId: userId } });
  await tx.medication_reminders.deleteMany({ where: { ElderUserId: userId } });
  await tx.child_device_statuses.deleteMany({ where: { ChildUserId: userId } });
  await tx.task_completions.deleteMany({ where: { ChildUserId: userId } });
  await tx.task_completions.updateMany({ where: { ReviewedByUserId: userId }, data: { ReviewedByUserId: null } });
  await tx.child_tasks.deleteMany({ where: { ChildUserId: userId } });
  await tx.extra_time_requests.updateMany({ where: { RespondedByUserId: userId }, data: { RespondedByUserId: null } });
  await tx.extra_time_requests.deleteMany({ where: { OR: [{ ChildUserId: userId }, { RequestedToUserId: userId }] } });
  await tx.app_rules.updateMany({ where: { UpdatedByUserId: userId }, data: { UpdatedByUserId: null } });

  // Politicas que ESTE usuario geria: passa para outro responsavel da crianca, se houver.
  const managed = await tx.child_device_policies.findMany({
    where: { ManagedByUserId: userId, ChildUserId: { not: userId } },
    select: { Id: true, ChildUserId: true },
  });
  for (const p of managed) {
    const childFamilies = await tx.family_members.findMany({
      where: { UserId: p.ChildUserId, Status: STATUS.active },
      select: { FamilyId: true },
    });
    const successor = await tx.family_members.findFirst({
      where: {
        FamilyId: { in: childFamilies.map((f) => f.FamilyId) },
        UserId: { not: userId },
        Role: { in: MANAGER_ROLES },
        Status: STATUS.active,
      },
      orderBy: { JoinedAt: "asc" },
      select: { UserId: true },
    });
    if (successor?.UserId) {
      await tx.child_device_policies.update({ where: { Id: p.Id }, data: { ManagedByUserId: successor.UserId } });
    }
    // Sem sucessor a politica segue valendo, apontando para a conta anonimizada.
  }
  await tx.child_device_policies.deleteMany({ where: { ChildUserId: userId } }); // cascata: regras, horarios, sono

  // ── 6. Viagens ─────────────────────────────────────────────────────────────
  const ownedTrips = (await tx.travel_groups.findMany({ where: { CreatedByUserId: userId }, select: { Id: true } })).map((t) => t.Id);
  if (ownedTrips.length > 0) {
    // Mesmo desmonte de DELETE /travels/:id.
    await tx.location_events.deleteMany({ where: { TravelGroupId: { in: ownedTrips } } });
    await tx.consent_grants.deleteMany({ where: { TravelGroupId: { in: ownedTrips } } });
    await tx.audit_logs.updateMany({ where: { TravelGroupId: { in: ownedTrips } }, data: { TravelGroupId: null } });
    await tx.sos_events.updateMany({ where: { TravelGroupId: { in: ownedTrips } }, data: { TravelGroupId: null } });
    await tx.travel_groups.deleteMany({ where: { Id: { in: ownedTrips } } }); // cascata: membros, convites
  }
  await tx.travel_group_members.deleteMany({ where: { UserId: userId } });
  await tx.travel_groups.updateMany({ where: { ClosedByUserId: userId }, data: { ClosedByUserId: null } });
  await tx.travel_invites.updateMany({ where: { UsedByUserId: userId }, data: { UsedByUserId: null } });
  await tx.travel_invites.deleteMany({ where: { CreatedByUserId: userId } });
  await tx.family_invites.deleteMany({ where: { CreatedByUserId: userId } });

  // ── 7. Familias ────────────────────────────────────────────────────────────
  const promoted: ErasureNotifications["promoted"] = [];
  const dissolved: ErasureNotifications["dissolved"] = [];
  for (const familyId of familyIds) {
    const plan = plans.get(familyId) ?? ({ action: "keep" } as FamilyPlan);
    if (plan.action === "delete-family" || plan.action === "dissolve") {
      if (plan.action === "dissolve") {
        const others = await tx.family_members.findMany({
          where: { FamilyId: familyId, Status: STATUS.active, UserId: { not: userId } },
          select: { UserId: true },
        });
        for (const o of others) if (o.UserId) dissolved.push({ userId: o.UserId, familyId });
      }
      await tx.audit_logs.updateMany({ where: { FamilyId: familyId }, data: { FamilyId: null } });
      await tx.consent_grants.deleteMany({ where: { FamilyId: familyId } });
      await tx.location_events.updateMany({ where: { FamilyId: familyId }, data: { FamilyId: null } });
      await tx.sos_events.updateMany({ where: { FamilyId: familyId }, data: { FamilyId: null } });
      // Cascata do banco: membros (e seus ajustes), consentimentos familiares, convites, zonas.
      await tx.families.delete({ where: { Id: familyId } });
      continue;
    }
    if (plan.action === "promote") {
      await tx.family_members.update({ where: { Id: plan.memberId }, data: { Role: ROLE.admin } });
      if (plan.userId) promoted.push({ userId: plan.userId, familyId });
    }
    await tx.family_members.deleteMany({ where: { UserId: userId, FamilyId: familyId } });
  }

  // ── 8. Auditoria: o que sobra e so o registro de acesso (Marco Civil art. 15) ──
  // Tudo o mais no metadado (nomes, e-mail, notas, rotulos de apps) e removido;
  // a linha fica, sem identificar ninguem. `::jsonb` torna o SQL indiferente a
  // coluna ser json ou jsonb.
  await tx.$executeRaw`
    UPDATE audit_logs
       SET "MetadataJson" = (
         SELECT jsonb_object_agg(e.k, e.v)
           FROM jsonb_each("MetadataJson"::jsonb) AS e(k, v)
          WHERE e.k IN ('ip', 'port', 'forwardedFor', 'sosId'))
     WHERE ("ActorUserId" = ${userId}::uuid OR "TargetUserId" = ${userId}::uuid)
       AND "MetadataJson" IS NOT NULL
       AND jsonb_typeof("MetadataJson"::jsonb) = 'object'`;
  await tx.$executeRaw`
    UPDATE audit_logs SET "MetadataJson" = NULL
     WHERE ("ActorUserId" = ${userId}::uuid OR "TargetUserId" = ${userId}::uuid)
       AND "MetadataJson" IS NOT NULL
       AND jsonb_typeof("MetadataJson"::jsonb) <> 'object'`;

  // ── 9. A conta ──────────────────────────────────────────────────────────────
  await tx.users.update({
    where: { Id: userId },
    data: {
      FullName: DELETED_NAME,
      Email: deletedEmail(userId),
      PhoneNumber: null,
      AvatarUrl: null,
      // Sem os 3 segmentos `iteracoes.sal.hash`, verifyPassword() sempre recusa.
      PasswordHash: "deleted",
      IsActive: false,
      LastLoginAt: null,
    },
  });

  return {
    userName: user.FullName,
    guardianIds,
    isChild: childMemberships.length > 0,
    familyIdForGuardians: childMemberships[0]?.FamilyId ?? null,
    promoted,
    dissolved,
    familyIds,
  };
}

async function afterErasure(userId: string, n: ErasureNotifications, by: { kind: "self" } | { kind: "guardian"; guardianUserId: string }) {
  revokeUserSessions(userId);
  disconnectUser(userId);

  await writeAudit({
    actorUserId: userId,
    action: "AccountDeleted",
    sourceType: "Privacy",
    targetUserId: userId,
    metadata: by.kind === "self" ? { by: "self" } : { by: "guardian", guardianUserId: by.guardianUserId },
  });

  const toWarn = n.guardianIds.filter((id) => by.kind !== "guardian" || id !== by.guardianUserId);
  if (n.isChild && toWarn.length > 0) {
    emitToUsers(toWarn, "ChildProtectionChanged", { childUserId: userId, active: false, reason: "account_deleted" });
    void pushToUsers(toWarn, {
      title: "Conta excluída",
      body: `${n.userName} teve a conta excluída${by.kind === "self" ? " no próprio aparelho" : ""}. A proteção deste aparelho foi encerrada.`,
      data: { type: "member-account-deleted", memberName: n.userName, familyId: n.familyIdForGuardians ?? "" },
      highPriority: true,
    });
  }
  for (const p of n.promoted) {
    emitToUsers([p.userId], "MemberRoleChanged", { familyId: p.familyId });
    void pushToUsers([p.userId], {
      title: "Você agora administra a família",
      body: "O administrador anterior excluiu a conta, então você passou a administrar esta família.",
      data: { type: "member-role-changed", familyId: p.familyId, role: "admin" },
    });
  }
  for (const d of n.dissolved) {
    void pushToUsers([d.userId], {
      title: "Família encerrada",
      body: "O responsável excluiu a conta e a família foi encerrada.",
      data: { type: "family-dissolved", familyId: d.familyId },
    });
  }
}

/**
 * The blocking rules live on the child's phone. With the account gone the phone
 * can no longer ask the server, so it is told to unlock -- it used to stay
 * blocked for good, and WardYou itself refuses to be uninstalled while blocking.
 */
function releaseChildPhones(phones: Awaited<ReturnType<typeof pushDevicesOf>>, childUserId: string): void {
  void pushToDevices(phones, {
    title: "",
    body: "",
    dataOnly: true,
    data: { type: "parental-release", childUserId },
  });
}

/** K4 — `DELETE /privacy/account`. */
export async function deleteOwnAccount(userId: string, password: string | undefined): Promise<void> {
  await assertCanDeleteSelf(userId, password);
  await withKeyedLock(`delete-account:${userId}`, async () => {
    const phones = await pushDevicesOf([userId]);
    const result = await prisma.$transaction((tx) => eraseAccount(tx, userId), { timeout: 120_000, maxWait: 15_000 });
    if (result.isChild) releaseChildPhones(phones, userId);
    await afterErasure(userId, result, { kind: "self" });
    console.info(`[account-deletion] conta excluida (propria) familias=${result.familyIds.length}`);
  });
}

/** K4 — `DELETE /privacy/account/:childUserId`, pelo responsavel. */
export async function deleteChildAccount(guardianUserId: string, childUserId: string): Promise<void> {
  if (guardianUserId === childUserId) {
    throw new AppError("ValidationError", "Para excluir a própria conta use a exclusão de conta do app.", 400);
  }
  const child = await prisma.users.findFirst({ where: { Id: childUserId }, select: { Id: true, IsActive: true } });
  if (!child || !child.IsActive) throw new AppError("UserNotFound", "Usuário não encontrado.", 404);

  const mine = await prisma.family_members.findMany({
    where: { UserId: guardianUserId, Role: { in: MANAGER_ROLES }, Status: STATUS.active },
    select: { FamilyId: true },
  });
  const myFamilies = new Set(mine.map((m) => m.FamilyId));
  const theirs = await prisma.family_members.findMany({
    where: { UserId: childUserId, Status: { not: STATUS.disabled } },
    select: { FamilyId: true, Role: true, Status: true },
  });
  const managedActiveChild = theirs.filter((t) => t.Role === ROLE.child && t.Status === STATUS.active && myFamilies.has(t.FamilyId));
  if (managedActiveChild.length === 0) {
    throw new AppError("Forbidden", "Você não é responsável por esta conta.", 403);
  }
  if (theirs.some((t) => t.Role !== ROLE.child)) {
    throw new AppError("NOT_A_CHILD_ACCOUNT", "Esta conta não é de uma criança. Só a própria pessoa pode excluí-la.", 409);
  }
  if (theirs.some((t) => !myFamilies.has(t.FamilyId))) {
    throw new AppError("CHILD_IN_OTHER_FAMILIES", "Esta criança também participa de outra família que você não gerencia.", 409);
  }

  await withKeyedLock(`delete-account:${childUserId}`, async () => {
    const phones = await pushDevicesOf([childUserId]);
    const result = await prisma.$transaction((tx) => eraseAccount(tx, childUserId), { timeout: 120_000, maxWait: 15_000 });
    releaseChildPhones(phones, childUserId);
    await afterErasure(childUserId, result, { kind: "guardian", guardianUserId });
    console.info(`[account-deletion] conta de crianca excluida pelo responsavel familias=${result.familyIds.length}`);
  });
}
