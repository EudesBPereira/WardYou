import { Platform } from "react-native";
import * as Battery from "expo-battery";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import {
  nativeLog,
  getAccessibilityStatus,
  isDeviceAdminActive,
  hasUsageAccess,
  setLocationControlActive,
  requestIgnoreBatteryOptimizations,
  type AccessibilityStatus,
} from "@modules/app-block";
import { env } from "@/lib/env";
import { backgroundParentalSync } from "@/features/parental/enforcement";
import { storage } from "@/lib/storage";
import {
  batteryPercentFromLevel,
  describeLastOk,
  describePostStatus,
  fixAgeMs,
  isPostOk,
  shortEventId,
} from "./presenceDeliveryRules";

/**
 * Rastreamento de PRESENÇA: reporta a posição do próprio membro fora de uma
 * viagem, o tempo todo, enquanto ele não desligar "Compartilhar localização"
 * dentro do app — pedido do fundador em 2026-09-13. Modelada de propósito
 * sobre `tripLocationTracking.native.ts` (a ÚNICA tarefa de localização deste
 * projeto provada em aparelho com o app fechado): mesma API
 * (`Location.startLocationUpdatesAsync` + `TaskManager.defineTask`), mesmas
 * lições (log síncrono ANTES de qualquer await, carimbo de tempo real da
 * observação, isenção de otimização de bateria). Duplicada em vez de
 * importada do módulo de viagem — pequeno, e evita qualquer risco de mexer
 * num arquivo que está provado em campo e não faz parte deste escopo.
 *
 * Diferenças deliberadas em relação à viagem:
 * - Não tem lista de "viagens ativas": o único liga/desliga é o
 *   autoconsentimento LocationSharing do próprio dono do aparelho — ver
 *   presenceTrackingRules.ts (`shouldRunPresenceTracking`) e o hook
 *   `usePresenceLocationBroadcast`, que chamam `ensurePresenceLocationTracking`
 *   com esse booleano já decidido.
 * - Cadência baixa e precisão Balanced (ver `startTrackingService` abaixo) —
 *   isto roda 24h, não durante uma viagem só.
 * - A tarefa TAMBÉM se autodesarma a cada disparo se o flag local de
 *   consentimento não estiver ligado (ver o guard logo no topo do callback).
 *   Isto é cinto-e-suspensório: a UI já para a tarefa NA HORA que o usuário
 *   desliga o toggle (chamando `ensurePresenceLocationTracking(false, …)`
 *   diretamente) — mas como só o servidor sabendo do consentimento não é
 *   suficiente (o LGPD espera que a COLETA pare, não só a exibição), este
 *   guard headless é a rede de segurança para qualquer caso em que a UI não
 *   tenha conseguido escrever o flag a tempo (crash logo após o toggle, etc).
 */
const LOG = "[wardyou-presence]";

const TASK_NAME = "wardyou-presence-location-broadcast";
/** "1" enquanto a tarefa deve estar ativa; qualquer outra coisa (ausente,
 *  "0") significa desarmado. Escrito pela UI a cada mudança de consentimento
 *  e lido pela tarefa headless em toda invocação — ver o comentário acima. */
const ARMED_KEY = "wardyou_presence_sharing_enabled";
// Mesma chave de sessão persistida que tripLocationTracking.native.ts usa —
// é o MESMO storage, a mesma sessão, só lido de novo aqui porque duplicamos
// o helper (ver o porquê no comentário do topo do arquivo).
const SESSION_KEY = "wardyou_session";
// Mesma chave que tripLocationTracking.native.ts usa para o pedido de isenção
// de otimização de bateria: é um dialogo do SO por instalação, não por
// feature — reusar a chave evita perguntar duas vezes por causa de duas
// tarefas diferentes deste app.
const BATTERY_OPT_ASKED_KEY = "wardyou_battery_opt_asked";
/** Epoch ms do ultimo POST de presenca ACEITO pelo servidor. Sobrevive ao processo: e o que deixa o
 *  log de entrada dizer "ultimo envio aceito ha N min" mesmo depois do app ser reiniciado. */
const LAST_OK_KEY = "wardyou_presence_last_ok_at";

interface StoredSession {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
  [k: string]: unknown;
}

export interface TrackingNotification {
  title: string;
  body: string;
}

async function isArmed(): Promise<boolean> {
  return (await storage.getItem(ARMED_KEY)) === "1";
}

async function readSession(): Promise<StoredSession | null> {
  const raw = await storage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

/** Mesmo papel que o homônimo em tripLocationTracking.native.ts: sem Zustand
 *  disponível num contexto headless, refaz o refresh sozinho e regrava a
 *  sessão persistida. */
async function refreshSession(session: StoredSession): Promise<StoredSession | null> {
  try {
    const res = await fetch(`${env.apiBaseUrl}/api/v1/auth/refresh-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
    if (!res.ok) return null;
    const auth = (await res.json()) as StoredSession;
    const next: StoredSession = {
      ...session,
      accessToken: auth.accessToken,
      refreshToken: auth.refreshToken,
      accessTokenExpiresAt: auth.accessTokenExpiresAt,
      refreshTokenExpiresAt: auth.refreshTokenExpiresAt,
    };
    await storage.setItem(SESSION_KEY, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}

/** Estado das protecoes do aparelho, anexado ao relatorio de posicao (K6/E14).
 *  E o sinal "por silencio" que falta: um app fechado nao envia heartbeat, mas
 *  esta tarefa roda com o app fechado -- e e ela que avisa o servidor que a
 *  acessibilidade/administrador/acesso de uso cairam. */
interface PresenceProtection {
  a11y: AccessibilityStatus;
  deviceAdmin: boolean;
  usageAccess: boolean;
}

/** Le as tres leituras nativas; `undefined` se qualquer uma falhar -- nunca
 *  quebra o envio da posicao por causa de um diagnostico. Barato (so le o
 *  sistema), entao vai em todo envio, de qualquer perfil. */
function readProtection(): PresenceProtection | undefined {
  try {
    return {
      a11y: getAccessibilityStatus(),
      deviceAdmin: isDeviceAdminActive(),
      usageAccess: hasUsageAccess(),
    };
  } catch {
    return undefined;
  }
}

interface PostCoords {
  latitude: number;
  longitude: number;
  accuracy?: number;
  /** Quando o aparelho mediu. Sem sinal de GPS o Android entrega leitura antiga
   *  (18 min, medido em 2026-12-21), que chegava a familia como "agora". */
  capturedAt?: string;
}

/** `0` = a requisição nem teve resposta (rede indisponível) — mesma
 *  distinção de postTripLocation em tripLocationTracking.native.ts. */
async function postPresenceLocation(token: string, coords: PostCoords): Promise<number> {
  const protection = readProtection();
  // Bateria vai junto: o heartbeat de 60 s (useHeartbeat) PARA com o app em segundo plano -- os timers
  // do JS pausam --, entao esta e a unica leitura de bateria que chega do aparelho da crianca ate o
  // app voltar a frente. Melhor-esforco: sem leitura, o campo simplesmente nao vai.
  let batteryLevel: number | null = null;
  try {
    batteryLevel = batteryPercentFromLevel(await Battery.getBatteryLevelAsync());
  } catch {
    /* sem bateria nao e motivo para perder a posicao */
  }
  try {
    const res = await fetch(`${env.apiBaseUrl}/api/v1/locations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracyMeters: coords.accuracy,
        ...(coords.capturedAt ? { capturedAt: coords.capturedAt } : {}),
        ...(batteryLevel != null ? { batteryLevel } : {}),
        ...(protection ? { protection } : {}),
      }),
    });
    return res.status;
  } catch (e) {
    const motivo = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    nativeLog(LOG, `POST falhou (rede/DNS/TLS): ${motivo}`);
    return 0;
  }
}

interface LocationTaskData {
  locations?: Array<{
    coords: { latitude: number; longitude: number; accuracy: number | null };
    timestamp?: number;
  }>;
}

// Registrada no carregamento do módulo para o SO poder relançá-la headless —
// ver index.js: precisa ser importada CEDO (antes do primeiro render) pelo
// mesmo motivo documentado lá para a tarefa de viagem.
TaskManager.defineTask<LocationTaskData>(TASK_NAME, async ({ data, error, executionInfo }) => {
  // Log sincrono ANTES de qualquer await -- mesma licao do caso de campo de
  // 2026-09-11 (ver tripLocationTracking.native.ts): separa "o callback
  // entrou" de "o primeiro await voltou". Leva o eventId (8 primeiros
  // caracteres): e o MESMO que o log nativo `taskmgr: evento <id>` imprime,
  // entao "o nativo despachou" e "o JS recebeu" se casam linha a linha. Evento
  // nativo SEM esta linha correspondente = o JS nao recebeu (era o defeito do
  // registro orfao do TaskService; ver patches/expo-task-manager/README.md).
  const startedAt = Date.now();
  const evt = shortEventId(executionInfo?.eventId);
  nativeLog(LOG, `entrou (sincrono, antes de qualquer await) evento=${evt}`);
  try {
    await runPresenceTask(evt, startedAt, data, error);
  } catch (e) {
    // Resultado, nao intencao: antes, uma excecao aqui sumia sem rastro e o log terminava em "entrou".
    const motivo = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    nativeLog(LOG, `evento=${evt} EXCECAO na tarefa: ${motivo}`);
  } finally {
    nativeLog(LOG, `evento=${evt} tarefa concluida em ${Date.now() - startedAt} ms`);
  }
});

async function runPresenceTask(
  evt: string,
  startedAt: number,
  data: LocationTaskData | undefined,
  error: unknown,
): Promise<void> {
  if (!(await isArmed())) {
    // Rede de seguranca de LGPD: a UI ja devia ter parado isto ao desligar o
    // consentimento; se por algum motivo nao conseguiu, a propria tarefa se
    // desarma aqui em vez de continuar coletando.
    nativeLog(LOG, `evento=${evt} desarmada (consentimento desligado) — parando`);
    await stopPresenceLocationTracking();
    return;
  }
  if (error) {
    nativeLog(LOG, `evento=${evt} tarefa invocada com erro: ${JSON.stringify(error)}`);
    return;
  }
  const locations = data?.locations;
  const latest = locations?.[locations.length - 1];
  if (!latest) {
    nativeLog(LOG, `evento=${evt} tarefa invocada SEM posicao (locations vazio) — nada a enviar`);
    return;
  }

  const lastOkRaw = await storage.getItem(LAST_OK_KEY);
  const lastOk = lastOkRaw ? Number(lastOkRaw) : null;
  const ageMs = fixAgeMs(latest.timestamp, startedAt);
  nativeLog(
    LOG,
    `evento=${evt} posicoes=${locations?.length ?? 0} idade_da_posicao=${ageMs == null ? "?" : Math.round(ageMs / 1000) + "s"} | ${describeLastOk(lastOk, startedAt)}`,
  );

  let session = await readSession();
  if (!session) {
    nativeLog(LOG, `evento=${evt} sem sessao persistida — parando o rastreamento`);
    await stopPresenceLocationTracking();
    return;
  }

  const coords: PostCoords = {
    latitude: latest.coords.latitude,
    longitude: latest.coords.longitude,
    accuracy: latest.coords.accuracy ?? undefined,
    ...(latest.timestamp ? { capturedAt: new Date(latest.timestamp).toISOString() } : {}),
  };

  let status = await postPresenceLocation(session.accessToken, coords);
  if (status === 401) {
    nativeLog(LOG, `evento=${evt} POST 401 — renovando a sessao`);
    const refreshed = await refreshSession(session);
    if (refreshed) {
      session = refreshed;
      status = await postPresenceLocation(session.accessToken, coords);
    } else {
      nativeLog(LOG, `evento=${evt} renovacao da sessao FALHOU`);
    }
  }
  if (isPostOk(status)) {
    await storage.setItem(LAST_OK_KEY, String(Date.now())).catch(() => {});
    nativeLog(LOG, `evento=${evt} POST ok`);
    await backgroundParentalSync();
  } else {
    // Falha transiente (rede, 5xx): NAO desarma -- tenta de novo no proximo
    // tick, mesma filosofia da tarefa de viagem.
    nativeLog(LOG, `evento=${evt} POST ${describePostStatus(status)}`);
  }
}

/** Mesmo pedido de isenção de otimização de bateria que a tarefa de viagem
 *  faz — best-effort, no máximo uma vez por instalação (chave compartilhada,
 *  ver o comentário no topo). */
async function ensureBatteryOptimizationExemption(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    const optimized = await Battery.isBatteryOptimizationEnabledAsync();
    if (!optimized) return;
    if (await storage.getItem(BATTERY_OPT_ASKED_KEY)) return;
    await storage.setItem(BATTERY_OPT_ASKED_KEY, "1");
    // Mesma tela do resto do app (fixa a do AOSP: no MIUI a acao generica abre
    // um seletor confuso). Ver AppBlockModule.requestIgnoreBatteryOptimizations.
    requestIgnoreBatteryOptimizations();
  } catch {
    /* best-effort — nunca bloqueia o rastreamento por causa disto */
  }
}

/**
 * Liga ou desliga o rastreamento de presença. `enabled` já vem decidido por
 * `shouldRunPresenceTracking` (consentimento + permissão "o tempo todo" +
 * sem viagem ativa) — este módulo só executa a decisão, não a toma.
 *
 * NÃO pede permissão nenhuma: pedir "permitir o tempo todo" fora de uma ação
 * explícita do usuário é exatamente o que a tela de consentimento
 * (`app/consents.tsx`) já faz no momento certo (quando a pessoa liga o
 * toggle) — duplicar isso aqui, disparado por um efeito em segundo plano,
 * só multiplicaria o diálogo do SO sem contexto para o usuário.
 */
export async function ensurePresenceLocationTracking(
  enabled: boolean,
  notification: TrackingNotification,
): Promise<void> {
  await storage.setItem(ARMED_KEY, enabled ? "1" : "0");
  // Espelha para o nativo: a notificacao fixa do aparelho da crianca lista
  // "localizacao" entre os controles ativos (ECA Digital art. 17).
  setLocationControlActive(enabled);
  if (!enabled) {
    await stopPresenceLocationTracking();
    return;
  }
  await ensureBatteryOptimizationExemption();
  await startTrackingService(notification);
}

async function startTrackingService(notification: TrackingNotification): Promise<void> {
  // Sempre (re)inicia, mesmo se já estiver rodando: startLocationUpdatesAsync
  // numa tarefa já ativa só troca as opções no lugar — mesmo raciocínio de
  // tripLocationTracking.native.ts.
  const start = () =>
    Location.startLocationUpdatesAsync(TASK_NAME, {
      // Balanced (não High): isto roda o dia inteiro, não só durante uma
      // viagem. Balanced usa rede/Wi-Fi para a posição em vez de manter o
      // chip GPS ligado continuamente — é onde a economia de bateria desta
      // tarefa realmente vem.
      accuracy: Location.Accuracy.Balanced,
      // 12 min: meio do "10-15 min" pedido. Suficiente para o mapa nunca
      // ficar horas sem atualizar, raro o bastante para não custar bateria
      // como a cadência de viagem (10s) custaria rodando 24h.
      timeInterval: 12 * 60_000,
      // DELIBERADAMENTE 0 (movido em relação ao "com distanceInterval para
      // não reportar quando a pessoa está parada" sugerido) — ver o porquê
      // extenso no comentário de coexistência em usePresenceLocationBroadcast.ts:
      // em resumo, a janela de "online" do servidor (5 min — ver ONLINE_WINDOW_MS
      // em apps/api/src/services/familyService.ts) é MENOR que esta cadência de
      // 12 min, então qualquer supressão de report parado faria um membro em
      // casa aparecer "offline" quase o tempo todo — o oposto do que o
      // fundador pediu ("disponível no mapa o tempo todo"). A tarefa de
      // viagem já pagou por este mesmo erro uma vez (ver o comentário dela em
      // `distanceInterval: 0`, em startTrackingService de tripLocationTracking.native.ts)
      // e reproduzi-lo aqui seria repetir, não evitar, um erro já documentado.
      distanceInterval: 0,
      deferredUpdatesInterval: 0,
      activityType: Location.ActivityType.Other,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: notification.title,
        notificationBody: notification.body,
        notificationColor: "#0B1F33",
      },
    });

  try {
    await start();
  } catch {
    await new Promise((r) => setTimeout(r, 1_500));
    await start().catch(() => {});
  }
}

export async function stopPresenceLocationTracking(): Promise<void> {
  await storage.setItem(ARMED_KEY, "0");
  setLocationControlActive(false);
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(TASK_NAME);
    if (started) await Location.stopLocationUpdatesAsync(TASK_NAME);
  } catch {
    /* nada a parar */
  }
}

/**
 * A tarefa de presença está REALMENTE rodando agora? Pergunta ao SO, não a
 * um booleano lembrado — mesmo critério de isTripTrackingRunning. `null` =
 * não foi possível medir.
 */
export async function isPresenceTrackingRunning(): Promise<boolean | null> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(TASK_NAME);
  } catch {
    return null;
  }
}
