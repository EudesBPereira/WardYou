import { prisma } from "../db.js";
import { AUDIT_ACTION } from "./auditService.js";

/**
 * Retencao (D8, LGPD art. 6 III e 16): o que nao precisa existir deixa de existir.
 *
 *  - location_events        30 dias   (as do SOS: 12 meses — historico do alerta)
 *  - refresh_tokens         expirados/revogados ha mais de 30 dias
 *  - audit_logs             12 meses  (cobre os 6 meses minimos do registro de
 *                           acesso do Marco Civil, art. 15, que vive na propria auditoria)
 *  - app_usage_summaries    90 dias
 *  - extra_time_requests    12 meses
 *
 * Idempotente: pode rodar a qualquer hora e quantas vezes quiser.
 */

const DAY_MS = 24 * 60 * 60_000;
const BATCH = 5_000;
const MAX_BATCHES_PER_TABLE = 400; // trava de seguranca: ate 2 milhoes de linhas por rodada

export interface RetentionCutoffs {
  locationEvents: Date;
  sosLocation: Date;
  tokens: Date;
  audit: Date;
  usage: Date;
  extraTime: Date;
}

export function retentionCutoffs(now: Date): RetentionCutoffs {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
  return {
    locationEvents: ago(30),
    sosLocation: ago(365),
    tokens: ago(30),
    audit: ago(365),
    usage: ago(90),
    extraTime: ago(365),
  };
}

export interface RetentionResult {
  locationEvents: number;
  sosLocationsReleased: number;
  refreshTokens: number;
  auditLogs: number;
  auditScrubbed: number;
  appUsageSummaries: number;
  extraTimeRequests: number;
}

/** Repete `step` (que devolve quantas linhas apagou) ate esvaziar ou bater o teto. */
async function drain(step: () => Promise<number>): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES_PER_TABLE; i++) {
    const n = await step();
    total += n;
    if (n < BATCH) break;
  }
  return total;
}

export async function runRetention(now: Date = new Date()): Promise<RetentionResult> {
  const c = retentionCutoffs(now);

  // SOS antigo perde a posicao (a linha do SOS fica, sem coordenadas); so depois
  // as posicoes velhas deixam de estar referenciadas e podem ser apagadas.
  const released = await prisma.sos_events.updateMany({
    where: { TriggeredAt: { lt: c.sosLocation }, LocationEventId: { not: null } },
    data: { LocationEventId: null },
  });

  const locationEvents = await drain(() =>
    prisma.$executeRaw`
      DELETE FROM location_events
       WHERE "Id" IN (
         SELECT le."Id" FROM location_events le
          WHERE le."ReceivedAt" < ${c.locationEvents}
            AND NOT EXISTS (SELECT 1 FROM sos_events s WHERE s."LocationEventId" = le."Id")
          LIMIT ${BATCH})`,
  );

  const refreshTokens = await prisma.refresh_tokens.deleteMany({
    where: { OR: [{ ExpiresAt: { lt: c.tokens } }, { RevokedAt: { lt: c.tokens } }] },
  });

  // O cadastro pelo Google e a unica pista de que a conta nao tem senha (ver
  // accountDeletionService.isGoogleOnlyAccount): essa linha so perde o IP e o resto.
  const registered = AUDIT_ACTION.UserRegistered;
  const auditLogs = await drain(() =>
    prisma.$executeRaw`
      DELETE FROM audit_logs
       WHERE "Id" IN (
         SELECT "Id" FROM audit_logs
          WHERE "CreatedAt" < ${c.audit}
            AND NOT ("Action" = ${registered} AND "MetadataJson"::jsonb ->> 'loginMethod' IS NOT NULL)
          LIMIT ${BATCH})`,
  );
  const auditScrubbed = await prisma.$executeRaw`
    UPDATE audit_logs
       SET "MetadataJson" = jsonb_build_object('loginMethod', "MetadataJson"::jsonb ->> 'loginMethod')
     WHERE "Action" = ${registered}
       AND "CreatedAt" < ${c.audit}
       AND "MetadataJson"::jsonb ->> 'loginMethod' IS NOT NULL
       AND ("MetadataJson"::jsonb - 'loginMethod') <> '{}'::jsonb`;

  const usage = await prisma.app_usage_summaries.deleteMany({ where: { UsageDate: { lt: c.usage } } });
  const extra = await prisma.extra_time_requests.deleteMany({ where: { RequestedAt: { lt: c.extraTime } } });

  return {
    locationEvents,
    sosLocationsReleased: released.count,
    refreshTokens: refreshTokens.count,
    auditLogs,
    auditScrubbed,
    appUsageSummaries: usage.count,
    extraTimeRequests: extra.count,
  };
}

// ── Gatilho: scheduler + piso de frequencia ────────────────────────────────

const MIN_INTERVAL_MS = 23 * 60 * 60_000;
/** Depois do boot espera um pouco: nao compete com o pico de requests do cold start. */
const BOOT_DELAY_MS = 2 * 60_000;
const startedAt = Date.now();
let lastRunAt = 0;
let running = false;

export function isRetentionDue(nowMs: number, lastMs: number, startMs: number): boolean {
  if (nowMs - startMs < BOOT_DELAY_MS) return false;
  return nowMs - lastMs >= MIN_INTERVAL_MS;
}

/**
 * Chamado pelo tick do scheduler. Roda no maximo 1x a cada 23 h por processo e
 * uma vez logo depois de cada boot (com `min-replicas 0` o processo sobe e
 * morre, entao "depois do boot" e o unico gatilho garantido). Loga o resultado.
 */
export async function maybeRunRetention(): Promise<void> {
  if (running || !isRetentionDue(Date.now(), lastRunAt, startedAt)) return;
  running = true;
  try {
    const result = await runRetention();
    lastRunAt = Date.now();
    console.info("[retention]", JSON.stringify(result));
  } catch (err) {
    // Nao marca lastRunAt: tenta de novo no proximo tick.
    console.error("[retention] falhou:", err instanceof Error ? err.message : err);
  } finally {
    running = false;
  }
}
