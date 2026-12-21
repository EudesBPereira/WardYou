import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { withAdvisoryLock } from "../lib/dbLock.js";
import { emitToUser, emitToUsers, removeUserFromFamilyRoom } from "../realtime.js";
import { planFamilyAfterRemoval } from "./accountDeletionPlan.js";
import { writeAudit } from "./auditService.js";
import { ROLE, STATUS } from "./familyRoles.js";
import { notifyChildPolicyChanged } from "./parentalService.js";
import { pushToUser, pushToUsers } from "./pushService.js";

/**
 * Leaving a family, or being taken out of it. Access to someone's location,
 * health or apps is always checked against an ACTIVE membership, so ending the
 * membership ends the access at once, in both directions.
 */

const isChildRole = (role: number) => role === ROLE.child || role === ROLE.dependent;

async function activeMember(where: { FamilyId: string; UserId?: string; Id?: string }) {
  return prisma.family_members.findFirst({
    where: { ...where, Status: STATUS.active },
    include: { users: { select: { FullName: true } }, families: { select: { Name: true } } },
  });
}
type Member = NonNullable<Awaited<ReturnType<typeof activeMember>>>;

/** An adult leaves on their own. Nobody has to approve it. */
export async function leaveFamily(userId: string, familyId: string): Promise<void> {
  const me = await activeMember({ FamilyId: familyId, UserId: userId });
  if (!me) throw new AppError("FamilyNotFound", "Você não participa desta família.", 404);
  if (isChildRole(me.Role)) {
    throw new AppError("CHILD_CANNOT_LEAVE", "Só um responsável pode tirar uma criança da família.", 403);
  }
  await endMembership(me, userId);
}

/** An admin takes someone out. */
export async function removeMember(adminUserId: string, familyId: string, memberId: string): Promise<void> {
  const admin = await activeMember({ FamilyId: familyId, UserId: adminUserId });
  if (!admin) throw new AppError("FamilyNotFound", "Família não encontrada para o usuário.", 404);
  if (admin.Role !== ROLE.admin) {
    throw new AppError("Forbidden", "Apenas administradores podem executar esta ação.", 403);
  }
  const member = await activeMember({ FamilyId: familyId, Id: memberId });
  if (!member) throw new AppError("FamilyMemberNotFound", "Membro da família não encontrado.", 404);
  if (member.UserId === adminUserId) {
    throw new AppError("ValidationError", "Para sair você mesmo, use “Sair da família”.", 400);
  }
  await endMembership(member, adminUserId);
}

async function endMembership(member: Member, actorUserId: string): Promise<void> {
  const familyId = member.FamilyId;
  // Same lock as setMemberRole: two admins leaving together must not each count
  // the other as the one who stays.
  const promoted = await withAdvisoryLock(`family-admins:${familyId}`, async (tx) => {
    const remaining = await tx.family_members.findMany({
      where: { FamilyId: familyId, Status: STATUS.active, Id: { not: member.Id } },
      select: { Id: true, UserId: true, Role: true, JoinedAt: true },
    });
    const plan = planFamilyAfterRemoval(
      member.Role,
      remaining.map((r) => ({ memberId: r.Id, userId: r.UserId, role: r.Role, joinedAt: r.JoinedAt })),
    );
    // Children or elders would be left with nobody in charge.
    if (plan.action === "block" || plan.action === "dissolve") {
      throw new AppError(
        "LAST_GUARDIAN",
        "Você é a única pessoa responsável nesta família. Convide outro responsável, ou remova os outros membros, antes de sair.",
        409,
      );
    }
    const ended = await tx.family_members.updateMany({
      where: { Id: member.Id, Status: STATUS.active },
      data: { Status: STATUS.disabled },
    });
    if (ended.count === 0) throw new AppError("FamilyMemberNotFound", "Membro da família não encontrado.", 404);
    if (plan.action === "promote") {
      await tx.family_members.update({ where: { Id: plan.memberId }, data: { Role: ROLE.admin } });
    }
    if (member.UserId) {
      await tx.safety_zone_occupancies.deleteMany({
        where: { UserId: member.UserId, safety_zones: { FamilyId: familyId } },
      });
      // safety_zone_members stays on purpose: a zone with an EMPTY list applies to
      // everyone, so deleting "only Ana" would start alerting about the whole family.

      // The parental/family consents were given for this membership.
      await tx.family_consents.updateMany({
        where: { FamilyId: familyId, UserId: member.UserId, IsActive: true },
        data: { IsActive: false, RevokedAt: new Date() },
      });
    }
    // The last person left: requests still waiting would wait forever.
    if (plan.action === "delete-family") {
      await tx.family_members.updateMany({
        where: { FamilyId: familyId, Status: STATUS.pendingInvite },
        data: { Status: STATUS.disabled },
      });
    }
    return plan.action === "promote" ? plan.userId : null;
  });

  const leftAlone = member.UserId === actorUserId;
  const name = member.DisplayName?.trim() || member.users?.FullName || "Um membro";
  const familyName = member.families?.Name ?? "";
  await writeAudit({
    actorUserId,
    action: leftAlone ? "FamilyMemberLeft" : "FamilyMemberRemoved",
    sourceType: "Family",
    targetUserId: member.UserId,
    familyId,
    metadata: { role: member.Role },
  });

  if (member.UserId) {
    removeUserFromFamilyRoom(member.UserId, familyId);
    // The app refetches the profile and leaves child/elder mode if that was it.
    emitToUser(member.UserId, "MemberRoleChanged", { familyId });
    if (isChildRole(member.Role)) notifyChildPolicyChanged(member.UserId);
    if (!leftAlone) {
      void pushToUser(member.UserId, {
        title: "Você saiu da família",
        body: `Um administrador tirou você de “${familyName}”. Essa família não vê mais seus dados.`,
        data: { type: "family-removed", familyId },
      });
    }
  }

  const staying = await prisma.family_members.findMany({
    where: { FamilyId: familyId, Status: STATUS.active, UserId: { not: null } },
    select: { UserId: true, Role: true },
  });
  emitToUsers(staying.map((m) => m.UserId!), "FamilyMembersChanged", { familyId });
  // Whoever takes care of the family must know someone is no longer covered.
  const managers = staying
    .filter((m) => (m.Role === ROLE.admin || m.Role === ROLE.guardian) && m.UserId !== actorUserId)
    .map((m) => m.UserId!);
  void pushToUsers(managers, {
    title: leftAlone ? "Alguém saiu da família" : "Alguém foi removido da família",
    body: leftAlone ? `${name} saiu de “${familyName}”.` : `${name} não faz mais parte de “${familyName}”.`,
    data: { type: "family-left", familyId },
  });
  if (promoted) {
    emitToUser(promoted, "MemberRoleChanged", { familyId });
    void pushToUser(promoted, {
      title: "Você agora administra a família",
      body: "O administrador anterior saiu, então você passou a administrar esta família.",
      data: { type: "member-role-changed", familyId, role: "admin" },
    });
  }
}
