import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";

// AuditAction / AuditSourceType (legacy domain enums).
export const AUDIT_ACTION = {
  SosTriggered: 5,
  SosAcknowledged: 6,
  SosClosed: 7,
  ConsentGranted: 9,
  ConsentRevoked: 10,
  FamilyInviteCreated: 11,
  FamilyInviteAccepted: 12,
  ExtraTimeRequested: 18,
  ExtraTimeApproved: 19,
  ExtraTimeRejected: 20,
  ParentalPolicyUpdated: 22,
  UserRegistered: 25,
  UserLoggedIn: 26,
  UserLoggedOut: 27,
  DeviceRegistered: 28,
  DeviceRemoved: 30,
  FamilyCreated: 31,
  AccountDeletionRequested: 34,
  UserDataExportRequested: 35,
  AllConsentsRevoked: 36,
  // App-level actions added by the Node API (above the legacy enum range).
  PasswordResetRequested: 40,
  PasswordReset: 41,
  ElderCheckIn: 42,
  ParentalTemporaryAllow: 43,
  ParentalTemporaryAllowCleared: 44,
  ElderMedicationTaken: 45,
  ParentalAppAccessRequested: 46,
  ParentalProtectionDisabled: 47,
  ParentalAppAccessResolved: 48,
  SosExpired: 49,
  SosReminderSent: 50,
  // Registro de acesso (Marco Civil art. 15): renovacao de sessao, no maximo 1/h por usuario.
  UserTokenRefreshed: 51,
  // Ultimo estado de protecao reportado por aparelho (A2/K6) — serve de memoria
  // da transicao para detectar "ligado -> desligado" sobrevivendo a restart.
  ProtectionStatusChanged: 52,
  AccountDeleted: 53,
  ChildSilenceAlerted: 54,
  // Emissao do token escopado que o servico nativo do antifurto usa para disparar o SOS.
  AntifurtoTokenIssued: 55,
  // "Sinal Alto": responsavel tocou o aparelho de um membro / o aparelho confirmou o resultado.
  DeviceRingRequested: 56,
  DeviceRingResult: 57,
  // Memoria do agendador ("este aviso ja saiu"); ver claimService.ts. Nunca e acao do usuario.
  SchedulerNoticeSent: 58,
  FamilyMemberRemoved: 59,
  FamilyMemberLeft: 60,
  // The child's phone accepted an offline release code (see lib/offlineKey.ts).
  OfflineReleaseUsed: 61,
} as const;
export type AuditActionName = keyof typeof AUDIT_ACTION;
const ACTION_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(AUDIT_ACTION).map(([k, v]) => [v, k]),
);

export const AUDIT_SOURCE = {
  Auth: 1,
  Family: 2,
  Consent: 3,
  Location: 4,
  Sos: 5,
  Travel: 6,
  Parental: 7,
  Device: 8,
  Command: 9,
  Privacy: 10,
  Elder: 11,
} as const;
export type AuditSourceName = keyof typeof AUDIT_SOURCE;

export interface WriteAuditInput {
  actorUserId: string;
  action: AuditActionName;
  sourceType: AuditSourceName;
  targetUserId?: string | null;
  familyId?: string | null;
  deviceId?: string | null;
  metadata?: Record<string, unknown>;
}

/** Best-effort audit write — never throws (auditing must not break the action). */
export async function writeAudit(
  input: WriteAuditInput,
  // Dentro de uma transacao/trava (lib/dbLock.ts) a gravacao tem que usar a mesma
  // conexao (tx); passar o "prisma" global la dentro abre outra conexao.
  db: Pick<Prisma.TransactionClient, "audit_logs"> = prisma,
): Promise<void> {
  try {
    await db.audit_logs.create({
      data: {
        Id: randomUUID(),
        ActorUserId: input.actorUserId,
        TargetUserId: input.targetUserId ?? null,
        Action: AUDIT_ACTION[input.action],
        SourceType: AUDIT_SOURCE[input.sourceType],
        FamilyId: input.familyId ?? null,
        DeviceId: input.deviceId ?? null,
        CreatedAt: new Date(),
        MetadataJson: input.metadata ? (input.metadata as object) : undefined,
      },
    });
  } catch (err) {
    // Auditoria nao pode quebrar a acao, mas uma falha invisivel e pior: loga
    // (sem metadata, que pode ter dado pessoal).
    console.error("[audit] falha ao gravar", input.action, err instanceof Error ? err.message : err);
  }
}

interface AuditRow {
  Id: string;
  ActorUserId: string;
  TargetUserId: string | null;
  Action: number;
  SourceType: number;
  FamilyId: string | null;
  DeviceId: string | null;
  CreatedAt: Date;
  MetadataJson: unknown;
}
const SOURCE_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(AUDIT_SOURCE).map(([k, v]) => [v, k]),
);

function mapLog(l: AuditRow) {
  return {
    id: l.Id,
    actorUserId: l.ActorUserId,
    targetUserId: l.TargetUserId,
    action: ACTION_NAMES[l.Action] ?? String(l.Action),
    sourceType: SOURCE_NAMES[l.SourceType] ?? String(l.SourceType),
    familyId: l.FamilyId,
    deviceId: l.DeviceId,
    createdAt: l.CreatedAt.toISOString(),
    metadata: l.MetadataJson ?? null,
  };
}

interface Query {
  page?: number;
  pageSize?: number;
}
function paging(q: Query) {
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, q.pageSize ?? 20));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

/** Acoes de infraestrutura que existem so como evidencia (nao sao "acesso aos meus dados"). */
const HIDDEN_FROM_USER_LISTS = [
  AUDIT_ACTION.UserTokenRefreshed,
  AUDIT_ACTION.ProtectionStatusChanged,
  AUDIT_ACTION.SchedulerNoticeSent,
];

/** Events where the user is the *target* (who accessed my data). */
export async function getMyDataAccess(userId: string, q: Query) {
  const { page, pageSize, skip } = paging(q);
  const where = { TargetUserId: userId, Action: { notIn: HIDDEN_FROM_USER_LISTS } };
  const [items, total] = await Promise.all([
    prisma.audit_logs.findMany({ where, orderBy: { CreatedAt: "desc" }, skip, take: pageSize }),
    prisma.audit_logs.count({ where }),
  ]);
  return { items: items.map(mapLog), page, pageSize, total };
}

/** The user's own actions. */
export async function getActions(userId: string, q: Query) {
  const { page, pageSize, skip } = paging(q);
  const where = { ActorUserId: userId, Action: { notIn: HIDDEN_FROM_USER_LISTS } };
  const [items, total] = await Promise.all([
    prisma.audit_logs.findMany({ where, orderBy: { CreatedAt: "desc" }, skip, take: pageSize }),
    prisma.audit_logs.count({ where }),
  ]);
  return { items: items.map(mapLog), page, pageSize, total };
}

export async function getById(userId: string, auditLogId: string) {
  const log = await prisma.audit_logs.findFirst({ where: { Id: auditLogId } });
  if (!log) throw new AppError("AuditLogNotFound", "Registro de auditoria não encontrado.", 404);
  if (log.ActorUserId !== userId && log.TargetUserId !== userId) {
    throw new AppError("Forbidden", "Você não tem acesso a este registro.", 403);
  }
  return mapLog(log);
}
