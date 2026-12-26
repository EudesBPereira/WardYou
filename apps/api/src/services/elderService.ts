import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { withAdvisoryLock } from "../lib/dbLock.js";
import { ROLE, STATUS } from "./familyService.js";
import { writeAudit, AUDIT_ACTION } from "./auditService.js";
import { emitToUsers } from "../realtime.js";
import { pushToUsers } from "./pushService.js";
import { word } from "../lib/pushMessages.js";
import { localDayStartUtc } from "../lib/localTime.js";
import { userTimeZone } from "./timeZoneService.js";
import { hasHealthConsent, canShareForRole } from "./consentService.js";
import { matchMedications } from "../lib/medicationMatch.js";

const ALL_DAYS = 0b111_1111;

const MANAGEMENT_ROLES = new Set<number>([ROLE.admin, ROLE.guardian]);
// Elders only: with `member` here every other adult showed up under "elder care".
const ELDER_ROLES = new Set<number>([ROLE.elder]);

interface MedicationRow {
  Id: string;
  ElderUserId: string;
  Name: string;
  Dosage: string | null;
  Times: string;
  DaysOfWeek: number;
  IsActive: boolean;
  CreatedAt: Date;
}

function mapMedication(m: MedicationRow) {
  return {
    id: m.Id,
    elderUserId: m.ElderUserId,
    name: m.Name,
    dosage: m.Dosage,
    times: m.Times ? m.Times.split(",").map((t) => t.trim()).filter(Boolean) : [],
    daysOfWeek: m.DaysOfWeek,
    isActive: m.IsActive,
    createdAt: m.CreatedAt.toISOString(),
  };
}

async function ensureManages(tutorUserId: string, elderUserId: string) {
  const managed = await prisma.family_members.findMany({
    where: { UserId: tutorUserId, Role: { in: [...MANAGEMENT_ROLES] }, Status: STATUS.active },
    select: { FamilyId: true },
  });
  const familyIds = [...new Set(managed.map((m) => m.FamilyId))];
  if (familyIds.length === 0) {
    throw new AppError("Forbidden", "Apenas responsáveis podem gerenciar lembretes de medicação.", 403);
  }
  const shares = await prisma.family_members.findFirst({
    where: { UserId: elderUserId, FamilyId: { in: familyIds }, Role: { in: [...ELDER_ROLES] }, Status: STATUS.active },
    select: { Id: true },
  });
  if (!shares) {
    throw new AppError("Forbidden", "Este membro não pertence a uma família que você gerencia.", 403);
  }
}

/**
 * D6: dados de saude (remedios, adesao) do idoso so passam para o cuidador se o
 * PROPRIO idoso consentiu (HealthData), no aparelho dele -- LGPD art. 11 (dado
 * sensivel). Sem o aceite: 403 ELDER_CONSENT_REQUIRED. O idoso sempre acessa o seu.
 */
async function ensureHealthConsent(elderUserId: string) {
  if (!(await hasHealthConsent(elderUserId))) {
    throw new AppError(
      "ELDER_CONSENT_REQUIRED",
      "A pessoa precisa autorizar, no próprio aparelho, o compartilhamento dos dados de saúde.",
      403,
    );
  }
}

/** Members the caller manages who can have elder care (role elder/member). */
export async function getElders(userId: string) {
  const managed = await prisma.family_members.findMany({
    where: { UserId: userId, Role: { in: [...MANAGEMENT_ROLES] }, Status: STATUS.active },
    select: { FamilyId: true },
  });
  const familyIds = [...new Set(managed.map((m) => m.FamilyId))];
  if (familyIds.length === 0) return [];
  const elders = await prisma.family_members.findMany({
    where: { FamilyId: { in: familyIds }, UserId: { not: null }, Role: { in: [...ELDER_ROLES] }, Status: STATUS.active },
    include: { users: { select: { FullName: true, Email: true, AvatarUrl: true } } },
    orderBy: { JoinedAt: "asc" },
  });
  const visible = elders.filter((e) => e.UserId && e.UserId !== userId);
  // Bateria e posicao do idoso/adulto so saem para o cuidador se o PROPRIO titular
  // compartilha (D4/D6): o mesmo portao do mapa. Antes a bateria vinha sempre.
  const canSee = new Map<string, boolean>();
  for (const e of visible) {
    canSee.set(
      e.Id,
      e.Status === STATUS.active && (await canShareForRole(e.FamilyId, e.UserId!, e.Role, "LocationSharing")),
    );
  }
  // One row per person, even in two of my families; the one that shares wins.
  const byPerson = new Map<string, (typeof visible)[number]>();
  for (const e of visible) {
    const kept = byPerson.get(e.UserId!);
    if (!kept || (!canSee.get(kept.Id) && canSee.get(e.Id))) byPerson.set(e.UserId!, e);
  }
  return [...byPerson.values()]
    .map((e) => ({
      memberId: e.Id,
      userId: e.UserId,
      // Nickname (DisplayName) first, same precedence as mapMember — see the
      // matching comment in parentalService.getChildren.
      fullName: e.DisplayName?.trim() || e.users?.FullName || "Membro",
      email: e.users?.Email ?? null,
      avatarUrl: e.users?.AvatarUrl ?? null,
      role: e.Role === ROLE.member ? "member" : "elder",
      batteryLevel: canSee.get(e.Id) ? e.BatteryLevel : null,
      lastSeenAt: e.LastSeenAt?.toISOString() ?? null,
    }));
}

export async function getMedications(userId: string, elderUserId: string) {
  if (userId !== elderUserId) {
    await ensureManages(userId, elderUserId);
    await ensureHealthConsent(elderUserId);
  }
  const items = await prisma.medication_reminders.findMany({
    where: { ElderUserId: elderUserId },
    orderBy: { Name: "asc" },
  });
  return items.map(mapMedication);
}

export const getMyMedications = (userId: string) => getMedications(userId, userId);

export interface MedicationInput {
  /** The row being edited; absent for a new medication (or an older app). */
  id?: string;
  name: string;
  dosage?: string;
  times: string[];
  daysOfWeek: number;
}

export async function upsertMedications(userId: string, elderUserId: string, medications: MedicationInput[]) {
  await ensureManages(userId, elderUserId);
  await ensureHealthConsent(elderUserId);
  const now = new Date();
  const valid = medications.filter((m) => m.name?.trim());
  // "Apaga tudo e recria" tem que ser atomico e exclusivo: dois responsaveis
  // salvando juntos (ou um toque duplo) apagavam, cada um, so o que ja existia
  // e entao inseriam -- a agenda do idoso ficava com os remedios em dobro (4 PUTs
  // simultaneos -> 4 copias). A trava serializa; a transacao evita ficar sem
  // agenda se a insercao falhar.
  await withAdvisoryLock(`medications:${elderUserId}`, async (tx) => {
    // The row keeps its Id: "tomei" is recorded by medicationId, so recreating
    // everything on each save erased today's confirmations -- the elder saw the
    // dose as pending again and could take it twice.
    const current = await tx.medication_reminders.findMany({ where: { ElderUserId: elderUserId } });
    const matched = matchMedications(current, valid);
    const kept = matched.flatMap((x) => (x.id ? [x.id] : []));
    await tx.medication_reminders.deleteMany({ where: { ElderUserId: elderUserId, Id: { notIn: kept } } });
    for (const { id, input: m } of matched) {
      const data = {
        ManagedByUserId: userId,
        Name: m.name.trim(),
        Dosage: m.dosage?.trim() || null,
        Times: [...new Set((m.times ?? []).map((t) => t.trim()).filter(Boolean))].sort().join(","),
        // 0 is the legacy way of saying "every day"; store it explicitly so the
        // phone and the scheduler cannot read it differently.
        DaysOfWeek: m.daysOfWeek === 0 ? ALL_DAYS : m.daysOfWeek,
        IsActive: true,
      };
      if (id) await tx.medication_reminders.update({ where: { Id: id }, data: { ...data, UpdatedAt: now } });
      else await tx.medication_reminders.create({ data: { Id: randomUUID(), ElderUserId: elderUserId, CreatedAt: now, ...data } });
    }
  });
  // The elder's open app shows the new schedule without being reopened.
  emitToUsers([elderUserId], "ElderMedicationsChanged", { elderUserId });
  return getMedications(userId, elderUserId);
}

// ── Daily check-in ──────────────────────────────────────────────────────────
// No dedicated table for this (schema is introspected/frozen from the old
// .NET app — see CLAUDE.md); reuses the existing audit_logs infra instead of
// adding a new table, the same way forgot-password avoided a schema change.

export async function getManagerUserIds(elderUserId: string): Promise<string[]> {
  const elderMemberships = await prisma.family_members.findMany({
    where: { UserId: elderUserId, Role: { in: [...ELDER_ROLES] }, Status: STATUS.active },
    select: { FamilyId: true },
  });
  const familyIds = [...new Set(elderMemberships.map((m) => m.FamilyId))];
  if (familyIds.length === 0) return [];
  const managers = await prisma.family_members.findMany({
    where: { FamilyId: { in: familyIds }, UserId: { not: null }, Role: { in: [...MANAGEMENT_ROLES] }, Status: STATUS.active },
    select: { UserId: true },
  });
  return [...new Set(managers.map((m) => m.UserId!).filter(Boolean))];
}

async function checkInStatusFor(elderUserId: string) {
  const last = await prisma.audit_logs.findFirst({
    where: { ActorUserId: elderUserId, Action: AUDIT_ACTION.ElderCheckIn },
    orderBy: { CreatedAt: "desc" },
  });
  // Local midnight of the ELDER (their phone's zone, not UTC): a 22h BRT check-in
  // must still count as "today", and must not leak into tomorrow at 21h.
  const startOfToday = localDayStartUtc(new Date(), await userTimeZone(elderUserId));
  return {
    lastCheckInAt: last?.CreatedAt.toISOString() ?? null,
    checkedInToday: !!last && last.CreatedAt >= startOfToday,
  };
}

/** The elder confirms they're okay today. Notifies whoever manages them —
 *  realtime for open apps AND an OS push, so the caregiver actually hears it. */
export async function checkIn(elderUserId: string, note?: string) {
  await writeAudit({
    actorUserId: elderUserId,
    targetUserId: elderUserId,
    action: "ElderCheckIn",
    sourceType: "Elder",
    metadata: note ? { note } : undefined,
  });
  const managerIds = await getManagerUserIds(elderUserId);
  emitToUsers(managerIds, "ElderCheckedIn", { elderUserId });
  const elder = await prisma.users.findFirst({ where: { Id: elderUserId }, select: { FullName: true } });
  void pushToUsers(managerIds, {
    key: "elder.checkedIn",
    params: { name: elder?.FullName ?? word("yourRelative") },
    data: { type: "elder-check-in", elderUserId },
  });
  return checkInStatusFor(elderUserId);
}

export const getMyCheckInStatus = (elderUserId: string) => checkInStatusFor(elderUserId);

export async function getCheckInStatus(userId: string, elderUserId: string) {
  if (userId !== elderUserId) await ensureManages(userId, elderUserId);
  return checkInStatusFor(elderUserId);
}

/** Check-in history (one entry per check-in, newest first) for the last N days. */
export async function getCheckInHistory(userId: string, elderUserId: string, days = 7) {
  if (userId !== elderUserId) await ensureManages(userId, elderUserId);
  const tz = await userTimeZone(elderUserId);
  // Noon of the first day, then its own midnight: a plain "- N * 24 h" is an hour off across DST.
  const DAY = 24 * 60 * 60_000;
  const since = localDayStartUtc(new Date(localDayStartUtc(new Date(), tz).getTime() - (days - 1) * DAY + DAY / 2), tz);
  const rows = await prisma.audit_logs.findMany({
    where: { ActorUserId: elderUserId, Action: AUDIT_ACTION.ElderCheckIn, CreatedAt: { gte: since } },
    orderBy: { CreatedAt: "desc" },
    select: { CreatedAt: true },
  });
  return rows.map((r) => r.CreatedAt.toISOString());
}

// ── Medication adherence ("tomei o remédio") ────────────────────────────────
// Same frozen-schema strategy as the check-in: each confirmed dose is an
// audit_logs row (Action=ElderMedicationTaken) with {medicationId, time} in
// MetadataJson — no new table.

interface AdherenceEntry {
  medicationId: string;
  time: string;
  takenAt: string;
}

export async function adherenceTodayFor(
  elderUserId: string,
  db: Pick<Prisma.TransactionClient, "audit_logs"> = prisma,
  tz?: string,
): Promise<AdherenceEntry[]> {
  // O dia do remedio e o do IDOSO. `tz` vem pronto de quem ja o tem (scheduler, trava).
  const zone = tz ?? (await userTimeZone(elderUserId));
  const rows = await db.audit_logs.findMany({
    where: {
      ActorUserId: elderUserId,
      Action: AUDIT_ACTION.ElderMedicationTaken,
      CreatedAt: { gte: localDayStartUtc(new Date(), zone) },
    },
    orderBy: { CreatedAt: "asc" },
    select: { CreatedAt: true, MetadataJson: true },
  });
  const entries: AdherenceEntry[] = [];
  for (const r of rows) {
    const meta = r.MetadataJson as { medicationId?: string; time?: string } | null;
    if (meta?.medicationId && typeof meta.time === "string") {
      entries.push({ medicationId: meta.medicationId, time: meta.time, takenAt: r.CreatedAt.toISOString() });
    }
  }
  return entries;
}

/** The elder confirms one dose ("tomei"). Idempotent per (med, time, day). */
export async function markMedicationTaken(elderUserId: string, medicationId: string, time: string) {
  if (!/^\d{2}:\d{2}$/.test(time)) {
    throw new AppError("ValidationError", "Horário deve estar no formato HH:mm.");
  }
  const med = await prisma.medication_reminders.findFirst({
    where: { Id: medicationId, ElderUserId: elderUserId },
  });
  if (!med) throw new AppError("MedicationNotFound", "Medicação não encontrada.", 404);
  // Cuidador mudou o horario e o celular do idoso ainda mostra o antigo: gravar
  // aqui sumiria (nenhuma tela mostra essa dose). O app recarrega a lista.
  if (!med.Times.split(",").some((t) => t.trim() === time)) {
    throw new AppError("DoseTimeNotFound", "Esse horário mudou. Veja a lista atualizada.", 409);
  }

  // "Idempotente por (remedio, horario, dia)" e ler-checar-gravar: dois toques no
  // "tomei" juntos gravavam duas doses (e avisavam o cuidador duas vezes). A trava
  // por (remedio, horario) faz o segundo enxergar a dose do primeiro.
  const tz = await userTimeZone(elderUserId); // fora da transacao: nao ocupa a conexao da trava
  const recorded = await withAdvisoryLock(`med-taken:${elderUserId}:${medicationId}:${time}`, async (tx) => {
    const today = await adherenceTodayFor(elderUserId, tx, tz);
    if (today.some((e) => e.medicationId === medicationId && e.time === time)) return false;
    await writeAudit(
      {
        actorUserId: elderUserId,
        targetUserId: elderUserId,
        action: "ElderMedicationTaken",
        sourceType: "Elder",
        metadata: { medicationId, time, name: med.Name },
      },
      tx,
    );
    return true;
  });
  if (recorded) {
    // Saber QUE o idoso tomou o remedio e dado de saude: so chega ao cuidador com o aceite.
    if (await hasHealthConsent(elderUserId)) {
      const managerIds = await getManagerUserIds(elderUserId);
      emitToUsers(managerIds, "ElderMedicationTaken", { elderUserId, medicationId, time });
    }
  }
  return adherenceTodayFor(elderUserId);
}

export async function getTodayAdherence(userId: string, elderUserId: string) {
  if (userId !== elderUserId) {
    await ensureManages(userId, elderUserId);
    await ensureHealthConsent(elderUserId);
  }
  return adherenceTodayFor(elderUserId);
}
