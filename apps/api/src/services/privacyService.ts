import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { writeAudit } from "./auditService.js";
import { isChildAnywhere } from "./consentService.js";
import { CONSENT_TYPE } from "../lib/consentTypes.js";

const STATUS_DISABLED = 2;

export async function getSummary(userId: string) {
  const [devices, locationEvents, userConsents, familyConsents, sosEvents, memberships, auditLogs, tasks] =
    await Promise.all([
      prisma.devices.count({ where: { UserId: userId } }),
      prisma.location_events.count({ where: { UserId: userId } }),
      prisma.user_consents.count({ where: { UserId: userId } }),
      prisma.family_consents.count({ where: { UserId: userId } }),
      prisma.sos_events.count({ where: { TriggeredByUserId: userId } }),
      prisma.family_members.count({ where: { UserId: userId } }),
      prisma.audit_logs.count({ where: { ActorUserId: userId } }),
      prisma.child_tasks.count({ where: { ChildUserId: userId } }),
    ]);
  return { devices, locationEvents, userConsents, familyConsents, sosEvents, familyMemberships: memberships, auditLogs, tasks };
}

const EXPORT_PAGE = 5_000;

/** Le uma consulta inteira em paginas (sem teto artificial; a retencao ja limita o que existe). */
async function readAll<T>(page: (skip: number, take: number) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let skip = 0; ; skip += EXPORT_PAGE) {
    const rows = await page(skip, EXPORT_PAGE);
    all.push(...rows);
    if (rows.length < EXPORT_PAGE) return all;
  }
}

/**
 * Exportacao de dados pessoais (LGPD art. 18, II e V): tudo em que a pessoa e
 * titular. Sem hashes de senha, tokens de refresh nem push tokens. Os campos
 * historicos (profile, devices, consents, familyMemberships, recentLocations,
 * sosEvents) continuam com o mesmo formato; o resto e novo.
 */
export async function exportData(userId: string) {
  const user = await prisma.users.findFirst({ where: { Id: userId } });
  if (!user) throw new AppError("UserNotFound", "Usuário não encontrado.", 404);

  const [
    devices,
    consents,
    familyConsents,
    consentGrants,
    memberships,
    sos,
    medications,
    tasks,
    taskCompletions,
    extraTime,
    deviceStatus,
    policy,
    zones,
    zoneMemberships,
    tripMemberships,
    ownedTrips,
  ] = await Promise.all([
    prisma.devices.findMany({ where: { UserId: userId }, select: { Id: true, DeviceName: true, Platform: true, RegisteredAt: true, LastSeenAt: true, IsActive: true, SharePreciseLocation: true } }),
    prisma.user_consents.findMany({ where: { UserId: userId }, orderBy: { GrantedAt: "asc" }, select: { Type: true, Version: true, IpAddress: true, GrantedAt: true, RevokedAt: true, IsActive: true, AllowedFromHour: true, AllowedToHour: true } }),
    prisma.family_consents.findMany({ where: { UserId: userId }, orderBy: { GrantedAt: "asc" }, select: { FamilyId: true, GrantedByUserId: true, Type: true, Version: true, IpAddress: true, GrantedAt: true, RevokedAt: true, IsActive: true } }),
    prisma.consent_grants.findMany({
      where: { SubjectUserId: userId },
      include: { consent_grant_scopes: { select: { Scope: true } } },
    }),
    prisma.family_members.findMany({ where: { UserId: userId }, select: { FamilyId: true, Role: true, Status: true, JoinedAt: true, DisplayName: true, RelationshipLabel: true, Age: true } }),
    prisma.sos_events.findMany({
      where: { TriggeredByUserId: userId },
      orderBy: { TriggeredAt: "desc" },
      select: { Id: true, Status: true, TriggeredAt: true, AcknowledgedAt: true, ClosedAt: true, location_events: { select: { Latitude: true, Longitude: true } } },
    }),
    prisma.medication_reminders.findMany({ where: { ElderUserId: userId } }),
    prisma.child_tasks.findMany({ where: { ChildUserId: userId } }),
    prisma.task_completions.findMany({ where: { ChildUserId: userId } }),
    prisma.extra_time_requests.findMany({ where: { ChildUserId: userId } }),
    prisma.child_device_statuses.findFirst({ where: { ChildUserId: userId } }),
    prisma.child_device_policies.findFirst({
      where: { ChildUserId: userId },
      include: { app_rules: true, app_block_schedules: true, sleep_schedules: true },
    }),
    prisma.safety_zones.findMany({
      where: { OR: [{ CreatedByUserId: userId }, { safety_zone_members: { some: { UserId: userId } } }] },
      select: { Id: true, FamilyId: true, Name: true, Latitude: true, Longitude: true, RadiusMeters: true, NotifyOnEntry: true, NotifyOnExit: true, IsActive: true, CreatedByUserId: true, CreatedAt: true },
    }),
    prisma.safety_zone_members.findMany({ where: { UserId: userId }, select: { ZoneId: true } }),
    prisma.travel_group_members.findMany({
      where: { UserId: userId },
      include: { travel_groups: { select: { Id: true, Name: true, Type: true, StartsAt: true, EndsAt: true, IsActive: true, CreatedByUserId: true } } },
    }),
    prisma.travel_groups.findMany({
      where: { CreatedByUserId: userId },
      select: { Id: true, Name: true, Type: true, StartsAt: true, EndsAt: true, IsActive: true, CreatedAt: true },
    }),
  ]);

  // Tabelas que podem ser grandes: lidas em paginas.
  const [locations, usage, auditActions, accessedByOthers] = await Promise.all([
    readAll((skip, take) =>
      prisma.location_events.findMany({
        where: { UserId: userId },
        orderBy: [{ ReceivedAt: "desc" }, { Id: "asc" }],
        skip,
        take,
        select: { Latitude: true, Longitude: true, AccuracyMeters: true, BatteryLevel: true, IsCharging: true, CapturedAt: true, SourceType: true, DeviceId: true, FamilyId: true },
      }),
    ),
    readAll((skip, take) =>
      prisma.app_usage_summaries.findMany({
        where: { ChildUserId: userId },
        orderBy: [{ UsageDate: "desc" }, { Id: "asc" }],
        skip,
        take,
        select: { UsageDate: true, AppPackageName: true, AppDisplayName: true, UsedMinutes: true, DeviceId: true },
      }),
    ),
    readAll((skip, take) =>
      prisma.audit_logs.findMany({
        where: { ActorUserId: userId },
        orderBy: [{ CreatedAt: "desc" }, { Id: "asc" }],
        skip,
        take,
        select: { Action: true, SourceType: true, TargetUserId: true, FamilyId: true, DeviceId: true, CreatedAt: true, MetadataJson: true },
      }),
    ),
    readAll((skip, take) =>
      prisma.audit_logs.findMany({
        where: { TargetUserId: userId, ActorUserId: { not: userId } },
        orderBy: [{ CreatedAt: "desc" }, { Id: "asc" }],
        skip,
        take,
        select: { Action: true, SourceType: true, ActorUserId: true, FamilyId: true, CreatedAt: true },
      }),
    ),
  ]);

  await writeAudit({ actorUserId: userId, action: "UserDataExportRequested", sourceType: "Privacy", targetUserId: userId });

  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
  return {
    exportedAt: new Date().toISOString(),
    retentionNote: "Localizacoes: 30 dias. Auditoria e registro de acesso: 12 meses. Uso de apps: 90 dias.",
    profile: {
      id: user.Id,
      fullName: user.FullName,
      email: user.Email,
      phoneNumber: user.PhoneNumber ?? null,
      createdAt: iso(user.CreatedAt),
      lastLoginAt: iso(user.LastLoginAt),
    },
    devices: devices.map((d) => ({ ...d, RegisteredAt: d.RegisteredAt.toISOString(), LastSeenAt: iso(d.LastSeenAt) })),
    consents: consents.map((c) => ({ ...c, GrantedAt: c.GrantedAt.toISOString(), RevokedAt: iso(c.RevokedAt) })),
    userConsents: consents.map((c) => ({ ...c, GrantedAt: c.GrantedAt.toISOString(), RevokedAt: iso(c.RevokedAt) })),
    familyConsents: familyConsents.map((c) => ({ ...c, GrantedAt: c.GrantedAt.toISOString(), RevokedAt: iso(c.RevokedAt) })),
    consentGrants: consentGrants.map((g) => ({
      id: g.Id,
      grantedToUserId: g.GrantedToUserId,
      familyId: g.FamilyId,
      travelGroupId: g.TravelGroupId,
      scopes: g.consent_grant_scopes.map((x) => x.Scope),
      grantedAt: g.GrantedAt.toISOString(),
      expiresAt: iso(g.ExpiresAt),
      revokedAt: iso(g.RevokedAt),
      isActive: g.IsActive,
    })),
    familyMemberships: memberships.map((m) => ({ ...m, JoinedAt: m.JoinedAt.toISOString() })),
    recentLocations: locations.map((l) => ({ ...l, CapturedAt: l.CapturedAt.toISOString() })),
    sosEvents: sos.map((s) => ({
      Id: s.Id,
      Status: s.Status,
      TriggeredAt: s.TriggeredAt.toISOString(),
      AcknowledgedAt: iso(s.AcknowledgedAt),
      ClosedAt: iso(s.ClosedAt),
      latitude: s.location_events?.Latitude ?? null,
      longitude: s.location_events?.Longitude ?? null,
    })),
    medications,
    tasks,
    taskCompletions,
    extraTimeRequests: extraTime,
    appUsage: usage,
    deviceStatus,
    // Politica do dispositivo e "apps instalados" (a lista que o aparelho reporta vira regras de app).
    parentalPolicy: policy ? { ...policy, app_rules: undefined, app_block_schedules: undefined, sleep_schedules: undefined } : null,
    installedApps: policy?.app_rules.filter((r) => !r.AppPackageName.startsWith("__wardyou.")).map((r) => ({
      packageName: r.AppPackageName,
      displayName: r.AppDisplayName,
      category: r.AppCategory,
      isBlocked: r.IsBlocked,
      dailyLimitMinutes: r.DailyLimitMinutes,
      isWhitelisted: r.IsWhitelisted,
    })) ?? [],
    blockSchedules: policy?.app_block_schedules ?? [],
    sleepSchedule: policy?.sleep_schedules ?? null,
    zones,
    zoneMemberships: zoneMemberships.map((z) => z.ZoneId),
    trips: {
      participated: tripMemberships.map((t) => ({
        tripId: t.TravelGroupId,
        name: t.travel_groups?.Name ?? null,
        joinedAt: t.JoinedAt.toISOString(),
        leftAt: iso(t.LeftAt),
        shareLiveLocation: t.ShareLiveLocation,
        shareBatteryStatus: t.ShareBatteryStatus,
        receiveSosAlerts: t.ReceiveSosAlerts,
      })),
      created: ownedTrips,
    },
    auditActions,
    accessedByOthers,
  };
}

/** Revoke every active consent where the user is the subject (user + family level). */
/**
 * Registros que NAO sao permissoes: provam um fato (aceitou os Termos, declarou
 * o ano, viu a divulgacao antes da permissao, o responsavel consentiu pela
 * crianca). "Revogar todos os consentimentos" desliga permissoes; apagar a prova
 * nao revoga nada e tira do controlador a evidencia que a LGPD exige dele.
 * Sair dos Termos e excluir a conta, que tem fluxo proprio.
 */
export const NOT_REVOCABLE_IN_BULK = [
  CONSENT_TYPE.TermsAndPrivacy,
  CONSENT_TYPE.AgeDeclaration,
  CONSENT_TYPE.PermissionDisclosure,
  CONSENT_TYPE.ParentalConsent,
];

// FIXED 2026-12-22 (achado no QA): este botao apagava TUDO, sem as regras que o
// revoke de um tipo so aplica. Medido no QA: a crianca recebia 403
// CHILD_CANNOT_REVOKE ao revogar a localizacao, mas "Revogar tudo" passava e
// derrubava o LocationSharing e o ParentalConsent que o RESPONSAVEL concedeu --
// o responsavel parava de ver onde a crianca estava. Para crianca, o que o
// responsavel concedeu (family_consents) e a propria localizacao ficam (D11).
export async function revokeAllConsents(userId: string) {
  const now = new Date();
  const child = await isChildAnywhere(userId);
  const keepUser = child ? [...NOT_REVOCABLE_IN_BULK, CONSENT_TYPE.LocationSharing] : NOT_REVOCABLE_IN_BULK;
  const [u, f] = await Promise.all([
    prisma.user_consents.updateMany({
      where: { UserId: userId, IsActive: true, Type: { notIn: keepUser } },
      data: { IsActive: false, RevokedAt: now },
    }),
    child
      ? Promise.resolve({ count: 0 })
      : prisma.family_consents.updateMany({
          where: { UserId: userId, IsActive: true, Type: { notIn: NOT_REVOCABLE_IN_BULK } },
          data: { IsActive: false, RevokedAt: now },
        }),
  ]);
  await writeAudit({ actorUserId: userId, action: "AllConsentsRevoked", sourceType: "Privacy", targetUserId: userId, metadata: { userConsents: u.count, familyConsents: f.count } });
  return { revokedUserConsents: u.count, revokedFamilyConsents: f.count };
}

export { STATUS_DISABLED };
