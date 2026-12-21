import { randomUUID } from "node:crypto";
import { withAdvisoryLock } from "../lib/dbLock.js";
import { AUDIT_ACTION, AUDIT_SOURCE, type AuditSourceName } from "./auditService.js";

const CLAIM_WINDOW_MS = 36 * 60 * 60_000;

/**
 * True for exactly one caller per `key`: the memory of "this notice already went
 * out", kept in audit_logs (the schema is frozen) so it survives restarts and
 * the overlap of two revisions during a deploy. Throws if it cannot be recorded:
 * without the record the notice would repeat on every tick.
 */
export async function claimOnce(key: string, actorUserId: string, source: AuditSourceName): Promise<boolean> {
  return withAdvisoryLock(`claim:${key}`, async (tx) => {
    const seen = await tx.audit_logs.findFirst({
      where: {
        ActorUserId: actorUserId,
        Action: AUDIT_ACTION.SchedulerNoticeSent,
        CreatedAt: { gte: new Date(Date.now() - CLAIM_WINDOW_MS) },
        MetadataJson: { path: ["key"], equals: key },
      },
      select: { Id: true },
    });
    if (seen) return false;
    await tx.audit_logs.create({
      data: {
        Id: randomUUID(),
        ActorUserId: actorUserId,
        Action: AUDIT_ACTION.SchedulerNoticeSent,
        SourceType: AUDIT_SOURCE[source],
        CreatedAt: new Date(),
        MetadataJson: { key },
      },
    });
    return true;
  });
}
