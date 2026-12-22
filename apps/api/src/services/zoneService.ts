import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { ROLE } from "./familyService.js";
import { emitToFamily } from "../realtime.js";
import { canShareWithFamily } from "./consentService.js";
import { pushToUsers } from "./pushService.js";
import { nextInside, zoneAlertSpec } from "../lib/zoneRules.js";
import { word } from "../lib/pushMessages.js";

const MANAGEMENT_ROLES = new Set<number>([ROLE.admin, ROLE.guardian]);
const STATUS_ACTIVE = 1;
/** Quem recebe o push de chegada/saida: os adultos da familia. Crianca e idoso
 *  nao recebem aviso do movimento dos outros (o realtime continua indo para a
 *  sala da familia inteira, so atualiza o mapa de quem esta com o app aberto). */
const ZONE_ALERT_ROLES = [ROLE.admin, ROLE.guardian, ROLE.member];
/** Mesmo aviso (zona, pessoa, sentido) no maximo uma vez neste prazo. Segunda
 *  trava contra rajada alem da histerese; estado por processo (replica unica). */
const ZONE_ALERT_COOLDOWN_MS = 10 * 60_000;
const lastZoneAlert = new Map<string, number>();

export interface UpsertZoneInput {
  familyId: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  notifyOnEntry: boolean;
  notifyOnExit: boolean;
  memberUserIds?: string[];
}

interface ZoneRow {
  Id: string;
  FamilyId: string;
  Name: string;
  Latitude: number;
  Longitude: number;
  RadiusMeters: number;
  NotifyOnEntry: boolean;
  NotifyOnExit: boolean;
  IsActive: boolean;
  CreatedAt: Date;
}

function mapZone(z: ZoneRow, memberUserIds: string[]) {
  return {
    id: z.Id,
    familyId: z.FamilyId,
    name: z.Name,
    latitude: z.Latitude,
    longitude: z.Longitude,
    radiusMeters: z.RadiusMeters,
    notifyOnEntry: z.NotifyOnEntry,
    notifyOnExit: z.NotifyOnExit,
    isActive: z.IsActive,
    createdAt: z.CreatedAt.toISOString(),
    memberUserIds,
  };
}

function validate(input: UpsertZoneInput) {
  if (!input.name?.trim()) throw new AppError("ZoneNameRequired", "Informe um nome para a zona.", 400);
  if (input.radiusMeters < 50 || input.radiusMeters > 20000) {
    throw new AppError("ZoneRadiusInvalid", "O raio deve ficar entre 50 e 20000 metros.", 400);
  }
}

async function requireMembership(familyId: string, userId: string, management: boolean) {
  const m = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: userId, Status: STATUS_ACTIVE },
  });
  if (!m) throw new AppError("NotFamilyMember", "Você não pertence a esta família.", 403);
  if (management && !MANAGEMENT_ROLES.has(m.Role)) {
    throw new AppError("InsufficientRole", "Apenas administradores ou responsáveis podem gerenciar zonas.", 403);
  }
  return m;
}

export async function getZones(userId: string, familyId: string) {
  await requireMembership(familyId, userId, false);
  const zones = await prisma.safety_zones.findMany({
    where: { FamilyId: familyId, IsActive: true },
    orderBy: { Name: "asc" },
  });
  const zoneIds = zones.map((z) => z.Id);
  const members =
    zoneIds.length === 0
      ? []
      : await prisma.safety_zone_members.findMany({ where: { ZoneId: { in: zoneIds } } });
  return zones.map((z) => mapZone(z, members.filter((m) => m.ZoneId === z.Id).map((m) => m.UserId)));
}

async function setMembers(zoneId: string, memberUserIds?: string[]) {
  if (!memberUserIds || memberUserIds.length === 0) return;
  const unique = [...new Set(memberUserIds)];
  await prisma.safety_zone_members.createMany({
    data: unique.map((userId) => ({ Id: randomUUID(), ZoneId: zoneId, UserId: userId })),
    skipDuplicates: true,
  });
}

/**
 * Avisa os aparelhos da familia que as zonas mudaram, para cada um REGISTRAR as
 * cercas do Geofencing API (alertas de zona sem o FGS 24 h). Dois canais: o
 * realtime (app aberto: refaz a consulta) e um push silencioso (app fechado:
 * a tarefa headless "zones-sync" busca as zonas e re-registra). Sem o segundo,
 * o aparelho da crianca so aprenderia a zona nova na proxima vez que o app
 * fosse aberto. Melhor esforco: nunca derruba o CRUD da zona.
 */
async function notifyZonesChanged(familyId: string, actorUserId: string) {
  try {
    emitToFamily(familyId, "ZonesChanged", { familyId });
    const members = await prisma.family_members.findMany({
      where: { FamilyId: familyId, Status: STATUS_ACTIVE, UserId: { not: null } },
      select: { UserId: true },
    });
    const recipients = members.map((m) => m.UserId!).filter((id) => id !== actorUserId);
    if (recipients.length === 0) return;
    void pushToUsers(recipients, { title: "", body: "", dataOnly: true, data: { type: "zones-sync", familyId } });
  } catch (err) {
    console.error("[zones] falha ao avisar mudanca de zonas", err instanceof Error ? err.message : err);
  }
}

export async function createZone(userId: string, input: UpsertZoneInput) {
  await requireMembership(input.familyId, userId, true);
  validate(input);
  const zone = await prisma.safety_zones.create({
    data: {
      Id: randomUUID(),
      FamilyId: input.familyId,
      Name: input.name.trim(),
      Latitude: input.latitude,
      Longitude: input.longitude,
      RadiusMeters: input.radiusMeters,
      NotifyOnEntry: input.notifyOnEntry,
      NotifyOnExit: input.notifyOnExit,
      IsActive: true,
      CreatedByUserId: userId,
      CreatedAt: new Date(),
    },
  });
  await setMembers(zone.Id, input.memberUserIds);
  void notifyZonesChanged(input.familyId, userId);
  return mapZone(zone, [...new Set(input.memberUserIds ?? [])]);
}

export async function updateZone(userId: string, zoneId: string, input: UpsertZoneInput) {
  validate(input);
  const zone = await prisma.safety_zones.findFirst({ where: { Id: zoneId } });
  if (!zone) throw new AppError("ZoneNotFound", "Zona não encontrada.", 404);
  await requireMembership(zone.FamilyId, userId, true);

  const updated = await prisma.safety_zones.update({
    where: { Id: zoneId },
    data: {
      Name: input.name.trim(),
      Latitude: input.latitude,
      Longitude: input.longitude,
      RadiusMeters: input.radiusMeters,
      NotifyOnEntry: input.notifyOnEntry,
      NotifyOnExit: input.notifyOnExit,
      UpdatedAt: new Date(),
    },
  });
  // The area changed, not the people: the old inside/outside no longer means
  // anything. Without this, moving "School" told the family everyone had left it.
  // The next position of each member is the new baseline.
  if (
    zone.Latitude !== input.latitude ||
    zone.Longitude !== input.longitude ||
    zone.RadiusMeters !== input.radiusMeters
  ) {
    await prisma.safety_zone_occupancies.deleteMany({ where: { ZoneId: zoneId } });
  }
  // Replace member restrictions.
  await prisma.safety_zone_members.deleteMany({ where: { ZoneId: zoneId } });
  await setMembers(zoneId, input.memberUserIds);
  void notifyZonesChanged(zone.FamilyId, userId);
  return mapZone(updated, [...new Set(input.memberUserIds ?? [])]);
}

export async function deleteZone(userId: string, zoneId: string) {
  const zone = await prisma.safety_zones.findFirst({ where: { Id: zoneId } });
  if (!zone) throw new AppError("ZoneNotFound", "Zona não encontrada.", 404);
  await requireMembership(zone.FamilyId, userId, true);
  await prisma.safety_zones.update({ where: { Id: zoneId }, data: { IsActive: false, UpdatedAt: new Date() } });
  void notifyZonesChanged(zone.FamilyId, userId);
}

function toRad(deg: number) {
  return (deg * Math.PI) / 180;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Update each applicable zone's occupancy for the user and return the entry/exit
 * transitions detected. Member-scoped zones apply only to their listed members;
 * member-less zones apply to everyone. Realtime/push notification of transitions
 * arrives with the push phase — here we keep occupancy state consistent.
 */
export async function evaluateLocation(userId: string, latitude: number, longitude: number) {
  const memberships = await prisma.family_members.findMany({
    where: { UserId: userId, Status: STATUS_ACTIVE },
    select: { FamilyId: true },
  });
  const familyIds = [...new Set(memberships.map((m) => m.FamilyId))];
  if (familyIds.length === 0) return [];

  const zones = await prisma.safety_zones.findMany({
    where: { FamilyId: { in: familyIds }, IsActive: true },
  });
  if (zones.length === 0) return [];

  const zoneIds = zones.map((z) => z.Id);
  const restrictions = new Map<string, Set<string>>();
  for (const m of await prisma.safety_zone_members.findMany({ where: { ZoneId: { in: zoneIds } } })) {
    if (!restrictions.has(m.ZoneId)) restrictions.set(m.ZoneId, new Set());
    restrictions.get(m.ZoneId)!.add(m.UserId);
  }

  const transitions: { zoneId: string; zoneName: string; entered: boolean }[] = [];
  const now = new Date();
  for (const zone of zones) {
    const allowed = restrictions.get(zone.Id);
    if (allowed && !allowed.has(userId)) continue;

    const distance = haversineMeters(latitude, longitude, zone.Latitude, zone.Longitude);
    const occupancy = await prisma.safety_zone_occupancies.findFirst({
      where: { ZoneId: zone.Id, UserId: userId },
    });
    const isInside = nextInside(occupancy ? occupancy.IsInside : null, distance, zone.RadiusMeters);

    if (!occupancy) {
      await prisma.safety_zone_occupancies.create({
        data: { Id: randomUUID(), ZoneId: zone.Id, UserId: userId, IsInside: isInside, UpdatedAt: now },
      });
      continue; // baseline only
    }
    if (occupancy.IsInside === isInside) continue;

    await prisma.safety_zone_occupancies.update({
      where: { Id: occupancy.Id },
      data: { IsInside: isInside, UpdatedAt: now },
    });
    if ((isInside && zone.NotifyOnEntry) || (!isInside && zone.NotifyOnExit)) {
      // `transitions` goes back only to the reporting device itself (the
      // subject of the location report) — always fine, self needs no consent
      // to see their own movement. The `emitToFamily` broadcast below is the
      // one that reaches every OTHER member's socket, and entering/leaving a
      // named place ("Escola", "Casa") is location data same as a lat/lng —
      // it must respect the same LocationSharing gate as GET /families/map
      // and getFamilyDevices (consentService.hasActiveUserConsent /
      // hasActiveFamilyConsent). Before this check the event went out to the
      // whole family room unconditionally, regardless of consent.
      transitions.push({ zoneId: zone.Id, zoneName: zone.Name, entered: isInside });
      const canShare = await canShareWithFamily(zone.FamilyId, userId, "LocationSharing");
      if (canShare) {
        emitToFamily(zone.FamilyId, "ZoneTransition", {
          zoneId: zone.Id,
          zoneName: zone.Name,
          familyId: zone.FamilyId,
          userId,
          entered: isInside,
        });
        // Sem push o aviso so chegava a quem estava com o app ABERTO -- e
        // "avise quando ela sair da escola" e justamente para o app fechado.
        void pushZoneTransition(zone.FamilyId, zone.Id, zone.Name, userId, isInside);
      }
    }
  }
  return transitions;
}

async function pushZoneTransition(familyId: string, zoneId: string, zoneName: string, userId: string, entered: boolean) {
  try {
    const key = `${zoneId}:${userId}:${entered ? 1 : 0}`;
    const now = Date.now();
    const last = lastZoneAlert.get(key);
    if (last !== undefined && now - last < ZONE_ALERT_COOLDOWN_MS) return;
    lastZoneAlert.set(key, now);
    const members = await prisma.family_members.findMany({
      where: { FamilyId: familyId, Status: STATUS_ACTIVE, Role: { in: ZONE_ALERT_ROLES }, UserId: { not: null } },
      select: { UserId: true },
    });
    const recipients = members.map((m) => m.UserId!).filter((id) => id !== userId);
    if (recipients.length === 0) return;
    const subject = await prisma.family_members.findFirst({
      where: { FamilyId: familyId, UserId: userId },
      select: { DisplayName: true, users: { select: { FullName: true } } },
    });
    const name = subject?.DisplayName?.trim() || subject?.users?.FullName?.trim() || word("someoneInFamily");
    pushToUsers(recipients, {
      ...zoneAlertSpec(name, zoneName, entered),
      data: { type: "zone", familyId, zoneId, userId, entered: entered ? "1" : "0" },
    });
  } catch (err) {
    console.error("[zones] falha ao avisar transicao", err instanceof Error ? err.message : err);
  }
}
