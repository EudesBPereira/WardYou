import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { emitToFamily, emitToUser, emitToUsers } from "../realtime.js";
import { AUDIT_ACTION, writeAudit } from "../services/auditService.js";
import { pushToUsers } from "../services/pushService.js";
import { word } from "../lib/pushMessages.js";
import { MANAGEMENT_ROLES, DEPENDENT_ROLES, whoReceivesFamilySos } from "../services/consentService.js";
import { withKeyedLock } from "../lib/keyedLock.js";
import { env } from "../env.js";
import { isRevokedUser } from "../lib/revokedUsers.js";
import { antifurtoLocations, antifurtoTokenIssues, antifurtoTriggers } from "../lib/rateLimit.js";
import { signAntifurtoToken, verifyAntifurtoToken } from "../lib/antifurtoToken.js";

const MEMBER_ACTIVE = 1; // FamilyMemberStatus.Active

const SOS_ACTIVE = 1; // SosStatus.Active
const SOS_ACKNOWLEDGED = 2;
const SOS_CLOSED = 3;
// SOS_EXPIRED (4) has no counterpart in the legacy .NET enum — it's a new
// terminal state (see expireOverdueSos below) for an SOS nobody acknowledged
// in time. Kept distinct from SOS_CLOSED (3) so audit/UI can always tell a
// human resolution (ClosedByUserId set) apart from an abandoned alert that
// auto-closed itself (ClosedByUserId stays null).
const SOS_EXPIRED = 4;
const LOCATION_SOURCE_SOS = 3; // LocationSourceType.Sos

const SOS_STATUS_NAMES: Record<number, "active" | "acknowledged" | "closed" | "expired"> = {
  1: "active",
  2: "acknowledged",
  3: "closed",
  4: "expired",
};

// No scheduler exists to sweep this (the Container App runs min-replicas 0 —
// see closeOverdueTravelGroups in routes/trips.ts and the expired-extra-time
// sweeps in parentalService.ts for the same lazy-on-read pattern this
// mirrors). An SOS nobody acknowledges is a growing hazard, not a neutral
// stale record: SUMMARY.md notes a forgotten, still-"active" alert poisons
// the next one — whoever gets the third forgotten alert doesn't run for the
// fourth. TTL = 6h: long enough that a guardian asleep for a normal night
// still has time to wake up and acknowledge, short enough that nothing sits
// open for days (the QA record this fixes sat open 86h). Reminder fires at
// the halfway point (3h) so the person who triggered it gets one nudge —
// "is this still real?" — before the alert gives up on them.
export const SOS_UNACK_TTL_MS = 6 * 60 * 60_000;
export const SOS_REMINDER_AT_MS = SOS_UNACK_TTL_MS / 2;

export type SosLazySweepAction = "none" | "remind" | "expire";

/**
 * Pure TTL boundary check for the lazy SOS sweep, pulled out so the timing
 * math has direct unit coverage without touching Prisma (same reasoning as
 * resolveFamilySosRecipients below). Only ever called for SOS rows that are
 * still SOS_ACTIVE with AcknowledgedAt == null — an acknowledged SOS means a
 * real person is already responding, and must never be auto-closed.
 */
export function classifySosForLazySweep(ageMs: number): SosLazySweepAction {
  if (ageMs >= SOS_UNACK_TTL_MS) return "expire";
  if (ageMs >= SOS_REMINDER_AT_MS) return "remind";
  return "none";
}

/**
 * Janela em que um segundo disparo do MESMO usuario e tratado como repeticao do
 * primeiro. Sem janela, um SOS ja RECONHECIDO e nunca encerrado (nada o expira:
 * so os nao reconhecidos vencem) bloqueava para sempre qualquer SOS futuro da
 * pessoa -- o servidor devolvia o antigo e a familia nao recebia push algum.
 * Dez minutos cobrem a rajada de remontagem/antifurto que motivou a deduplicacao
 * e ainda deixam um pedido de socorro novo ser, de fato, um alerta novo.
 */
export const SOS_DEDUP_WINDOW_MS = 10 * 60_000;

export function isDuplicateSosTrigger(openTriggeredAt: Date, now: Date): boolean {
  return now.getTime() - openTriggeredAt.getTime() < SOS_DEDUP_WINDOW_MS;
}

const triggerSchema = z.object({
  familyId: z.string().uuid().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  sendLocation: z.boolean().default(false),
  /** Bateria do aparelho de quem aciona (0..100). Opcional: sem ela o servidor usa a ultima conhecida. */
  batteryLevel: z.number().int().min(0).max(100).optional(),
});

/**
 * Has a reminder already gone out for this SOS? sos_events has no column for
 * it (schema is owned by the DB — introspected, never migrated from here),
 * so — same schema-frozen trick as the ParentalAppAccessRequested/Resolved
 * trail in parentalService.ts — the fact is recorded as an audit_logs row
 * and looked up by sosId inside its MetadataJson.
 */
async function hasReminderBeenSent(sosId: string, triggeredByUserId: string, sinceTriggeredAt: Date): Promise<boolean> {
  const rows = await prisma.audit_logs.findMany({
    where: { Action: AUDIT_ACTION.SosReminderSent, ActorUserId: triggeredByUserId, CreatedAt: { gte: sinceTriggeredAt } },
    select: { MetadataJson: true },
  });
  return rows.some((r) => (r.MetadataJson as { sosId?: string } | null)?.sosId === sosId);
}

// A varredura e GLOBAL (nao por usuario), entao qualquer chamada serve para
// todo mundo -- e por isso ela nao precisa rodar a cada request. Este piso
// existe porque ela esta ancorada tambem em GET /profile/me, batida na
// abertura do app: sem o piso, cada abertura pagaria uma varredura da tabela
// inteira mais uma consulta de auditoria por candidato. O estado e por
// processo e se perde no cold start (min-replicas 0), o que e inofensivo --
// perder o piso so faz uma varredura extra acontecer.
let lastSweepAt = 0;
const SWEEP_MIN_INTERVAL_MS = 60_000;

/**
 * Lazy SOS expiration — see classifySosForLazySweep for the TTL rationale.
 * Mirrors closeOverdueTravelGroups in routes/trips.ts. Never touches an
 * acknowledged SOS.
 *
 * Ancorada nas rotas de SOS E em GET /profile/me. So nas de SOS nao bastava:
 * useActiveSos (o unico consumidor no app) vive na aba de SOS, entao a
 * varredura so acontecia se alguem abrisse justamente aquela tela. O alerta
 * de 87h que motivou tudo isto sobreviveu por causa disso -- e, pior, o
 * LEMBRETE de 3h tambem depende da varredura: quem nunca abre a aba de SOS
 * nunca seria lembrado do proprio alerta esquecido. Pendurar em /profile/me
 * faz qualquer familiar abrindo o app, em qualquer tela, cobrir o caso.
 */
export async function expireOverdueSos(opts: { throttle?: boolean } = {}): Promise<void> {
  if (opts.throttle) {
    const agora = Date.now();
    if (agora - lastSweepAt < SWEEP_MIN_INTERVAL_MS) return;
    lastSweepAt = agora;
  }
  const candidates = await prisma.sos_events.findMany({
    where: { Status: SOS_ACTIVE, AcknowledgedAt: null },
    select: { Id: true, TriggeredByUserId: true, FamilyId: true, TriggeredAt: true },
  });
  if (candidates.length === 0) return;
  const now = new Date();

  for (const sos of candidates) {
    const action = classifySosForLazySweep(now.getTime() - sos.TriggeredAt.getTime());
    if (action === "none") continue;

    if (action === "expire") {
      // Condicional: entre o findMany acima e aqui alguem pode ter confirmado ou
      // encerrado o SOS (ou outra varredura ja o expirou). Sem o "ainda ativo e
      // sem confirmacao" no where, a varredura reescrevia a decisao humana como
      // "expirado" e avisava quem acionou duas vezes.
      const claimed = await prisma.sos_events.updateMany({
        where: { Id: sos.Id, Status: SOS_ACTIVE, AcknowledgedAt: null },
        data: { Status: SOS_EXPIRED, ClosedAt: now },
      });
      if (claimed.count === 0) continue;
      emitToUser(sos.TriggeredByUserId, "SosUpdated", { id: sos.Id, status: "expired" });
      await emitToSosFamilies(sos, "SosUpdated", () => ({ id: sos.Id, status: "expired" }));
      pushToUsers([sos.TriggeredByUserId], {
        key: "sos.expired",
        data: { type: "sos", sosId: sos.Id, status: "expired" },
      });
      await writeAudit({
        actorUserId: sos.TriggeredByUserId,
        action: "SosExpired",
        sourceType: "Sos",
        familyId: sos.FamilyId,
        metadata: { sosId: sos.Id, reason: "unacknowledged-ttl", ttlMs: SOS_UNACK_TTL_MS },
      });
      continue;
    }

    // action === "remind" — at most once per SOS.
    if (await hasReminderBeenSent(sos.Id, sos.TriggeredByUserId, sos.TriggeredAt)) continue;
    pushToUsers([sos.TriggeredByUserId], {
      key: "sos.reminder",
      data: { type: "sos", sosId: sos.Id, status: "active" },
      highPriority: true,
    });
    await writeAudit({
      actorUserId: sos.TriggeredByUserId,
      action: "SosReminderSent",
      sourceType: "Sos",
      familyId: sos.FamilyId,
      metadata: { sosId: sos.Id },
    });
  }
}

/** Ate quando um ponto de localizacao ainda vale como "bateria atual" do SOS. */
const BATTERY_FRESH_MS = 30 * 60_000;

/**
 * Bateria de quem acionou: a informada no SOS; senao a do ultimo ponto do
 * aparelho (ate 30 min); senao a do cadastro de presenca. `null` se nada existe.
 */
async function resolveBattery(userId: string, informed: number | undefined, now: Date): Promise<number | null> {
  if (informed !== undefined) return informed;
  const ponto = await prisma.location_events.findFirst({
    where: { UserId: userId, BatteryLevel: { not: null }, ReceivedAt: { gt: new Date(now.getTime() - BATTERY_FRESH_MS) } },
    orderBy: { ReceivedAt: "desc" },
    select: { BatteryLevel: true },
  });
  if (ponto?.BatteryLevel != null) return ponto.BatteryLevel;
  const membro = await prisma.family_members.findFirst({
    where: { UserId: userId, BatteryLevel: { not: null } },
    orderBy: { LastSeenAt: "desc" },
    select: { BatteryLevel: true },
  });
  return membro?.BatteryLevel ?? null;
}

export interface SosReceivedInput {
  sosId: string;
  familyId?: string | null;
  triggeredByUserId: string;
  triggeredByName: string;
  triggeredByPhone: string | null;
  latitude: number | null;
  longitude: number | null;
  triggeredAt: string;
  batteryLevel: number | null;
}

/** Payload do SOS recebido no canal REALTIME (autenticado; leva o telefone). */
export function buildSosRealtimePayload(i: SosReceivedInput) {
  return {
    id: i.sosId,
    userId: i.triggeredByUserId,
    triggeredByUserId: i.triggeredByUserId,
    triggeredByName: i.triggeredByName,
    triggeredByPhone: i.triggeredByPhone,
    latitude: i.latitude,
    longitude: i.longitude,
    triggeredAt: i.triggeredAt,
    batteryLevel: i.batteryLevel,
  };
}

/** Dados do PUSH do SOS recebido: tudo string (FCM), SEM telefone (minimizacao). */
export function buildSosPushData(i: SosReceivedInput): Record<string, string> {
  const data: Record<string, string> = {
    type: "sos",
    sosId: i.sosId,
    triggeredAt: i.triggeredAt,
    triggeredByUserId: i.triggeredByUserId,
    triggeredByName: i.triggeredByName,
  };
  if (i.familyId) data.familyId = i.familyId;
  if (i.latitude !== null && i.longitude !== null) {
    data.latitude = String(i.latitude);
    data.longitude = String(i.longitude);
  }
  if (i.batteryLevel !== null) data.batteryLevel = String(i.batteryLevel);
  return data;
}

/**
 * Familias ativas da pessoa, em ordem de nome (a primeira vai para sos_events.FamilyId).
 *
 * Um SOS e da PESSOA, nao de uma familia. CORRIGIDO 2026-12-26: o app mandava
 * `families[0]` e so essa familia era avisada; com pais separados, um filho em duas
 * familias pedia socorro a um lado so, sem ninguem saber. sos_events guarda UMA
 * familia (schema congelado), entao quem ve e quem age e calculado pelas
 * participacoes, e nao por essa coluna.
 */
async function activeFamiliesOf(userId: string): Promise<string[]> {
  const rows = await prisma.family_members.findMany({
    where: { UserId: userId, Status: MEMBER_ACTIVE },
    select: { FamilyId: true, families: { select: { Name: true } } },
  });
  rows.sort((a, b) => a.families.Name.localeCompare(b.families.Name) || a.FamilyId.localeCompare(b.FamilyId));
  return [...new Set(rows.map((m) => m.FamilyId))];
}

/** Realtime para todas as familias de quem acionou. Melhor esforco: o estado ja esta gravado. */
async function emitToSosFamilies(
  sos: { TriggeredByUserId: string; FamilyId: string | null },
  event: string,
  payload: (familyId: string) => unknown,
): Promise<void> {
  const ids = new Set(sos.FamilyId ? [sos.FamilyId] : []);
  try {
    for (const id of await activeFamiliesOf(sos.TriggeredByUserId)) ids.add(id);
  } catch (err) {
    console.error("[sos] falha ao listar as familias de quem acionou", err);
  }
  for (const id of ids) emitToFamily(id, event, payload(id));
}

/** Trajetos EM ANDAMENTO (ja comecaram, nao acabaram) de que a pessoa participa. */
async function liveTripsOf(userId: string, now = new Date()): Promise<{ Id: string; Name: string }[]> {
  return prisma.travel_groups.findMany({
    where: {
      IsActive: true,
      StartsAt: { lte: now },
      EndsAt: { gt: now },
      travel_group_members: { some: { UserId: userId, IsActive: true, LeftAt: null } },
    },
    select: { Id: true, Name: true },
  });
}

/** Quem, nesses trajetos, aceitou receber SOS -- sem quem acionou. */
async function tripSosCompanions(tripIds: string[], triggererId: string): Promise<string[]> {
  if (tripIds.length === 0) return [];
  const rows = await prisma.travel_group_members.findMany({
    where: { TravelGroupId: { in: tripIds }, IsActive: true, LeftAt: null, ReceiveSosAlerts: true, UserId: { not: triggererId } },
    select: { UserId: true },
  });
  return [...new Set(rows.map((r) => r.UserId))];
}

/** O inverso: de quem eu recebo SOS por dividir um trajeto em andamento. */
async function tripMatesWhoAlertMe(userId: string): Promise<string[]> {
  const now = new Date();
  const rows = await prisma.travel_group_members.findMany({
    where: {
      UserId: { not: userId },
      IsActive: true,
      LeftAt: null,
      travel_groups: {
        IsActive: true,
        StartsAt: { lte: now },
        EndsAt: { gt: now },
        travel_group_members: { some: { UserId: userId, IsActive: true, LeftAt: null, ReceiveSosAlerts: true } },
      },
    },
    select: { UserId: true },
  });
  return [...new Set(rows.map((r) => r.UserId))];
}

/** Melhor esforco: o estado do SOS ja esta gravado quando isto roda. */
async function emitToTripCompanions(triggererId: string, payload: Record<string, unknown>): Promise<void> {
  try {
    const trips = await liveTripsOf(triggererId);
    const ids = await tripSosCompanions(trips.map((t) => t.Id), triggererId);
    if (ids.length > 0) emitToUsers(ids, "SosUpdated", payload);
  } catch (err) {
    console.error("[sos] falha ao avisar companheiros de trajeto", err);
  }
}

/** sosId -> quantas pessoas foram avisadas, lido da auditoria `SosTriggered` do proprio disparo. */
async function recipientCounts(
  userId: string,
  sos: { Id: string; TriggeredAt: Date }[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (sos.length === 0) return map;
  const since = new Date(Math.min(...sos.map((s) => s.TriggeredAt.getTime())) - 60_000);
  const rows = await prisma.audit_logs.findMany({
    where: { ActorUserId: userId, Action: AUDIT_ACTION.SosTriggered, CreatedAt: { gte: since } },
    select: { MetadataJson: true },
  });
  for (const r of rows) {
    const m = r.MetadataJson as { sosId?: string; recipientCount?: number; deduplicado?: boolean } | null;
    if (m?.sosId && typeof m.recipientCount === "number" && !m.deduplicado) map.set(m.sosId, m.recipientCount);
  }
  return map;
}

/**
 * Dados de um disparo de SOS, ja validados por quem chama. Compartilhado entre
 * POST /sos (o app, via JS) e POST /sos/antifurto/trigger (o servico nativo, sem
 * JS): a regra de criar o alerta e avisar a familia tem que ser UMA so, senao o
 * caminho que ninguem testa diverge do que a familia recebe de verdade.
 */
export interface TriggerSosInput {
  familyId?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  sendLocation: boolean;
  batteryLevel?: number;
}

export type TriggerSosOutcome =
  | { duplicated: true; sosId: string; body: Record<string, unknown> }
  | { duplicated: false; sosId: string; body: Record<string, unknown> };

/**
 * Cria o SOS (ou devolve o ja aberto), grava a posicao, avisa familia e
 * companheiros de viagem e audita. `auditExtra` entra no metadata das duas
 * auditorias (ex.: { source: "antifurto-native" }).
 */
export async function triggerSosForUser(
  userId: string,
  input: TriggerSosInput,
  auditExtra: Record<string, unknown> = {},
): Promise<TriggerSosOutcome> {
  const { latitude, longitude, sendLocation, batteryLevel: informedBattery } = input;
  const now = new Date();

  // Todas as familias ATIVAS de quem acionou. O familyId do cliente so escolhe qual
  // delas fica gravada no SOS: nunca acrescenta uma, senao qualquer usuario
  // autenticado dispararia "SOS acionado" para uma familia alheia com o UUID dela.
  const familyIds = await activeFamiliesOf(userId);
  const familyId = input.familyId && familyIds.includes(input.familyId) ? input.familyId : familyIds[0];

  // UMA emergencia, UM alerta. Se esta pessoa ja tem um SOS em aberto,
  // devolve o que existe em vez de criar outro.
  //
  // Sem isto, em 13/09 o QA acumulou 32 SOS abertos, quatro deles criados no
  // MESMO milissegundo: o antifurto acorda o app por deep link a cada
  // disparo, a tela remonta, e a trava de "ja disparei" (um ref do
  // componente) morre junto com a montagem anterior. O efeito para o
  // fundador foi o botao "Cancelar SOS" parecer quebrado -- ele fechava um
  // alerta e o banner mostrava o proximo da fila.
  //
  // A correcao mora no SERVIDOR de proposito. Uma trava no cliente protege
  // apenas o caminho que alguem lembrou de blindar; aqui ela vale para
  // qualquer chamador, presente ou futuro, e para qualquer bug de remontagem
  // que venha a aparecer. Num alerta de emergencia, duplicar e caro nos dois
  // sentidos: polui quem recebe e faz o cancelamento parecer nao funcionar.
  //
  // "Procura; se nao achar, cria" sem indice unico nao e atomico: as quatro
  // chamadas no MESMO milissegundo passavam todas pelo findFirst antes de
  // qualquer create. O lock por usuario serializa as chamadas deste processo
  // (com mais de uma replica so um indice unico parcial no banco fecha a
  // corrida de vez).
  const criado = await withKeyedLock(`sos:${userId}`, async () => {
  const jaAberto = await prisma.sos_events.findFirst({
    where: {
      TriggeredByUserId: userId,
      Status: { in: [SOS_ACTIVE, SOS_ACKNOWLEDGED] },
      TriggeredAt: { gt: new Date(now.getTime() - SOS_DEDUP_WINDOW_MS) },
    },
    orderBy: { TriggeredAt: "desc" },
    include: { location_events: { select: { Latitude: true, Longitude: true } } },
  });
  if (jaAberto) {
    await writeAudit({
      actorUserId: userId,
      action: "SosTriggered",
      sourceType: "Sos",
      familyId: jaAberto.FamilyId,
      metadata: { sosId: jaAberto.Id, deduplicado: true, ...auditExtra },
    });
    const counts = await recipientCounts(userId, [jaAberto]);
    return { duplicado: { ...mapSos(jaAberto), recipientCount: counts.get(jaAberto.Id) ?? 0 } };
  }

  let locationEventId: string | null = null;
  if (sendLocation && latitude !== undefined && longitude !== undefined) {
    const loc = await prisma.location_events.create({
      data: {
        Id: randomUUID(),
        UserId: userId,
        Latitude: latitude,
        Longitude: longitude,
        AccuracyMeters: input.accuracyMeters ?? null,
        BatteryLevel: informedBattery ?? null,
        SourceType: LOCATION_SOURCE_SOS,
        FamilyId: familyId ?? null,
        CapturedAt: now,
        ReceivedAt: now,
      },
    });
    locationEventId = loc.Id;
  }

  const sos = await prisma.sos_events.create({
    data: {
      Id: randomUUID(),
      TriggeredByUserId: userId,
      FamilyId: familyId ?? null,
      LocationEventId: locationEventId,
      Status: SOS_ACTIVE,
      TriggeredAt: now,
    },
  });
  return { sos };
  });
  const dup = criado.duplicado;
  if (dup) return { duplicated: true, sosId: dup.id, body: dup };
  const sos = criado.sos;

  let sosAuditMetadata: Record<string, unknown> = { sosId: sos.Id, ...auditExtra };
  // Quantas pessoas foram avisadas (familia + companheiros de viagem) — "Enviado para N".
  let recipientCount = 0;
  // Quem acionou: nome e telefone (se o perfil tiver) + bateria, para o card de
  // SOS recebido nao depender de uma segunda chamada.
  const [quem, bateria] = await Promise.all([
    prisma.users.findFirst({ where: { Id: userId }, select: { FullName: true, PhoneNumber: true } }),
    resolveBattery(userId, informedBattery, now),
  ]);
  const received: SosReceivedInput = {
    sosId: sos.Id,
    familyId: familyId ?? null,
    triggeredByUserId: userId,
    triggeredByName: quem?.FullName ?? "Um familiar",
    triggeredByPhone: quem?.PhoneNumber?.trim() || null,
    latitude: sendLocation && latitude !== undefined ? latitude : null,
    longitude: sendLocation && longitude !== undefined ? longitude : null,
    triggeredAt: sos.TriggeredAt.toISOString(),
    batteryLevel: bateria,
  };
  /** Everyone in those families, notified or not: the trip flow below must not alert them twice. */
  const inFamilies = new Set<string>();
  if (familyIds.length > 0) {
    // High-priority OS push/realtime to family members — gated by their
    // SosReceive preference, except for a non-silenceable floor: an
    // admin/guardian always hears about an SOS triggered by a member in a
    // managed dependent role (child/elder/dependent) in the same family,
    // regardless of the admin/guardian's own toggle. Their own notification
    // preference must not be able to blind them to a ward's emergency.
    // The rule runs per family: the same person may be a child in one and an
    // adult in another.
    const members = await prisma.family_members.findMany({
      where: { FamilyId: { in: familyIds }, Status: MEMBER_ACTIVE, UserId: { not: null } },
      select: { FamilyId: true, UserId: true, Role: true },
    });
    for (const m of members) if (m.UserId !== userId) inFamilies.add(m.UserId!);
    const optedIn = await whoReceivesFamilySos([...inFamilies]);
    const { byFamily, recipientIds, suppressedIds, flooredIds } = resolveSosRecipients(
      userId,
      familyIds.map((id) => ({
        familyId: id,
        members: members.filter((m) => m.FamilyId === id).map((m) => ({ userId: m.UserId!, role: m.Role })),
      })),
      optedIn,
    );
    sosAuditMetadata = { ...sosAuditMetadata, recipientIds, suppressedIds, flooredIds, familyIds };
    recipientCount += recipientIds.length;

    // Realtime keeps including the triggerer (their other devices/sessions
    // relied on the old family-room broadcast for this); push never did.
    emitToUsers([userId, ...recipientIds], "SosTriggered", buildSosRealtimePayload(received));
    for (const f of byFamily) {
      if (f.recipientIds.length === 0) continue;
      pushToUsers(f.recipientIds, {
        key: "sos.triggered",
        params: { name: quem?.FullName ?? word("aRelative") },
        data: buildSosPushData({ ...received, familyId: f.familyId }),
        highPriority: true,
      });
    }
  }

  // Travel companions: an SOS must also reach the active trips' members who
  // opted into ReceiveSosAlerts — they may not share a family with the
  // triggerer at all (traveler mode). Additive: family flow above unchanged.
  try {
    const activeTrips = await liveTripsOf(userId, now);
    if (activeTrips.length > 0) {
      const companions = await tripSosCompanions(activeTrips.map((t) => t.Id), userId);
      if (companions.length > 0) {
        // Family recipients already got realtime+push above — don't double-alert.
        const companionIds = companions.filter((id) => !inFamilies.has(id));
        recipientCount += companionIds.length;
        if (companionIds.length > 0) {
          const tripName = activeTrips[0].Name;
          // Sem telefone: quem so divide um trajeto recebeu localizacao, nao contato.
          emitToUsers(companionIds, "SosTriggered", buildSosRealtimePayload({ ...received, triggeredByPhone: null }));
          pushToUsers(companionIds, {
            key: "sos.triggeredTrip",
            params: { name: quem?.FullName ?? word("aRelative"), trip: tripName },
            data: buildSosPushData({ ...received, familyId: null }),
            highPriority: true,
          });
        }
      }
    }
  } catch {
    /* trip alerting is best-effort — the SOS itself is already persisted */
  }

  // Gravado depois da viagem para o total incluir os companheiros. O contador
  // mora na auditoria porque sos_events nao tem coluna para isso (schema congelado).
  await writeAudit({
    actorUserId: userId,
    action: "SosTriggered",
    sourceType: "Sos",
    familyId: familyId ?? null,
    metadata: { ...sosAuditMetadata, recipientCount },
  });

  return {
    duplicated: false,
    sosId: sos.Id,
    body: {
      recipientCount,
      id: sos.Id,
      status: "active",
      triggeredAt: sos.TriggeredAt.toISOString(),
      latitude: latitude ?? null,
      longitude: longitude ?? null,
    },
  };
}

// ---- Antifurto nativo (token escopado, sem o JS do app) ----

const SOURCE_ANTIFURTO_NATIVE = "antifurto-native";

/** Ate onde um `at` informado pelo aparelho vale como "quando o ponto foi capturado". */
const NATIVE_AT_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
const NATIVE_AT_MAX_FUTURE_MS = 5 * 60_000;

/**
 * O aparelho informa `at` (epoch ms) e o relogio dele pode estar errado, ou o
 * envio pode ter ficado numa fila. Valor absurdo nao pode corromper
 * CapturedAt: cai para a hora do servidor.
 */
export function resolveNativeCapturedAt(at: number | undefined, now: Date): Date {
  if (at === undefined || !Number.isFinite(at)) return now;
  const delta = now.getTime() - at;
  if (delta > NATIVE_AT_MAX_AGE_MS || delta < -NATIVE_AT_MAX_FUTURE_MS) return now;
  return new Date(at);
}

const antifurtoTriggerSchema = z.object({
  at: z.number().finite(),
  // Sem .min/.max de proposito: coordenada ruim do GPS NAO pode derrubar um
  // pedido de socorro com 400. Valor fora da faixa e descartado (SOS sai sem posicao).
  latitude: z.number().finite().nullish(),
  longitude: z.number().finite().nullish(),
  accuracy: z.number().finite().nullish(),
  batteryLevel: z.number().finite().nullish(),
});

const sosLocationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().nullish(),
  at: z.number().finite(),
});
const antifurtoLocationSchema = sosLocationSchema.extend({ sosId: z.string().uuid() });

/** Userid do token escopado ja verificado, por request (preHandler abaixo grava, a rota le). */
const antifurtoUsers = new WeakMap<object, string>();

/**
 * Ponto de posicao de um SOS ja aberto: grava, preenche o alerta que saiu sem
 * GPS e avisa quem esta vendo. Usado pelo nativo (Modo Guarda) e pelo app, que
 * dispara sem esperar o GPS e manda o ponto quando ele chega.
 */
async function attachSosLocation(
  userId: string,
  sosId: string,
  { latitude, longitude, accuracy, at }: { latitude: number; longitude: number; accuracy?: number | null; at?: number },
): Promise<void> {
  // 404 (e nao 403) para SOS alheio: nao confirma a existencia do id a quem nao tem nada com ele.
  const sos = await prisma.sos_events.findFirst({
    where: { Id: sosId, TriggeredByUserId: userId },
    select: { Id: true, Status: true, FamilyId: true },
  });
  if (!sos) throw new AppError("SosNotFound", "Evento de SOS não encontrado.", 404);
  if (sos.Status !== SOS_ACTIVE && sos.Status !== SOS_ACKNOWLEDGED) {
    throw new AppError("SosClosed", "Este SOS já foi encerrado.", 409);
  }

  // So cobra o limite DEPOIS de validar o sosId: um 404/409 nao pode gastar a
  // vez de um ponto legitimo. Check e hit sao sincronos e adjacentes (sem race).
  antifurtoLocations.assertAllowed(userId, "Posição enviada há pouco. Aguarde alguns segundos.");
  antifurtoLocations.hit(userId);

  const now = new Date();
  // SourceType Sos, igual ao ponto gravado no disparo. Sem checagem de
  // consentimento de localizacao: e a mesma regra do POST /sos, em que o
  // pedido de socorro expoe a posicao a quem recebe o alerta.
  const loc = await prisma.location_events.create({
    data: {
      Id: randomUUID(),
      UserId: userId,
      Latitude: latitude,
      Longitude: longitude,
      AccuracyMeters: typeof accuracy === "number" && accuracy >= 0 ? accuracy : null,
      SourceType: LOCATION_SOURCE_SOS,
      FamilyId: sos.FamilyId,
      CapturedAt: resolveNativeCapturedAt(at, now),
      ReceivedAt: now,
    },
    select: { Id: true },
  });
  // Reaproveita os eventos que o app ja escuta (useRealtimeSync), sem inventar
  // evento novo: LocationUpdated refaz o mapa (e SosUpdated, abaixo, as listas de SOS).
  emitToUser(userId, "LocationUpdated", { familyId: sos.FamilyId, userId });
  await emitToSosFamilies({ TriggeredByUserId: userId, FamilyId: sos.FamilyId }, "LocationUpdated", (familyId) => ({ familyId, userId }));
  await fillSosWithoutPosition(userId, loc.Id, now);
}

/**
 * Um SOS que saiu sem GPS recebe a primeira posicao nova da pessoa, venha de onde
 * vier: do proprio app, da presenca em segundo plano ou do trajeto. O app pode ter
 * sido fechado logo depois do pedido, e quem socorre precisa do lugar. Um SOS que
 * ja tem posicao nao muda: o ponto do disparo continua sendo "onde foi".
 *
 * `capturedAt` antigo (leitura guardada pelo aparelho) nao serve: diria "esta
 * aqui" de um lugar de onde a pessoa pode ter saido.
 */
export async function fillSosWithoutPosition(userId: string, locationEventId: string, capturedAt: Date): Promise<void> {
  const semLugar = await prisma.sos_events.findMany({
    where: {
      TriggeredByUserId: userId,
      Status: { in: [SOS_ACTIVE, SOS_ACKNOWLEDGED] },
      LocationEventId: null,
      TriggeredAt: { lte: new Date(capturedAt.getTime() + 2 * 60_000) },
    },
    select: { Id: true, Status: true, FamilyId: true },
  });
  for (const sos of semLugar) {
    await prisma.sos_events.updateMany({ where: { Id: sos.Id, LocationEventId: null }, data: { LocationEventId: locationEventId } });
    // So com ele ativo: com status "acknowledged" o cliente trataria como
    // reconhecimento novo, sem nome. Reconhecido, a lista se refaz em ate 30s.
    if (sos.Status !== SOS_ACTIVE) continue;
    const upd = { id: sos.Id, status: "active", locationUpdated: true };
    emitToUser(userId, "SosUpdated", upd);
    await emitToSosFamilies({ TriggeredByUserId: userId, FamilyId: sos.FamilyId }, "SosUpdated", () => upd);
    await emitToTripCompanions(userId, upd);
  }
}

export async function registerSosRoutes(app: FastifyInstance) {
  // POST /api/v1/sos — trigger an SOS (optionally with location + family).
  app.post("/", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = triggerSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ message: "Payload de SOS inválido." });
    const out = await triggerSosForUser(request.user.sub, parsed.data);
    return out.duplicated ? out.body : reply.code(201).send(out.body);
  });

  // Guard dos endpoints do antifurto nativo: so aceita o token ESCOPADO
  // (aud WardYou.Antifurto + scope antifurto-trigger). O access token normal
  // cai aqui com 401, do mesmo jeito que o escopado cai em app.authenticate.
  async function antifurtoAuth(request: FastifyRequest, reply: FastifyReply) {
    const m = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? "");
    const userId = m ? verifyAntifurtoToken(app, m[1].trim(), env.JWT_ISSUER) : null;
    if (!userId || isRevokedUser(userId)) return reply.code(401).send({ message: "Unauthorized" });
    // Token de 30 dias sobrevive a exclusao de conta (a lista de revogados vive
    // so em memoria e some no restart): confere que a conta ainda existe e esta ativa.
    const user = await prisma.users.findFirst({ where: { Id: userId, IsActive: true }, select: { Id: true } });
    if (!user) return reply.code(401).send({ message: "Unauthorized" });
    antifurtoUsers.set(request, userId);
  }

  // POST /api/v1/sos/antifurto/token — emite o token escopado que o servico
  // nativo usa para disparar o SOS sem o JS. Exige o login normal.
  app.post("/antifurto/token", { preHandler: app.authenticate }, async (request) => {
    const userId = request.user.sub;
    antifurtoTokenIssues.assertAllowed(userId);
    antifurtoTokenIssues.hit(userId);
    const issued = signAntifurtoToken(app, userId, env.JWT_ISSUER);
    await writeAudit({
      actorUserId: userId,
      action: "AntifurtoTokenIssued",
      sourceType: "Sos",
      metadata: { expiresAt: issued.expiresAt },
    });
    return issued;
  });

  // POST /api/v1/sos/antifurto/trigger — o servico nativo dispara o SOS sem o JS.
  // Mesma logica do POST /sos (triggerSosForUser): dedupe, posicao, push/realtime, audit.
  app.post("/antifurto/trigger", { preHandler: antifurtoAuth }, async (request, reply) => {
    const parsed = antifurtoTriggerSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ message: "Payload de SOS inválido." });
    const userId = antifurtoUsers.get(request)!;
    antifurtoTriggers.assertAllowed(userId);
    antifurtoTriggers.hit(userId);

    const { at, latitude, longitude, accuracy, batteryLevel } = parsed.data;
    const temPosicao =
      typeof latitude === "number" && typeof longitude === "number" &&
      latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
    const bateria = typeof batteryLevel === "number" && batteryLevel >= 0 && batteryLevel <= 100 ? Math.round(batteryLevel) : undefined;

    const out = await triggerSosForUser(
      userId,
      {
        ...(temPosicao ? { latitude, longitude, accuracyMeters: typeof accuracy === "number" && accuracy >= 0 ? accuracy : undefined } : {}),
        sendLocation: temPosicao,
        batteryLevel: bateria,
      },
      { source: SOURCE_ANTIFURTO_NATIVE, at },
    );
    return out.duplicated
      ? reply.code(200).send({ sosId: out.sosId, deduplicated: true })
      : reply.code(201).send({ sosId: out.sosId });
  });

  // POST /api/v1/sos/antifurto/location — pontos de posicao seguintes, enquanto o SOS esta aberto.
  app.post("/antifurto/location", { preHandler: antifurtoAuth }, async (request, reply) => {
    const parsed = antifurtoLocationSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ message: "Payload de posição inválido." });
    const userId = antifurtoUsers.get(request)!;
    const { sosId, latitude, longitude, accuracy, at } = parsed.data;

    await attachSosLocation(userId, sosId, { latitude, longitude, accuracy, at });
    return reply.code(204).send();
  });

  // GET /api/v1/sos/active — the user's currently active SOS events.
  app.get("/active", { preHandler: app.authenticate }, async (request) => {
    await expireOverdueSos();
    // Ativos E reconhecidos: depois do "estou indo" o alerta continua aberto para
    // quem o acionou (que precisa do botao de encerrar). So encerrado/expirado sai.
    // A varredura de TTL so olha Status=Active sem AcknowledgedAt, entao um
    // reconhecido nunca expira sozinho.
    const sos = await prisma.sos_events.findMany({
      where: { TriggeredByUserId: request.user.sub, Status: { in: [SOS_ACTIVE, SOS_ACKNOWLEDGED] } },
      orderBy: { TriggeredAt: "desc" },
      include: {
        location_events: { select: { Latitude: true, Longitude: true } },
        users_sos_events_AcknowledgedByUserIdTousers: { select: { FullName: true } },
      },
    });
    const counts = await recipientCounts(request.user.sub, sos);
    return sos.map((e) => ({
      ...mapSos(e),
      acknowledged: e.Status === SOS_ACKNOWLEDGED || !!e.AcknowledgedAt,
      acknowledgedAt: e.AcknowledgedAt?.toISOString() ?? null,
      acknowledgedByUserId: e.AcknowledgedByUserId ?? null,
      acknowledgedByName: e.users_sos_events_AcknowledgedByUserIdTousers?.FullName ?? null,
      recipientCount: counts.get(e.Id) ?? 0,
    }));
  });

  // GET /api/v1/sos/incoming — SOS abertos DE OUTRAS PESSOAS das minhas
  // familias. Nao existia: /active filtra por TriggeredByUserId = eu, entao o
  // responsavel so descobria um SOS pelo push, e uma vez dispensada a
  // notificacao nao havia mais nenhuma superficie. Sem esta rota nao ha onde
  // pendurar o "estou indo" (acknowledge), que era um endpoint que nenhum
  // cliente chamava.
  app.get("/incoming", { preHandler: app.authenticate }, async (request) => {
    await expireOverdueSos();
    const userId = request.user.sub;
    const familyIds = await activeFamiliesOf(userId);
    // Pelas pessoas das minhas familias, e nao so por FamilyId: o SOS guarda uma
    // familia, mas vale para todas as de quem acionou.
    const parentes = familyIds.length
      ? await prisma.family_members.findMany({
          where: { FamilyId: { in: familyIds }, Status: MEMBER_ACTIVE, UserId: { not: null } },
          select: { UserId: true },
        })
      : [];
    const parentesIds = new Set(parentes.map((m) => m.UserId!));
    const daFamilia = (e: { FamilyId: string | null; TriggeredByUserId: string }) =>
      parentesIds.has(e.TriggeredByUserId) || (!!e.FamilyId && familyIds.includes(e.FamilyId));
    // Quem divide um trajeto em andamento tambem foi avisado (push "SOS no
    // trajeto"); sem isto o toque na notificacao abria a tela de SOS vazia.
    const companheiros = await tripMatesWhoAlertMe(userId);
    if (familyIds.length === 0 && companheiros.length === 0) return [];
    const eventos = await prisma.sos_events.findMany({
      where: {
        OR: [{ FamilyId: { in: familyIds } }, { TriggeredByUserId: { in: [...parentesIds, ...companheiros] } }],
        TriggeredByUserId: { not: userId },
        Status: { in: [SOS_ACTIVE, SOS_ACKNOWLEDGED] },
      },
      orderBy: { TriggeredAt: "desc" },
      include: {
        location_events: { select: { Latitude: true, Longitude: true, BatteryLevel: true } },
        users_sos_events_TriggeredByUserIdTousers: { select: { FullName: true, PhoneNumber: true } },
        users_sos_events_AcknowledgedByUserIdTousers: { select: { FullName: true } },
      },
    });
    // Bateria: a do ponto do SOS; na falta, a ultima do cadastro de presenca.
    const semBateria = [...new Set(eventos.filter((e) => e.location_events?.BatteryLevel == null).map((e) => e.TriggeredByUserId))];
    const baterias = new Map<string, number>();
    if (semBateria.length > 0) {
      const membros = await prisma.family_members.findMany({
        where: { UserId: { in: semBateria }, BatteryLevel: { not: null } },
        select: { UserId: true, BatteryLevel: true },
      });
      for (const m of membros) if (m.UserId && m.BatteryLevel != null) baterias.set(m.UserId, m.BatteryLevel);
    }
    return eventos.map((e) => ({
      ...mapSos(e),
      triggeredByUserId: e.TriggeredByUserId,
      triggeredByName: e.users_sos_events_TriggeredByUserIdTousers?.FullName ?? null,
      // Telefone so para a familia; companheiro de trajeto nao recebe contato.
      triggeredByPhone:
        daFamilia(e)
          ? e.users_sos_events_TriggeredByUserIdTousers?.PhoneNumber?.trim() || null
          : null,
      // Companheiro de trajeto responde "estou indo", mas so a familia encerra.
      canClose: daFamilia(e),
      batteryLevel: e.location_events?.BatteryLevel ?? baterias.get(e.TriggeredByUserId) ?? null,
      acknowledgedAt: e.AcknowledgedAt?.toISOString() ?? null,
      acknowledgedByUserId: e.AcknowledgedByUserId ?? null,
      acknowledgedByName: e.users_sos_events_AcknowledgedByUserIdTousers?.FullName ?? null,
    }));
  });

  // GET /api/v1/sos/:sosId — detail of a single SOS event the user triggered.
  app.get<{ Params: { sosId: string } }>("/:sosId", { preHandler: app.authenticate }, async (request) => {
    await expireOverdueSos();
    const sos = await prisma.sos_events.findFirst({
      where: { Id: request.params.sosId, TriggeredByUserId: request.user.sub },
      include: { location_events: { select: { Latitude: true, Longitude: true } } },
    });
    if (!sos) throw new AppError("SosNotFound", "Evento de SOS não encontrado.", 404);
    return mapSos(sos);
  });

  // POST /api/v1/sos/:sosId/location -- quem disparou manda a posicao que o GPS so
  // conseguiu depois. Antes o app a mandava para /locations: ia para o mapa da
  // familia (e so com consentimento), e o alerta ficava sem lugar para sempre.
  app.post<{ Params: { sosId: string } }>("/:sosId/location", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = sosLocationSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ message: "Payload de posição inválido." });
    await attachSosLocation(request.user.sub, request.params.sosId, parsed.data);
    return reply.code(204).send();
  });

  // PUT /api/v1/sos/:sosId/acknowledge — mark an active SOS as acknowledged.
  app.put<{ Params: { sosId: string } }>("/:sosId/acknowledge", { preHandler: app.authenticate }, async (request) => {
    const sos = await loadSos(request.params.sosId);
    await assertPodeAgirNoSos(sos, request.user.sub, { companheiroDeTrajeto: true });
    // Terminal states are terminal. Without this, acknowledging an SOS that
    // already auto-expired (a stale push still sitting in someone's tray is
    // the likely path) would write Status back to ACKNOWLEDGED on a row that
    // already has ClosedAt set — resurrecting a closed alert into a state the
    // sweep no longer looks at (it only scans SOS_ACTIVE), so it would read as
    // live forever. Re-acknowledging is also a no-op: the first responder keeps
    // the credit rather than being overwritten by the second.
    if (sos.Status !== SOS_ACTIVE || sos.AcknowledgedAt) return mapSos(sos);
    // Dois responsaveis confirmando juntos: so o primeiro grava e dispara o aviso.
    // O update e condicional ao estado lido acima (ainda ativo, sem confirmacao);
    // sem isso o segundo sobrescrevia quem confirmou e quem acionou recebia dois
    // "alguem esta a caminho" (de nomes diferentes). Quem perde a corrida recebe o
    // estado atual, igual a um re-acknowledge: 200 sem efeito colateral.
    const claimed = await prisma.sos_events.updateMany({
      where: { Id: sos.Id, Status: SOS_ACTIVE, AcknowledgedAt: null },
      data: { Status: SOS_ACKNOWLEDGED, AcknowledgedAt: new Date(), AcknowledgedByUserId: request.user.sub },
    });
    if (claimed.count === 0) return mapSos(await loadSos(sos.Id));
    const updated = await prisma.sos_events.findUniqueOrThrow({
      where: { Id: sos.Id },
      include: { location_events: { select: { Latitude: true, Longitude: true } } },
    });
    const quemRespondeu = await prisma.users.findUnique({ where: { Id: request.user.sub }, select: { FullName: true } });
    const byName = quemRespondeu?.FullName ?? "Um familiar";
    const ackPayload = { id: updated.Id, status: "acknowledged", byUserId: request.user.sub, byName };
    emitToUser(updated.TriggeredByUserId, "SosUpdated", ackPayload);
    await emitToSosFamilies(updated, "SosUpdated", () => ackPayload);
    await emitToTripCompanions(updated.TriggeredByUserId, ackPayload);
    // Push, e nao so realtime: quem acionou um SOS pode estar com o app
    // fechado, e saber que alguem esta vindo e justamente o que o recurso
    // entrega. Sem isto o "estou indo" morreria no servidor.
    pushToUsers([updated.TriggeredByUserId], {
      key: "sos.acknowledged",
      params: { name: quemRespondeu?.FullName ?? word("aRelative") },
      data: { type: "sos_acknowledged", sosId: updated.Id, byUserId: request.user.sub, byName },
      highPriority: true,
    });
    await writeAudit({ actorUserId: request.user.sub, action: "SosAcknowledged", sourceType: "Sos", targetUserId: updated.TriggeredByUserId, familyId: updated.FamilyId, metadata: { sosId: updated.Id } });
    return mapSos(updated);
  });

  // PUT /api/v1/sos/:sosId/close — close an SOS event.
  app.put<{ Params: { sosId: string } }>("/:sosId/close", { preHandler: app.authenticate }, async (request) => {
    const sos = await loadSos(request.params.sosId);
    await assertPodeAgirNoSos(sos, request.user.sub);
    // Already finished (closed by a human, or auto-expired): report it as it
    // stands instead of overwriting ClosedAt/ClosedByUserId. Rewriting those
    // would erase who actually closed it, and would relabel an abandoned alert
    // as a human resolution — the exact distinction SOS_EXPIRED exists to keep.
    if (sos.Status === SOS_CLOSED || sos.Status === SOS_EXPIRED) return mapSos(sos);
    // Mesma corrida do acknowledge: so quem encerra primeiro grava ClosedAt/ClosedByUserId
    // e audita; o update e condicional a ainda estar aberto (ativo/confirmado).
    const claimed = await prisma.sos_events.updateMany({
      where: { Id: sos.Id, Status: { in: [SOS_ACTIVE, SOS_ACKNOWLEDGED] } },
      data: { Status: SOS_CLOSED, ClosedAt: new Date(), ClosedByUserId: request.user.sub },
    });
    if (claimed.count === 0) return mapSos(await loadSos(sos.Id));
    const updated = await prisma.sos_events.findUniqueOrThrow({
      where: { Id: sos.Id },
      include: { location_events: { select: { Latitude: true, Longitude: true } } },
    });
    emitToUser(updated.TriggeredByUserId, "SosUpdated", { id: updated.Id, status: "closed" });
    await emitToSosFamilies(updated, "SosUpdated", () => ({ id: updated.Id, status: "closed" }));
    await emitToTripCompanions(updated.TriggeredByUserId, { id: updated.Id, status: "closed" });
    // Encerrado por outra pessoa: quem pediu socorro precisa saber na hora -- se
    // ainda estiver em perigo, aciona de novo.
    if (request.user.sub !== updated.TriggeredByUserId) {
      const quem = await prisma.users.findUnique({ where: { Id: request.user.sub }, select: { FullName: true } });
      pushToUsers([updated.TriggeredByUserId], {
        key: "sos.closed",
        params: { name: quem?.FullName ?? word("someoneInFamily") },
        data: { type: "sos", sosId: updated.Id, status: "closed" },
      });
    }
    await writeAudit({ actorUserId: request.user.sub, action: "SosClosed", sourceType: "Sos", targetUserId: updated.TriggeredByUserId, familyId: updated.FamilyId, metadata: { sosId: updated.Id } });
    return mapSos(updated);
  });
}

interface SosRow {
  Id: string;
  Status: number;
  TriggeredAt: Date;
  location_events: { Latitude: number; Longitude: number } | null;
}

function mapSos(s: SosRow) {
  return {
    id: s.Id,
    status: SOS_STATUS_NAMES[s.Status] ?? "active",
    triggeredAt: s.TriggeredAt.toISOString(),
    latitude: s.location_events?.Latitude ?? null,
    longitude: s.location_events?.Longitude ?? null,
  };
}

async function loadSos(sosId: string) {
  // Sweep first: acknowledge/close both act on a specific row, and a stale
  // one should already read as "expired" before a human decision lands on
  // top of it (late acknowledge/close still work — they just start from
  // SOS_EXPIRED instead of SOS_ACTIVE).
  await expireOverdueSos();
  const sos = await prisma.sos_events.findFirst({
    where: { Id: sosId },
    include: { location_events: { select: { Latitude: true, Longitude: true } } },
  });
  if (!sos) throw new AppError("SosNotFound", "Evento de SOS não encontrado.", 404);
  return sos;
}

/**
 * Quem pode reconhecer/encerrar um SOS: quem o acionou, ou um membro ativo da
 * qualquer uma das familias de quem acionou.
 *
 * Isto NAO existia. `loadSos` acima busca so pelo Id, entao qualquer usuario
 * autenticado podia reconhecer ou encerrar o SOS de qualquer outra pessoa --
 * so precisava do UUID. O id nunca tinha saido da conta do proprio acionador,
 * o que mascarava o buraco; a rota /incoming, criada agora, passa a entregar
 * esses ids a familia inteira, entao a falta de checagem deixaria de ser
 * teorica. Responde 404, e nao 403, para nao confirmar a existencia de um id
 * a quem nao tem nada com ele.
 */
async function assertPodeAgirNoSos(
  sos: { Id: string; TriggeredByUserId: string; FamilyId: string | null },
  userId: string,
  /** Companheiro de trajeto pode dizer "estou indo", mas nao encerrar o alerta de outra pessoa. */
  opts: { companheiroDeTrajeto?: boolean } = {},
) {
  if (sos.TriggeredByUserId === userId) return;
  const familyIds = await activeFamiliesOf(sos.TriggeredByUserId);
  if (sos.FamilyId && !familyIds.includes(sos.FamilyId)) familyIds.push(sos.FamilyId);
  if (familyIds.length > 0) {
    const membro = await prisma.family_members.findFirst({
      where: { FamilyId: { in: familyIds }, UserId: userId, Status: MEMBER_ACTIVE },
      select: { Id: true },
    });
    if (membro) return;
  }
  if (opts.companheiroDeTrajeto && (await tripMatesWhoAlertMe(userId)).includes(sos.TriggeredByUserId)) return;
  throw new AppError("SosNotFound", "Evento de SOS não encontrado.", 404);
}

export interface FamilySosMember {
  userId: string;
  role: number;
}

/**
 * Decide who among a family's members should be notified of an SOS, given
 * who's currently opted in to SosReceive (see consentService.whoReceivesFamilySos).
 * Pulled out as a pure function so the safety-critical part — the guardian
 * floor — has direct unit coverage without touching Prisma.
 *
 * Two rules, applied in order:
 *  1. Opt-in wins: anyone in `optedInIds` receives it (this already defaults
 *     to true for members who never touched the toggle).
 *  2. Non-silenceable floor: if the triggerer holds a managed/dependent role
 *     (child/elder/dependent) in this family, every admin/guardian receives
 *     the alert regardless of their own SosReceive preference — a guardian's
 *     own notification setting must never be able to hide a ward's emergency
 *     from them.
 * Everyone else (an opted-out adult peer, when the trigger isn't a dependent)
 * is suppressed — that's a deliberate, informed choice this function respects.
 */
export function resolveFamilySosRecipients(
  triggererId: string,
  members: FamilySosMember[],
  optedInIds: Set<string>,
): { recipientIds: string[]; suppressedIds: string[]; flooredIds: string[] } {
  const triggererRole = members.find((m) => m.userId === triggererId)?.role;
  const isDependentTrigger = triggererRole !== undefined && DEPENDENT_ROLES.has(triggererRole);
  const guardianIds = new Set(
    members.filter((m) => m.userId !== triggererId && MANAGEMENT_ROLES.has(m.role)).map((m) => m.userId),
  );
  const candidateIds = members.map((m) => m.userId).filter((id) => id && id !== triggererId);

  const suppressedIds: string[] = [];
  const flooredIds: string[] = [];
  const recipientIds = candidateIds.filter((id) => {
    if (optedInIds.has(id)) return true;
    if (isDependentTrigger && guardianIds.has(id)) {
      flooredIds.push(id);
      return true;
    }
    suppressedIds.push(id);
    return false;
  });
  return { recipientIds, suppressedIds, flooredIds };
}

/**
 * [resolveFamilySosRecipients] over every family of the triggerer. Each person is
 * listed once, under the first family that notifies them (no double siren), and
 * counts as suppressed only when NO family notifies them.
 */
export function resolveSosRecipients(
  triggererId: string,
  families: { familyId: string; members: FamilySosMember[] }[],
  optedInIds: Set<string>,
) {
  const notified = new Set<string>();
  const suppressed = new Set<string>();
  const floored = new Set<string>();
  const byFamily = families.map(({ familyId, members }) => {
    const r = resolveFamilySosRecipients(triggererId, members, optedInIds);
    r.suppressedIds.forEach((id) => suppressed.add(id));
    r.flooredIds.forEach((id) => floored.add(id));
    const recipientIds = [...new Set(r.recipientIds)].filter((id) => !notified.has(id));
    recipientIds.forEach((id) => notified.add(id));
    return { familyId, recipientIds };
  });
  return {
    byFamily,
    recipientIds: [...notified],
    suppressedIds: [...suppressed].filter((id) => !notified.has(id)),
    flooredIds: [...floored],
  };
}
