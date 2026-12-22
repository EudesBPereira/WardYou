import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { STATUS, ROLE, mapMember, presence } from "./familyService.js";
import { canShareForRole, canShareForRoles } from "./consentService.js";
import { evaluateLocation } from "./zoneService.js";
import { emitToFamily } from "../realtime.js";
import { fillSosWithoutPosition } from "../routes/sos.js";
import { latestLocationEvents } from "../lib/latestLocations.js";

// LocationSourceType.Family (legacy domain enum) — a routine presence ping.
const LOCATION_SOURCE_FAMILY = 1;

/** Throttle do aviso de posicao nova por usuario. O aparelho reporta a cada
 *  ~30s (e a cada 10s em viagem ao vivo); avisar toda vez inundaria o socket
 *  de quem esta com o mapa aberto sem ganho perceptivel. */
const LOCATION_NOTIFY_EVERY_MS = 15_000;
const ultimoAviso = new Map<string, number>();

export interface RecordLocationInput {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  batteryLevel?: number;
  isCharging?: boolean;
  deviceId?: string;
  familyId?: string;
  /** Reverse-geocoded place label from the device (see route schema). */
  locationLabel?: string;
  /** When the phone measured it. Without GPS signal Android hands back an old
   *  reading, and it was stored (and shown to the family) as if it were now. */
  capturedAt?: string;
}

const CAPTURED_MAX_AGE_MS = 24 * 60 * 60_000;

/** The device clock is only trusted within the last 24 h; otherwise, now. */
export function resolveCapturedAt(at: string | undefined, now: Date): Date {
  const ms = at ? Date.parse(at) : NaN;
  return ms <= now.getTime() && now.getTime() - ms <= CAPTURED_MAX_AGE_MS ? new Date(ms) : now;
}

function validate(input: RecordLocationInput) {
  if (input.latitude < -90 || input.latitude > 90 || input.longitude < -180 || input.longitude > 180) {
    throw new AppError("ValidationError", "As coordenadas informadas são inválidas.");
  }
  if (input.batteryLevel !== undefined && (input.batteryLevel < 0 || input.batteryLevel > 100)) {
    throw new AppError("ValidationError", "O nível de bateria deve estar entre 0 e 100.");
  }
}

/**
 * Record the caller's current position and refresh their presence on every
 * active family membership, so the family map/list reflects the new fix even
 * before location_events are joined. A `deviceId`, when supplied, must belong
 * to the caller.
 */
export async function recordLocation(userId: string, input: RecordLocationInput) {
  validate(input);
  const now = new Date();

  let deviceId: string | null = null;
  if (input.deviceId) {
    const device = await prisma.devices.findFirst({
      where: { Id: input.deviceId, UserId: userId },
      select: { Id: true },
    });
    if (!device) throw new AppError("DeviceNotOwned", "O dispositivo informado não pertence ao usuário.", 403);
    deviceId = device.Id;
  }

  const event = await prisma.location_events.create({
    data: {
      Id: randomUUID(),
      UserId: userId,
      DeviceId: deviceId,
      Latitude: input.latitude,
      Longitude: input.longitude,
      AccuracyMeters: input.accuracyMeters ?? null,
      BatteryLevel: input.batteryLevel ?? null,
      IsCharging: input.isCharging ?? null,
      SourceType: LOCATION_SOURCE_FAMILY,
      FamilyId: input.familyId ?? null,
      CapturedAt: resolveCapturedAt(input.capturedAt, now),
      ReceivedAt: now,
    },
  });
  await fillSosWithoutPosition(userId, event.Id, event.CapturedAt).catch((err) =>
    console.error("[sos] falha ao anexar a posicao ao SOS aberto", err),
  );

  await prisma.family_members.updateMany({
    where: { UserId: userId, Status: { not: STATUS.disabled } },
    data: {
      LastSeenAt: now,
      ...(input.batteryLevel !== undefined ? { BatteryLevel: input.batteryLevel } : {}),
      ...(input.locationLabel ? { LastLocationLabel: input.locationLabel.slice(0, 120) } : {}),
    },
  });

  if (deviceId) {
    await prisma.devices.update({ where: { Id: deviceId }, data: { LastSeenAt: now, IsActive: true } });
  }

  // Geofencing: update safety-zone occupancy and surface any entry/exit
  // transitions. Must never block a location update.
  let zoneTransitions: { zoneId: string; zoneName: string; entered: boolean }[] = [];
  try {
    zoneTransitions = await evaluateLocation(userId, input.latitude, input.longitude);
  } catch {
    /* geofence evaluation is best-effort */
  }

  // Avisa a familia que ha posicao nova.
  //
  // Sem isto o mapa do responsavel exibia o rotulo "Ao vivo" e NAO atualizava:
  // so transicao de zona e SOS invalidavam `["family","map"]`, entao um ping de
  // rotina (alguem simplesmente andando) nao chegava a quem ja estava com a
  // tela aberta. Confirmado no QA em 2026-09-11: crianca com consentimento
  // ativo e location_events entrando a cada ~30s aparecia como "Localizacao
  // oculta" no aparelho do pai, porque nada refazia a consulta apos a montagem.
  //
  // Passa pelo MESMO gate de consentimento do `getFamilyMap` e do
  // `ZoneTransition`: quem nao consentiu compartilhar localizacao nao tem a
  // propria movimentacao anunciada para a familia.
  try {
    const agora = Date.now();
    const anterior = ultimoAviso.get(userId) ?? 0;
    if (agora - anterior >= LOCATION_NOTIFY_EVERY_MS) {
      const familias = await prisma.family_members.findMany({
        where: { UserId: userId, Status: STATUS.active },
        select: { FamilyId: true, Role: true },
      });
      for (const f of familias) {
        // Adulto: so o proprio consentimento vale; crianca: proprio OU parental (D4).
        const podeCompartilhar = await canShareForRole(f.FamilyId, userId, f.Role, "LocationSharing");
        if (podeCompartilhar) {
          emitToFamily(f.FamilyId, "LocationUpdated", { familyId: f.FamilyId, userId });
        }
      }
      ultimoAviso.set(userId, agora);
    }
  } catch {
    /* melhor esforco: avisar nunca pode derrubar o registro da posicao */
  }

  return {
    id: event.Id,
    zoneTransitions,
    latitude: event.Latitude,
    longitude: event.Longitude,
    accuracyMeters: event.AccuracyMeters,
    capturedAt: event.CapturedAt.toISOString(),
  };
}

interface LatestLocation {
  Latitude: number;
  Longitude: number;
  AccuracyMeters: number | null;
  CapturedAt: Date;
}

/** Latest known location per user, by when the phone measured it: an old reading
 *  that arrives late must not replace a newer one. */
async function latestLocationsByUser(userIds: string[]): Promise<Map<string, LatestLocation>> {
  const map = new Map<string, LatestLocation>();
  if (userIds.length === 0) return map;
  const events = await latestLocationEvents({ by: "UserId", ids: userIds, newestBy: "CapturedAt" });
  for (const e of events) map.set(e.UserId, e);
  return map;
}

/**
 * Members across the caller's active families with their last known location.
 *
 * Location is shown when the viewer is the member themselves, or the member
 * has an active LocationSharing consent. Adulto: SO o consentimento do proprio
 * titular (user-level) vale — consentimento familiar de terceiro e ignorado e a
 * revogacao dele vence (D4). Crianca: proprio OU parental (family_consents).
 * See consentService.decideShareWithFamily. The `canViewLocation` flag travels on the wire so the UI can explain a hidden pin.
 */
export async function getFamilyMap(userId: string) {
  // Visualizador precisa ser membro ATIVO. Antes, bastava estar PENDENTE: quem
  // tivesse o codigo de convite da familia (permanente, 8 caracteres, circula em
  // WhatsApp) entrava como pendente e via o mapa inteiro sem aprovacao de ninguem.
  const myMemberships = await prisma.family_members.findMany({
    where: { UserId: userId, Status: STATUS.active },
    select: { FamilyId: true },
  });
  const familyIds = [...new Set(myMemberships.map((m) => m.FamilyId))];
  if (familyIds.length === 0) return [];

  const members = await prisma.family_members.findMany({
    where: { FamilyId: { in: familyIds }, Status: { not: STATUS.disabled } },
    orderBy: { JoinedAt: "asc" },
    include: { users: { select: { FullName: true, AvatarUrl: true } } },
  });

  const userIds = [...new Set(members.map((m) => m.UserId).filter((id): id is string => !!id))];
  const [latestByUser, shareable] = await Promise.all([
    latestLocationsByUser(userIds),
    canShareForRoles(
      members
        .filter((m) => m.UserId && m.UserId !== userId && m.Status === STATUS.active)
        .map((m) => ({ familyId: m.FamilyId, userId: m.UserId!, role: m.Role })),
      "LocationSharing",
    ),
  ]);

  return members.map((m) => {
      const base = mapMember(m);
      const loc = m.UserId ? latestByUser.get(m.UserId) : undefined;
      // Membro ainda PENDENTE nao consentiu com nada: nao tem posicao exposta
      // (o proprio usuario continua vendo a sua).
      const canViewLocation =
        !!m.UserId &&
        (m.UserId === userId ||
          (m.Status === STATUS.active && shareable.get(`${m.FamilyId}:${m.UserId}`) === true));
      const show = canViewLocation && loc;
      return {
        ...base,
        // O rotulo ("Rua X, Bairro") e localizacao: segue o mesmo portao.
        lastLocationLabel: canViewLocation ? base.lastLocationLabel : null,
        // Bateria tambem (ver redactLocationLabels): o toggle proprio dela nunca
        // controlou nada. Status recalculado para "alerta" nao vazar bateria baixa.
        batteryLevel: canViewLocation ? base.batteryLevel : null,
        status: canViewLocation ? base.status : presence(m.LastSeenAt, null),
        latitude: show ? loc!.Latitude : null,
        longitude: show ? loc!.Longitude : null,
        accuracyMeters: show ? loc!.AccuracyMeters : null,
        locationCapturedAt: show ? loc!.CapturedAt.toISOString() : null,
        canViewLocation,
      };
    });
}

/**
 * Aplica o portao de consentimento ao rotulo de ultimo lugar ("Rua X, Bairro")
 * nas listas de membros que NAO passam por getFamilyMap (GET /families/members e
 * GET /families/:id). O rotulo e localizacao em texto: sem este filtro, quem
 * revogou o compartilhamento seguia com o endereco visivel na lista.
 */
export async function redactLocationLabels<
  T extends {
    userId: string | null;
    familyId: string;
    lastLocationLabel: string | null;
    role: string;
    batteryLevel?: number | null;
    status?: string;
    lastSeenAt?: string | null;
  },
>(
  viewerId: string,
  members: T[],
): Promise<T[]> {
  const hidden = (m: T) => (!m.lastLocationLabel && m.batteryLevel == null) || !m.userId || m.userId === viewerId;
  const shareable = await canShareForRoles(
    members
      .filter((m) => !hidden(m))
      .map((m) => ({ familyId: m.familyId, userId: m.userId!, role: ROLE[m.role as keyof typeof ROLE] ?? null })),
    "LocationSharing",
  );
  const out: T[] = [];
  for (const m of members) {
    // Nada de localizacao nem bateria a esconder, ou e o proprio: passa.
    if (hidden(m)) {
      out.push(m);
      continue;
    }
    const can = shareable.get(`${m.familyId}:${m.userId}`) === true;
    // Bateria segue o portao da localizacao (2026-12-06): havia um consentimento
    // "Nivel de bateria" na tela que NAO controlava nada -- a bateria saia para a
    // familia com ele desligado. Sem posicao, sem bateria; e o status "alert"
    // (bateria baixa) volta a ser so online/offline para nao vazar o nivel.
    out.push(
      can
        ? m
        : {
            ...m,
            lastLocationLabel: null,
            ...(m.batteryLevel !== undefined ? { batteryLevel: null } : {}),
            ...(m.status === "alert"
              ? { status: presence(m.lastSeenAt ? new Date(m.lastSeenAt) : null, null) }
              : {}),
          },
    );
  }
  return out;
}
