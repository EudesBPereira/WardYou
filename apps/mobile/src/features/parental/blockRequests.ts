import { apiClient } from "@/services/api/client";
import * as AppBlock from "@modules/app-block";
import type { PendingBlockRequest } from "@modules/app-block";

/** Older than this, the child has moved on: "+30 min" asked at lunch must not
 *  reach the guardian at night because the phone had no network. */
const EXPIRES_MS = 2 * 60 * 60_000;

let running = false;

async function send(item: PendingBlockRequest, childUserId: string): Promise<void> {
  if (item.type === "access" && item.packageName) {
    await apiClient.post("/api/v1/parental/request-app-access", {
      packageName: item.packageName,
      label: item.label,
    });
  } else if (item.type === "extra" && item.minutes && item.minutes > 0) {
    await apiClient.post("/api/v1/parental/extra-time/request", {
      childUserId,
      requestedMinutes: item.minutes,
    });
  }
}

/** A refusal (4xx) will not change by asking again; no network or a 5xx might. */
function isFinal(e: unknown): boolean {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 401 && status !== 429;
}

/**
 * Sends what the block panel queued. Each request leaves the phone's queue only
 * after the server answered, so whoever calls next (poke, app open, headless
 * task, location task) picks up exactly what is still missing.
 */
export async function sendBlockRequests(childUserId: string): Promise<void> {
  if (running) return;
  running = true;
  const tried = new Set<string>();
  try {
    // Loops because a second tap may arrive while the first is on its way.
    for (;;) {
      const item = AppBlock.pendingRequests().find((r) => !tried.has(r.id));
      if (!item) return;
      tried.add(item.id);
      // Negated so an entry without `at`/`id` (queued by an older APK) also leaves.
      if (!(Date.now() - item.at <= EXPIRES_MS)) {
        AppBlock.ackPendingRequest(item.id ?? "");
        continue;
      }
      try {
        await send(item, childUserId);
        AppBlock.ackPendingRequest(item.id);
        AppBlock.nativeLog("wardyou-parental", `pedido do painel ENTREGUE tipo=${item.type}`);
      } catch (e) {
        const final = isFinal(e);
        if (final) AppBlock.ackPendingRequest(item.id);
        AppBlock.nativeLog(
          "wardyou-parental",
          `pedido do painel FALHOU tipo=${item.type} ${final ? "recusado pelo servidor" : "fica na fila"}`,
        );
      }
    }
  } finally {
    running = false;
  }
}
