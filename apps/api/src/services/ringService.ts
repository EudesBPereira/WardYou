import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { AppError } from "../lib/errors.js";
import { withAdvisoryLock } from "../lib/dbLock.js";
import { emitToUser } from "../realtime.js";
import { pushToUsersWithReport } from "./pushService.js";
import { writeAudit } from "./auditService.js";
import { canShareForRole } from "./consentService.js";
import { ROLE, STATUS } from "./familyRoles.js";
import {
  RING_ACK_RESULTS,
  RING_BURST_WINDOW_MS,
  RING_COOLDOWN_MS,
  RING_DURATION_SEC,
  RING_STATUS,
  RING_VALID_MS,
  REMOTE_COMMAND_RING,
  decideRing,
  retryAfterSeconds,
  ringViewStatus,
  statusForAck,
  type RingAckResult,
  type RingDenial,
} from "../lib/ringRules.js";

/**
 * "Sinal Alto" (ver lib/ringRules.ts para as regras e docs/launch/04-concorrencia.md).
 *
 * Fluxo: o responsavel pede o toque -> grava um `remote_commands` (livro-razao do
 * cooldown e do estado) -> push de DADOS em alta prioridade para o(s) Android do
 * alvo -> o aparelho toca e CONFIRMA (`ackRing`) -> o responsavel ve o resultado
 * (realtime `DeviceRingResult` + `getLastRing`).
 *
 * So Android toca: o iOS nao deixa um app tocar em volume alto, no silencioso, a
 * partir de um push silencioso. Em vez de "enviar" e nao acontecer nada, o pedido
 * falha com RING_PLATFORM_UNSUPPORTED.
 */

const RING_PLATFORMS = ["android"];

const DENIALS: Record<RingDenial, { code: string; status: number; message: string }> = {
  NOT_MEMBER: { code: "FamilyNotFound", status: 404, message: "Família não encontrada para o usuário." },
  NOT_MANAGER: { code: "InsufficientRole", status: 403, message: "Apenas administradores ou responsáveis podem tocar o aparelho de um membro." },
  SELF: { code: "RING_SELF", status: 400, message: "Você não pode tocar o seu próprio aparelho." },
  TARGET_NOT_MEMBER: { code: "FamilyMemberNotFound", status: 404, message: "O usuário informado não pertence a esta família." },
  CONSENT_REQUIRED: { code: "RING_CONSENT_REQUIRED", status: 403, message: "O consentimento \"Status do dispositivo\" não está ativo para este membro." },
  COOLDOWN: { code: "RING_COOLDOWN", status: 429, message: "Aguarde antes de tocar este aparelho de novo." },
  BURST_LIMIT: { code: "RING_LIMIT", status: 429, message: "Muitos toques seguidos neste aparelho. Tente de novo mais tarde." },
};

function throwDenied(reason: RingDenial, retryAfterMs?: number): never {
  const d = DENIALS[reason];
  const msg = retryAfterMs ? `${d.message} (${retryAfterSeconds(retryAfterMs)} s)` : d.message;
  throw new AppError(d.code, msg, d.status);
}

function resultOf(payload: unknown): string | null {
  const r = (payload as { result?: unknown } | null)?.result;
  return typeof r === "string" ? r : null;
}

/** Nome que a familia usa para o responsavel (apelido nesta familia, senao o nome da conta). */
async function callerName(familyId: string, userId: string): Promise<string> {
  const m = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: userId },
    select: { DisplayName: true, users: { select: { FullName: true } } },
  });
  return (m?.DisplayName?.trim() || m?.users?.FullName?.trim() || "").slice(0, 60);
}

export async function requestRing(actorUserId: string, familyId: string, targetUserId: string) {
  const [actor, target] = await Promise.all([
    prisma.family_members.findFirst({ where: { FamilyId: familyId, UserId: actorUserId, Status: STATUS.active }, select: { Role: true } }),
    prisma.family_members.findFirst({ where: { FamilyId: familyId, UserId: targetUserId, Status: STATUS.active }, select: { Role: true } }),
  ]);
  const consent = target ? await canShareForRole(familyId, targetUserId, target.Role, "DeviceStatus") : false;

  // Trava por ALVO: dois toques simultaneos (dois responsaveis, ou um duplo toque)
  // passariam juntos pelo cooldown se lessem o livro-razao antes de qualquer um gravar.
  const ring = await withAdvisoryLock(`ring:${targetUserId}`, async (tx) => {
    const now = new Date();
    const since = new Date(now.getTime() - RING_BURST_WINDOW_MS);
    const recent = await tx.remote_commands.findMany({
      // Toque que FALHOU em chegar nao gasta o cooldown: o responsavel tem que poder tentar de novo.
      where: { TargetUserId: targetUserId, CommandType: REMOTE_COMMAND_RING, CreatedAt: { gte: since }, Status: { not: RING_STATUS.failed } },
      select: { CreatedAt: true },
    });
    const decision = decideRing({
      actorRole: actor?.Role ?? null,
      targetRole: target?.Role ?? null,
      actorIsTarget: actorUserId === targetUserId,
      consent,
      recentRingsMs: recent.map((r) => r.CreatedAt.getTime()),
      nowMs: now.getTime(),
    });
    if (!decision.ok) throwDenied(decision.reason, decision.retryAfterMs);

    // So Android toca. Conta ANTES de gravar: um pedido que nao tem como acontecer
    // nao pode consumir o cooldown nem aparecer como "enviado".
    const devices = await tx.devices.findMany({
      where: { UserId: targetUserId, IsActive: true, PushToken: { not: null } },
      select: { Platform: true },
    });
    if (devices.length === 0) {
      throw new AppError("RING_NO_DEVICE", "Este membro não tem um aparelho com notificações ativas.", 409);
    }
    if (!devices.some((d) => RING_PLATFORMS.includes(d.Platform.trim().toLowerCase()))) {
      throw new AppError("RING_PLATFORM_UNSUPPORTED", "O aparelho deste membro não suporta o toque remoto (só Android).", 409);
    }

    return tx.remote_commands.create({
      data: {
        Id: randomUUID(),
        RequestedByUserId: actorUserId,
        TargetUserId: targetUserId,
        CommandType: REMOTE_COMMAND_RING,
        Status: RING_STATUS.pending,
        CreatedAt: now,
        ExpiresAt: new Date(now.getTime() + RING_VALID_MS),
        PayloadJson: { familyId, durationSec: RING_DURATION_SEC },
      },
    });
  });

  // Efeitos colaterais DEPOIS da trava (ver lib/dbLock.ts).
  const fromName = await callerName(familyId, actorUserId);
  const report = await pushToUsersWithReport(
    [targetUserId],
    {
      title: "", // dataOnly: o aparelho monta a notificacao (idioma dele); isto e ignorado
      body: "",
      dataOnly: true,
      ttlSeconds: Math.floor(RING_VALID_MS / 1000),
      data: {
        type: "ring-device",
        ringId: ring.Id,
        fromName,
        familyId,
        durationSec: String(RING_DURATION_SEC),
        sentAt: String(ring.CreatedAt.getTime()),
        expiresAt: String(ring.ExpiresAt.getTime()),
      },
    },
    { platforms: RING_PLATFORMS },
  );

  // RESULTADO, nao intencao: o log diz quantos aparelhos o FCM aceitou.
  console.log(
    `[ring] ${ring.Id} alvo=${targetUserId} aparelhos=${report.devices} aceitos=${report.accepted} falhas=${report.failed} semProvedor=${report.skipped} tokenInvalido=${report.invalidated}`,
  );

  const accepted = report.accepted > 0;
  if (!accepted) {
    await prisma.remote_commands.updateMany({
      where: { Id: ring.Id, Status: RING_STATUS.pending },
      data: { Status: RING_STATUS.failed, CompletedAt: new Date(), PayloadJson: { familyId, durationSec: RING_DURATION_SEC, result: "push_failed", push: { ...report } } },
    });
  }
  await writeAudit({
    actorUserId,
    action: "DeviceRingRequested",
    sourceType: "Command",
    targetUserId,
    familyId,
    metadata: { ringId: ring.Id, devices: report.devices, accepted: report.accepted, failed: report.failed },
  });

  if (!accepted) {
    const unconfigured = report.skipped > 0 && report.failed === 0;
    throw new AppError(
      unconfigured ? "RING_PUSH_UNAVAILABLE" : "RING_PUSH_FAILED",
      unconfigured ? "O envio de notificações não está disponível agora." : "Não foi possível enviar o toque ao aparelho. Tente de novo.",
      502,
    );
  }
  return { ringId: ring.Id, status: "pending" as const, devices: report.accepted, requestedAt: ring.CreatedAt.toISOString() };
}

/**
 * Confirmacao do APARELHO ALVO. So o dono do aparelho (TargetUserId) confirma.
 * Idempotente e tolerante a varios aparelhos: um "tocou" nunca e rebaixado por um
 * "falhou" de outro aparelho; "dismissed" (a pessoa tocou em Parar) so registra a hora.
 */
export async function ackRing(userId: string, ringId: string, result: string) {
  if (!(RING_ACK_RESULTS as readonly string[]).includes(result)) {
    throw new AppError("ValidationError", "Resultado de toque inválido.", 400);
  }
  const res = result as RingAckResult;
  const cmd = await prisma.remote_commands.findFirst({
    where: { Id: ringId, TargetUserId: userId, CommandType: REMOTE_COMMAND_RING },
  });
  if (!cmd) throw new AppError("RingNotFound", "Toque não encontrado.", 404);

  const now = new Date();
  const prev = (cmd.PayloadJson as Record<string, unknown> | null) ?? {};
  const next = statusForAck(res);
  let changed = false;
  if (next === null) {
    await prisma.remote_commands.update({ where: { Id: cmd.Id }, data: { PayloadJson: { ...prev, dismissedAt: now.toISOString() } } });
    changed = true;
  } else if (next === RING_STATUS.rang) {
    // Vence qualquer estado anterior (inclusive "falhou" de outro aparelho).
    const r = await prisma.remote_commands.updateMany({
      where: { Id: cmd.Id, Status: { not: RING_STATUS.rang } },
      data: { Status: RING_STATUS.rang, CompletedAt: now, PayloadJson: { ...prev, result: res } },
    });
    changed = r.count > 0;
  } else {
    // Falha so vale se ainda ninguem tocou.
    const r = await prisma.remote_commands.updateMany({
      where: { Id: cmd.Id, Status: RING_STATUS.pending },
      data: { Status: RING_STATUS.failed, CompletedAt: now, PayloadJson: { ...prev, result: res } },
    });
    changed = r.count > 0;
  }

  console.log(`[ring] ack ${cmd.Id} alvo=${userId} resultado=${res} aplicado=${changed}`);
  if (changed) {
    emitToUser(cmd.RequestedByUserId, "DeviceRingResult", {
      ringId: cmd.Id,
      targetUserId: userId,
      result: res,
      at: now.toISOString(),
    });
    await writeAudit({
      actorUserId: userId,
      action: "DeviceRingResult",
      sourceType: "Command",
      targetUserId: userId,
      metadata: { ringId: cmd.Id, result: res },
    });
  }
  return { ringId: cmd.Id, result: res };
}

/** Ultimo toque neste membro (por qualquer responsavel) + quanto falta do cooldown. So admin/responsavel. */
export async function getLastRing(actorUserId: string, familyId: string, targetUserId: string) {
  const actor = await prisma.family_members.findFirst({
    where: { FamilyId: familyId, UserId: actorUserId, Status: STATUS.active },
    select: { Role: true },
  });
  if (!actor) throw new AppError("FamilyNotFound", "Família não encontrada para o usuário.", 404);
  if (actor.Role !== ROLE.admin && actor.Role !== ROLE.guardian) throw new AppError("InsufficientRole", DENIALS.NOT_MANAGER.message, 403);

  const now = Date.now();
  const last = await prisma.remote_commands.findFirst({
    where: { TargetUserId: targetUserId, CommandType: REMOTE_COMMAND_RING },
    orderBy: { CreatedAt: "desc" },
  });
  if (!last || (last.PayloadJson as { familyId?: string } | null)?.familyId !== familyId) {
    return { ringId: null, status: null, retryAfterSeconds: 0 };
  }
  const payload = (last.PayloadJson as Record<string, unknown> | null) ?? {};
  const status = ringViewStatus({ status: last.Status, result: resultOf(last.PayloadJson), createdAtMs: last.CreatedAt.getTime(), nowMs: now });
  // Cooldown restante = o mesmo calculo do pedido (toque falho nao conta).
  const counts = last.Status !== RING_STATUS.failed;
  const wait = counts ? last.CreatedAt.getTime() + RING_COOLDOWN_MS - now : 0;
  return {
    ringId: last.Id,
    status,
    requestedAt: last.CreatedAt.toISOString(),
    requestedByMe: last.RequestedByUserId === actorUserId,
    completedAt: last.CompletedAt?.toISOString() ?? null,
    dismissedAt: typeof payload.dismissedAt === "string" ? payload.dismissedAt : null,
    retryAfterSeconds: wait > 0 ? retryAfterSeconds(wait) : 0,
  };
}
