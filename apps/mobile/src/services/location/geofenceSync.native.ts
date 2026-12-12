import {
  nativeLog,
  syncGeofences,
  setGeofenceRemote,
  clearGeofenceRemote,
  geofenceRemoteExpiresAt,
} from "@modules/app-block";
import { env } from "@/lib/env";
import { storage } from "@/lib/storage";
import { apiClient } from "@/services/api/client";
import { fetchZones } from "@/features/zones/queries";
import { getCurrentPosition } from "./locationService";
import { planGeofences, planSignature, type PlanZone } from "./geofencePlan";

/**
 * Alertas de zona pela Geofencing API do Play Services (Android), no lugar de
 * depender do foreground service de presenca (que a Play deixa de aceitar para
 * geofencing em 2027-01-27 -- docs/store/google-play-readiness.md, R1).
 *
 * Quem faz o que:
 *  - AQUI (JS, app aberto OU tarefa headless "zones-sync"): decide QUAIS cercas
 *    e garante a credencial escopada do nativo. Nao decide dentro/fora.
 *  - NATIVO (AppBlockGeofence.kt): registra as cercas e, na transicao, com o app
 *    fechado, relata UMA posicao fresca.
 *  - SERVIDOR (recordLocation -> zoneService.evaluateLocation): decide
 *    dentro/fora com histerese e manda o push. Nada novo la alem do token.
 *
 * Log: tag `wardyou-geofence` (a mesma do nativo), so contagens e resultados.
 */
const LOG = "wardyou-geofence";

/** Plano da ultima sincronizacao bem-sucedida: se mudou, manda um relato de linha de base. */
const SIGNATURE_KEY = "wardyou_geofence_signature";
/** "1" enquanto os portoes (consentimento + "o tempo todo") deixam as cercas armadas;
 *  lido pela tarefa headless, que NAO consegue medir permissao/consentimento sozinha. */
const ARMED_KEY = "wardyou_geofence_armed";
/** Renova o token do nativo quando faltam menos de 7 dos 30 dias. */
const TOKEN_RENEW_BEFORE_MS = 7 * 24 * 3_600_000;
const BASELINE_FIX_TIMEOUT_MS = 15_000;

interface GeofenceTokenResponse {
  token: string;
  expiresAt: string;
}

/** Garante um token valido no nativo. `false` = sem token utilizavel (cercas nao valem a pena). */
async function ensureRemoteToken(): Promise<boolean> {
  const left = geofenceRemoteExpiresAt() - Date.now();
  if (left > TOKEN_RENEW_BEFORE_MS) return true;
  try {
    const issued = await apiClient.post<GeofenceTokenResponse>("/api/v1/locations/geofence-token", {});
    const expiresAt = Date.parse(issued.expiresAt);
    if (!issued.token || !Number.isFinite(expiresAt)) throw new Error("resposta invalida");
    setGeofenceRemote(env.apiBaseUrl, issued.token, expiresAt);
    nativeLog(LOG, "token escopado entregue ao nativo");
    return true;
  } catch (e) {
    nativeLog(LOG, `token escopado NAO obtido: ${e instanceof Error ? e.name : "erro"}`);
    // Ainda ha um token antigo e nao vencido? Serve ate o proximo sync.
    return left > 0;
  }
}

/**
 * Relato de linha de base: o servidor so conhece dentro/fora depois de ver UMA
 * posicao (a primeira avaliacao so grava o estado). Sem isto, a primeira chegada
 * numa zona recem-criada seria "a linha de base" e nao avisaria. Melhor esforco.
 */
async function reportBaseline(): Promise<void> {
  try {
    const pos = await Promise.race([
      getCurrentPosition({ prompt: false }),
      new Promise<null>((r) => setTimeout(() => r(null), BASELINE_FIX_TIMEOUT_MS)),
    ]);
    if (!pos) {
      nativeLog(LOG, "linha de base: sem posicao agora");
      return;
    }
    await apiClient.post("/api/v1/locations", {
      latitude: pos.latitude,
      longitude: pos.longitude,
      accuracyMeters: pos.accuracy,
    });
    nativeLog(LOG, "linha de base reportada");
  } catch (e) {
    nativeLog(LOG, `linha de base falhou: ${e instanceof Error ? e.name : "erro"}`);
  }
}

export interface SyncInput {
  zones: PlanZone[];
  userId: string | null | undefined;
  /** Os portoes (sessao + consentimento + "o tempo todo") deixam armar? false = desarma tudo. */
  active: boolean;
}

/** Registra (ou remove) as cercas desta conta. Nunca lanca. Devolve o resultado do nativo. */
export async function syncZoneGeofences({ zones, userId, active }: SyncInput): Promise<string> {
  try {
    await storage.setItem(ARMED_KEY, active ? "1" : "0");
    const plan = active ? planGeofences(zones, userId) : [];

    if (plan.length === 0) {
      const result = await syncGeofences("[]");
      if (!active) clearGeofenceRemote();
      await storage.setItem(SIGNATURE_KEY, "");
      nativeLog(LOG, `sync: ${active ? "sem zonas para este aparelho" : "desarmado"} -> ${result}`);
      return result;
    }

    if (!(await ensureRemoteToken())) {
      nativeLog(LOG, `sync: ${plan.length} cercas planejadas, mas sem token -- nao registradas`);
      return "no-token";
    }

    const result = await syncGeofences(JSON.stringify(plan));
    nativeLog(LOG, `sync: ${plan.length} cercas planejadas -> ${result}`);

    if (result.startsWith("registered")) {
      const signature = planSignature(plan);
      if ((await storage.getItem(SIGNATURE_KEY)) !== signature) {
        await storage.setItem(SIGNATURE_KEY, signature);
        void reportBaseline();
      }
    }
    return result;
  } catch (e) {
    nativeLog(LOG, `sync falhou: ${e instanceof Error ? e.name : "erro"}`);
    return "unavailable:erro";
  }
}

interface FamilySummary {
  id: string;
}

/**
 * Tarefa headless "zones-sync" (push silencioso apos mudanca de zona, app
 * fechado): rebusca as zonas e re-registra. Sem medir permissao/consentimento
 * aqui -- so age se o app, aberto, JA armou as cercas (ARMED_KEY); o nativo ainda
 * confere a permissao e recusa com "no-permission" se ela caiu.
 */
export async function refreshGeofencesFromServer(userId: string): Promise<void> {
  try {
    if ((await storage.getItem(ARMED_KEY)) !== "1") {
      nativeLog(LOG, "zones-sync ignorado: cercas desarmadas neste aparelho");
      return;
    }
    const families = await apiClient.get<FamilySummary[]>("/api/v1/families");
    const lists = await Promise.all(
      families.map((f) => fetchZones(f.id).catch(() => null)),
    );
    // Uma familia que falhou nao pode APAGAR as cercas dela: sem o conjunto
    // completo, melhor manter o que ja esta registrado ate a proxima abertura.
    if (lists.some((l) => l === null)) {
      nativeLog(LOG, "zones-sync: falha ao buscar zonas de uma familia -- mantendo as cercas atuais");
      return;
    }
    const zones: PlanZone[] = (lists as NonNullable<(typeof lists)[number]>[]).flat();
    await syncZoneGeofences({ zones, userId, active: true });
  } catch (e) {
    nativeLog(LOG, `zones-sync falhou: ${e instanceof Error ? e.name : "erro"}`);
  }
}
