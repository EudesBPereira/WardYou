import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { resumeTripTrackingFromPush } from "@/services/location/tripLocationTracking";
import { fullParentalSync, PARENTAL_LOG, releaseFromPush } from "@/features/parental/enforcement";
import * as AppBlock from "@modules/app-block";
import { refreshGeofencesFromServer } from "@/services/location/geofenceSync";
import { useSession } from "@/stores/session";
import { handleRingPush } from "@/features/ring/ringDevice";

// Headless handler for silent FCM data messages (no notification block). The
// server sends `{ type: "trip-resume" }` when this member has an active trip
// someone is watching but their device stopped transmitting — the task
// restarts the location service without any user interaction, even with the
// app killed. Runs in the same headless JS context as the location task.

const TASK_NAME = "wardyou-push-background";

/** The payload shape varies across expo-notifications versions/platforms —
 *  hunt for our `type` field wherever the FCM data ended up. */
function extractField(raw: unknown, field: string): string | null {
  const seen = new Set<unknown>();
  const walk = (node: unknown, depth: number): string | null => {
    if (!node || typeof node !== "object" || depth > 4 || seen.has(node)) return null;
    seen.add(node);
    const obj = node as Record<string, unknown>;
    const value = obj[field];
    if (typeof value === "string") return value;
    // Some paths deliver the FCM data JSON-encoded under `body`/`dataString`.
    for (const key of ["body", "dataString"]) {
      const v = obj[key];
      if (typeof v === "string" && v.startsWith("{")) {
        try {
          const t = walk(JSON.parse(v), depth + 1);
          if (t) return t;
        } catch {
          /* not JSON */
        }
      }
    }
    for (const v of Object.values(obj)) {
      const t = walk(v, depth + 1);
      if (t) return t;
    }
    return null;
  };
  return walk(raw, 0);
}

TaskManager.defineTask(TASK_NAME, async ({ data, error }) => {
  if (error) return;
  const type = extractField(data, "type");
  if (type === "ring-device") {
    // "Sinal Alto": um responsavel esta tocando este aparelho. Toca em volume
    // alto (STREAM_ALARM) mesmo no silencioso e confirma ao servidor.
    try {
      await handleRingPush(data);
    } catch {
      /* o som ja foi tentado/logado la dentro; nada a fazer aqui */
    }
  } else if (type === "trip-resume") {
    await resumeTripTrackingFromPush();
  } else if (type === "parental-release") {
    await releaseFromPush(extractField(data, "childUserId")).catch(() => {});
  } else if (type === "parental-sync") {
    // Guardian changed the policy/rules: re-sync enforcement NOW, even with
    // the app killed. In headless the session store starts empty — hydrate it
    // from SecureStore so apiClient has the access token.
    // Cada saida loga o RESULTADO com a tag wardyou-parental: a tarefa terminou
    // em ~300ms num teste de campo e nao havia como saber se sincronizou.
    const startedAt = Date.now();
    try {
      await useSession.getState().hydrate();
      const userId = useSession.getState().session?.userId;
      if (!userId) {
        AppBlock.nativeLog(PARENTAL_LOG, "push parental-sync: SEM sessao apos hydrate -- nada sincronizado");
      } else {
        AppBlock.nativeLog(PARENTAL_LOG, "push parental-sync: sessao ok, sincronizando");
        await fullParentalSync(userId);
        AppBlock.nativeLog(PARENTAL_LOG, `push parental-sync: fullParentalSync terminou em ${Date.now() - startedAt}ms`);
      }
    } catch (e) {
      /* best-effort — the 60s loop catches up next app open */
      AppBlock.nativeLog(PARENTAL_LOG, `push parental-sync: EXCECAO ${e instanceof Error ? e.name : "erro"}`);
    }
  } else if (type === "zones-sync") {
    // A guardian changed the family's zones: re-register this device's
    // geofences (Geofencing API) even with the app killed, so a new zone
    // alerts without anyone opening the app on this phone.
    try {
      await useSession.getState().hydrate();
      const userId = useSession.getState().session?.userId;
      if (userId) await refreshGeofencesFromServer(userId);
    } catch {
      /* best-effort — useGeofenceSync catches up next app open */
    }
  }
});

/** Register the headless push task (call once at app start; idempotent). */
export function registerPushBackgroundTask(): void {
  Notifications.registerTaskAsync(TASK_NAME).catch(() => {
    /* push not available on this build — fine */
  });
}
