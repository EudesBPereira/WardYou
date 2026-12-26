import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { canShareWithFamily, canShareForRole } from "./consentService.js";
import { evaluateLocation } from "./zoneService.js";
import { writeAudit } from "./auditService.js";
import { latestLocationEvents } from "../lib/latestLocations.js";
import { mergeDeviceLocale } from "../lib/deviceLocale.js";
import { invalidateUserTimeZone } from "./timeZoneService.js";

const STATUS_ACTIVE = 1;
const LOCATION_SOURCE_FAMILY = 1;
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
const ALLOWED_PLATFORMS = ["Android", "iOS", "Windows", "MacCatalyst"];

interface DeviceRow {
  Id: string;
  UserId: string;
  DeviceName: string;
  Platform: string;
  IsActive: boolean;
  SharePreciseLocation: boolean;
  RegisteredAt: Date;
  LastSeenAt: Date | null;
}
interface LocRow {
  Latitude: number;
  Longitude: number;
  AccuracyMeters: number | null;
  BatteryLevel: number | null;
  IsCharging: boolean | null;
  CapturedAt: Date;
}

function round3(v: number, precise: boolean) {
  return precise ? v : Math.round(v * 1000) / 1000;
}
function isOnline(lastSeen: Date | null) {
  return !!lastSeen && Date.now() - lastSeen.getTime() <= ONLINE_WINDOW_MS;
}

function mapDevice(d: DeviceRow, loc: LocRow | undefined) {
  return {
    id: d.Id,
    userId: d.UserId,
    deviceName: d.DeviceName,
    platform: d.Platform,
    isActive: d.IsActive,
    sharePreciseLocation: d.SharePreciseLocation,
    registeredAt: d.RegisteredAt.toISOString(),
    lastSeenAt: d.LastSeenAt?.toISOString() ?? null,
    isOnline: isOnline(d.LastSeenAt),
    batteryLevel: loc?.BatteryLevel ?? null,
    isCharging: loc?.IsCharging ?? null,
    latitude: loc ? round3(loc.Latitude, d.SharePreciseLocation) : null,
    longitude: loc ? round3(loc.Longitude, d.SharePreciseLocation) : null,
    accuracyMeters: loc?.AccuracyMeters ?? null,
    locationCapturedAt: loc?.CapturedAt.toISOString() ?? null,
  };
}

async function latestByDevice(deviceIds: string[]): Promise<Map<string, LocRow>> {
  const map = new Map<string, LocRow>();
  if (deviceIds.length === 0) return map;
  const rows = await latestLocationEvents({ by: "DeviceId", ids: deviceIds, newestBy: "ReceivedAt" });
  for (const r of rows) if (r.DeviceId) map.set(r.DeviceId, r);
  return map;
}

function normalizePlatform(p: string): string {
  const match = ALLOWED_PLATFORMS.find((x) => x.toLowerCase() === p.trim().toLowerCase());
  if (!match) throw new AppError("ValidationError", "Plataforma inválida.");
  return match;
}

export async function getMyDevices(userId: string) {
  const devices = await prisma.devices.findMany({
    where: { UserId: userId },
    orderBy: [{ LastSeenAt: "desc" }],
  });
  const locs = await latestByDevice(devices.map((d) => d.Id));
  return devices.map((d) => mapDevice(d, locs.get(d.Id)));
}

export async function createDevice(userId: string, input: { deviceName: string; platform: string; sharePreciseLocation?: boolean }) {
  if (!input.deviceName?.trim()) throw new AppError("ValidationError", "O nome do dispositivo é obrigatório.");
  const now = new Date();
  const device = await prisma.devices.create({
    data: {
      Id: randomUUID(),
      UserId: userId,
      DeviceName: input.deviceName.trim().slice(0, 120),
      Platform: normalizePlatform(input.platform),
      SharePreciseLocation: input.sharePreciseLocation ?? true,
      RegisteredAt: now,
      LastSeenAt: now,
      IsActive: true,
    },
  });
  await writeAudit({ actorUserId: userId, action: "DeviceRegistered", sourceType: "Device", targetUserId: userId, deviceId: device.Id, metadata: { deviceName: device.DeviceName, platform: device.Platform } });
  return mapDevice(device, undefined);
}

async function ownedDevice(userId: string, deviceId: string) {
  const d = await prisma.devices.findFirst({ where: { Id: deviceId, UserId: userId } });
  if (!d) throw new AppError("DeviceNotOwned", "O dispositivo informado não pertence ao usuário.", 403);
  return d;
}

export async function updateDevice(userId: string, deviceId: string, input: { deviceName: string; sharePreciseLocation: boolean; isActive: boolean }) {
  const d = await ownedDevice(userId, deviceId);
  if (!input.deviceName?.trim()) throw new AppError("ValidationError", "O nome do dispositivo é obrigatório.");
  const updated = await prisma.devices.update({
    where: { Id: d.Id },
    data: {
      DeviceName: input.deviceName.trim().slice(0, 120),
      SharePreciseLocation: input.sharePreciseLocation,
      IsActive: input.isActive,
      LastSeenAt: new Date(),
    },
  });
  const loc = (await latestByDevice([d.Id])).get(d.Id);
  return mapDevice(updated, loc);
}

export async function deleteDevice(userId: string, deviceId: string) {
  const d = await ownedDevice(userId, deviceId);
  await prisma.devices.update({ where: { Id: d.Id }, data: { IsActive: false, LastSeenAt: new Date() } });
  await writeAudit({ actorUserId: userId, action: "DeviceRemoved", sourceType: "Device", targetUserId: userId, deviceId: d.Id });
}

export async function updatePushToken(
  userId: string,
  deviceId: string,
  pushToken: string,
  pushLanguage?: string,
  timeZone?: string,
) {
  const d = await ownedDevice(userId, deviceId);
  const token = pushToken.trim().slice(0, 500);
  // Um token FCM identifica a INSTALACAO, nao a conta. Se o aparelho trocou de
  // conta, a linha da conta antiga continuaria com o mesmo token e os pushes
  // dela (inclusive SOS) chegariam no aparelho errado. O token passa a
  // pertencer so a este device.
  await releasePushToken(token, d.Id);
  // Idioma + fuso do aparelho vivem juntos em PushLanguage (lib/deviceLocale.ts;
  // sem coluna nova). So grava quando mudou; fuso invalido e ignorado.
  const locale = mergeDeviceLocale(d.PushLanguage, { language: pushLanguage ?? undefined, timeZone });
  await prisma.devices.update({
    where: { Id: d.Id },
    data: {
      PushToken: token,
      ...(locale !== null ? { PushLanguage: locale } : {}),
      LastSeenAt: new Date(),
    },
  });
  if (locale !== null) invalidateUserTimeZone(userId);
}

/** Idioma e fuso do aparelho, sem depender de token de push (ver routes/devices.ts). */
export async function updateDeviceLocale(userId: string, deviceId: string, language?: string, timeZone?: string) {
  const d = await ownedDevice(userId, deviceId);
  const locale = mergeDeviceLocale(d.PushLanguage, { language, timeZone });
  await prisma.devices.update({
    where: { Id: d.Id },
    data: { ...(locale !== null ? { PushLanguage: locale } : {}), LastSeenAt: new Date() },
  });
  if (locale !== null) invalidateUserTimeZone(userId);
}

/** Desassocia `pushToken` de qualquer device que nao seja `exceptDeviceId`. */
export async function releasePushToken(pushToken: string, exceptDeviceId?: string): Promise<number> {
  if (!pushToken) return 0;
  const r = await prisma.devices.updateMany({
    where: { PushToken: pushToken, ...(exceptDeviceId ? { Id: { not: exceptDeviceId } } : {}) },
    data: { PushToken: null },
  });
  return r.count;
}

/** Logout: o device deixa de receber push desta conta. Nao falha se nao existir. */
export async function clearDevicePushToken(userId: string, deviceId: string): Promise<void> {
  await prisma.devices.updateMany({ where: { Id: deviceId, UserId: userId }, data: { PushToken: null } });
}

export async function addDeviceLocation(
  userId: string,
  deviceId: string,
  input: { latitude: number; longitude: number; accuracyMeters?: number; batteryLevel?: number; isCharging?: boolean },
) {
  const d = await ownedDevice(userId, deviceId);
  if (input.latitude < -90 || input.latitude > 90 || input.longitude < -180 || input.longitude > 180) {
    throw new AppError("ValidationError", "As coordenadas informadas são inválidas.");
  }
  if (input.batteryLevel !== undefined && (input.batteryLevel < 0 || input.batteryLevel > 100)) {
    throw new AppError("ValidationError", "O nível de bateria deve estar entre 0 e 100.");
  }
  const now = new Date();
  const event = await prisma.location_events.create({
    data: {
      Id: randomUUID(),
      UserId: userId,
      DeviceId: d.Id,
      Latitude: input.latitude,
      Longitude: input.longitude,
      AccuracyMeters: input.accuracyMeters ?? null,
      BatteryLevel: input.batteryLevel ?? null,
      IsCharging: input.isCharging ?? null,
      SourceType: LOCATION_SOURCE_FAMILY,
      CapturedAt: now,
      ReceivedAt: now,
    },
  });
  await prisma.devices.update({ where: { Id: d.Id }, data: { LastSeenAt: now, IsActive: true } });
  try { await evaluateLocation(userId, input.latitude, input.longitude); } catch { /* best-effort */ }
  return {
    deviceId: d.Id,
    latitude: round3(event.Latitude, d.SharePreciseLocation),
    longitude: round3(event.Longitude, d.SharePreciseLocation),
    accuracyMeters: event.AccuracyMeters,
    batteryLevel: event.BatteryLevel,
    capturedAt: event.CapturedAt.toISOString(),
  };
}

export async function getLocationHistory(userId: string, deviceId: string) {
  const device = await prisma.devices.findFirst({ where: { Id: deviceId } });
  if (!device) throw new AppError("DeviceNotFound", "Dispositivo não encontrado.", 404);
  if (device.UserId !== userId) {
    // Viewable only with an active family LocationSharing consent in a shared family.
    // Os DOIS lados precisam ser membros ATIVOS (pendente nao conta).
    const mine = await prisma.family_members.findMany({ where: { UserId: userId, Status: STATUS_ACTIVE }, select: { FamilyId: true } });
    const theirs = await prisma.family_members.findMany({ where: { UserId: device.UserId, Status: STATUS_ACTIVE }, select: { FamilyId: true } });
    const shared = mine.map((m) => m.FamilyId).filter((f) => theirs.some((t) => t.FamilyId === f));
    let allowed = false;
    for (const fid of shared) if (await canShareWithFamily(fid, device.UserId, "LocationSharing")) { allowed = true; break; }
    if (!allowed) throw new AppError("ConsentRequired", "O compartilhamento de localização não está ativo para este dispositivo.", 403);
  }
  const events = await prisma.location_events.findMany({
    where: { DeviceId: deviceId },
    orderBy: { ReceivedAt: "desc" },
    take: 100,
  });
  return events.map((e) => ({
    deviceId,
    latitude: round3(e.Latitude, device.SharePreciseLocation),
    longitude: round3(e.Longitude, device.SharePreciseLocation),
    accuracyMeters: e.AccuracyMeters,
    batteryLevel: e.BatteryLevel,
    isCharging: e.IsCharging,
    capturedAt: e.CapturedAt.toISOString(),
    receivedAt: e.ReceivedAt.toISOString(),
  }));
}

/** Devices of every member in the family, location/battery gated by family consent. */
export async function getFamilyDevices(userId: string, familyId: string) {
  // Somente membros ATIVOS: o visualizador pendente/removido nao lista aparelhos
  // nem posicoes, e quem ainda nao foi aprovado nao tem aparelho exposto.
  const familyMembers = await prisma.family_members.findMany({
    where: { FamilyId: familyId, Status: STATUS_ACTIVE },
    select: { UserId: true, DisplayName: true, Role: true },
  });
  const memberUserIds = familyMembers.map((m) => m.UserId).filter((id): id is string => !!id);
  if (!memberUserIds.includes(userId)) {
    throw new AppError("FamilyNotFound", "A família informada não foi encontrada para o usuário autenticado.", 404);
  }
  // Nickname (DisplayName) per member of THIS family, same precedence as
  // mapMember/getFamilyMap — a device list is still a place a name gets shown.
  const nicknameByUserId = new Map(familyMembers.map((m) => [m.UserId, m.DisplayName]));
  const roleByUserId = new Map(familyMembers.map((m) => [m.UserId, m.Role]));
  const devices = await prisma.devices.findMany({
    where: { UserId: { in: memberUserIds }, IsActive: true },
    include: { users: { select: { Id: true, FullName: true } } },
  });
  const locs = await latestByDevice(devices.map((d) => d.Id));
  const result = [];
  for (const d of devices) {
    const isSelf = d.UserId === userId;
    // Consistent with the family map (consentService.decideShareWithFamily): self,
    // or the member's own consent; a parental/family consent only counts for a child.
    const role = roleByUserId.get(d.UserId) ?? null;
    const canViewLocation = isSelf || (await canShareForRole(familyId, d.UserId, role, "LocationSharing"));
    // Bateria segue o portao da localizacao (igual a locationService/redactLocationLabels):
    // o consentimento "BatteryStatus" nao tem toggle no app, entao adulto nunca o daria e
    // a crianca so ganhava bateria se o responsavel concedesse um tipo que a tela nao oferece.
    const canViewBattery = canViewLocation;
    const loc = locs.get(d.Id);
    result.push({
      deviceId: d.Id,
      userId: d.UserId,
      userName: nicknameByUserId.get(d.UserId)?.trim() || d.users?.FullName || "Membro",
      deviceName: d.DeviceName,
      platform: d.Platform,
      isOnline: isOnline(d.LastSeenAt),
      lastSeenAt: d.LastSeenAt?.toISOString() ?? null,
      batteryLevel: canViewBattery ? loc?.BatteryLevel ?? null : null,
      isCharging: canViewBattery ? loc?.IsCharging ?? null : null,
      latitude: canViewLocation && loc ? round3(loc.Latitude, d.SharePreciseLocation) : null,
      longitude: canViewLocation && loc ? round3(loc.Longitude, d.SharePreciseLocation) : null,
      accuracyMeters: canViewLocation ? loc?.AccuracyMeters ?? null : null,
      locationCapturedAt: canViewLocation ? loc?.CapturedAt.toISOString() ?? null : null,
      canViewLocation,
    });
  }
  return result.sort((a, b) => a.userName.localeCompare(b.userName));
}
