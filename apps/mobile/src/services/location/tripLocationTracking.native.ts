import { Platform } from "react-native";
import i18next from "i18next";
import * as Battery from "expo-battery";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { nativeLog, requestIgnoreBatteryOptimizations } from "@modules/app-block";
import { env } from "@/lib/env";
import { storage } from "@/lib/storage";
import { batteryPercentFromLevel } from "./presenceDeliveryRules";
import {
  clearTripDelivery,
  markTripFixReceived,
  markTripPostFailed,
  markTripPostOk,
  markTripTaskRan,
  markTripTrackingArmed,
} from "./tripDelivery";
import {
  decide,
  INITIAL_TRIP_POWER,
  requestFor,
  uploadIntervalMs,
  type TripBattery,
  type TripFix,
  type TripPowerMode,
  type TripPowerState,
} from "./tripPowerRules";

/**
 * Rastro observavel da tarefa headless.
 *
 * O aparelho de teste nao e debuggable (`run-as` recusa) e nao tem root, entao
 * o storage do instrumento e ilegivel por fora; e a UI que o mostraria pode
 * estar atras do app lock. Logcat sobrou como UNICO canal de leitura com o app
 * fechado. Prefixo fixo para dar um `grep` so. `console.warn` chega no logcat
 * como `ReactNativeJS` (conferido: o babel deste projeto NAO remove console).
 */
const LOG = "[wardyou-trip]";

/** Contador de invocacoes dentro de um mesmo processo JS. Se ele reinicia em
 *  1 a cada disparo, o processo esta sendo recriado do zero toda vez; se
 *  cresce, e o mesmo runtime sendo reusado. Distingue duas causas que geram o
 *  mesmo silencio no banco. */
let invocacoes = 0;

// Native background trip-location broadcasting. Unlike the old foreground-only
// watcher (which stopped the moment the app was backgrounded or killed), this
// runs an Android foreground-service location task so a shared trip keeps
// reporting the member's position for the whole trip — the business rule: once
// consent is granted, companions follow you until the trip ends. The task fires
// in a headless JS context when the app is killed, so it reads the token and the
// active trip list straight from SecureStore instead of in-memory state.

const TASK_NAME = "wardyou-trip-location-broadcast";
const ACTIVE_TRIPS_KEY = "wardyou_active_trip_ids";
/** Estado da economia de bateria (tripPowerRules) entre uma invocacao e outra. */
const POWER_KEY = "wardyou_trip_power";
/** Texto da notificacao fixa, para reiniciar o servico de dentro da tarefa headless
 *  (onde o i18next nao existe) com o mesmo texto que o app escolheu. */
const NOTIFICATION_KEY = "wardyou_trip_notification";
// Must match SESSION_KEY in stores/session.ts — the persisted auth session.
const SESSION_KEY = "wardyou_session";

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

async function readActiveTripIds(): Promise<string[]> {
  const raw = await storage.getItem(ACTIVE_TRIPS_KEY);
  if (!raw) return [];
  try {
    const ids = JSON.parse(raw);
    return Array.isArray(ids) ? (ids as string[]) : [];
  } catch {
    return [];
  }
}

async function writeActiveTripIds(ids: string[]): Promise<void> {
  await storage.setItem(ACTIVE_TRIPS_KEY, JSON.stringify(ids));
}

async function readPower(): Promise<TripPowerState> {
  try {
    const raw = await storage.getItem(POWER_KEY);
    return raw ? { ...INITIAL_TRIP_POWER, ...(JSON.parse(raw) as TripPowerState) } : INITIAL_TRIP_POWER;
  } catch {
    return INITIAL_TRIP_POWER;
  }
}

async function writePower(state: TripPowerState): Promise<void> {
  await storage.setItem(POWER_KEY, JSON.stringify(state));
}

/** Only when no translated notification was stored (start always stores one).
 *  Same keys as useTripLocationBroadcast; i18next may not be up in a headless run. */
function defaultNotification(): TrackingNotification {
  if (i18next.isInitialized) {
    return { title: i18next.t("trips.tracking.notificationTitle"), body: i18next.t("trips.tracking.notificationBody") };
  }
  return { title: "WardYou", body: "\u{1F4CD}" };
}

async function readNotification(): Promise<TrackingNotification> {
  try {
    const raw = await storage.getItem(NOTIFICATION_KEY);
    return raw ? (JSON.parse(raw) as TrackingNotification) : defaultNotification();
  } catch {
    return defaultNotification();
  }
}

async function readBattery(): Promise<TripBattery> {
  let percent: number | null = null;
  let charging = false;
  try {
    percent = batteryPercentFromLevel(await Battery.getBatteryLevelAsync());
  } catch {
    /* desconhecida: a regra trata como "nao economizar" */
  }
  try {
    const st = await Battery.getBatteryStateAsync();
    charging = st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL;
  } catch {
    /* idem */
  }
  return { percent, charging };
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

/** Self-contained token refresh for the headless task (no Zustand available when
 *  the app was killed). Mirrors apiClient.doRefresh and re-persists the session. */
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

interface PostCoords {
  latitude: number;
  longitude: number;
  accuracy?: number;
  /** Instante REAL da observacao. Sem isto o servidor carimba `now` (ver
   *  CapturedAt em routes/trips.ts) -- a mesma desonestidade que corrigimos no
   *  caminho de primeiro plano e que tinha ficado de pe justamente aqui, no
   *  caminho que mais importa para "app fechado". */
  capturedAt?: number;
  battery: TripBattery;
  /** Quando vem o proximo envio: o servidor nao cutuca nem acusa sumico antes disso. */
  nextReportSeconds: number;
}

/**
 * `0` = a requisicao nem chegou a ter resposta (rede indisponivel, DNS, TLS).
 *
 * Antes isto era um `fetch` cru: se ele lancasse -- exatamente o que acontece
 * com rede de segundo plano restringida, o cenario que estamos investigando --
 * a excecao subia para fora do callback do `defineTask` e morria ali, sem log,
 * sem retentativa e sem nenhum vestigio. Distinguir "sem rede" de um status
 * HTTP e o que permite o diagnostico dizer QUAL das duas coisas aconteceu.
 */
async function postTripLocation(tripId: string, token: string, coords: PostCoords): Promise<number> {
  try {
    return await postTripLocationRaw(tripId, token, coords);
  } catch (e) {
    // Sobrevivivel E observavel: antes isto derrubava o callback inteiro em
    // silencio; depois virou silencio sobrevivivel, que e meia correcao.
    const motivo = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    nativeLog(LOG, `POST falhou (rede/DNS/TLS) trip=${tripId}: ${motivo}`);
    await markTripPostFailed(motivo);
    return 0;
  }
}

async function postTripLocationRaw(tripId: string, token: string, coords: PostCoords): Promise<number> {
  const batteryLevel = coords.battery.percent;
  const res = await fetch(`${env.apiBaseUrl}/api/v1/travels/${tripId}/location`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracyMeters: coords.accuracy,
      ...(batteryLevel != null ? { batteryLevel, isCharging: coords.battery.charging } : {}),
      nextReportSeconds: coords.nextReportSeconds,
      ...(coords.capturedAt ? { capturedAt: new Date(coords.capturedAt).toISOString() } : {}),
    }),
  });
  return res.status;
}

interface LocationTaskData {
  locations?: Array<{
    coords: { latitude: number; longitude: number; accuracy: number | null; speed?: number | null };
    /** Instante da observacao, em ms epoch, como o SO reporta. */
    timestamp?: number;
  }>;
}

// Registered at module load so the OS can relaunch it headlessly. Broadcasts the
// freshest fix to every active trip; a trip that rejects (403 not sharing / 410
// ended) is dropped, and when none remain the service stops itself.
TaskManager.defineTask<LocationTaskData>(TASK_NAME, async ({ data, error }) => {
  // ANTES de qualquer guard: "o SO invocou a tarefa" e um fato diferente de
  // "o SO entregou posicao", e so separando os dois da para saber onde a
  // corrente arrebenta. A primeira versao deste instrumento gravava isto
  // depois do guard abaixo -- que no cenario investigado nunca e alcancado.
  //
  // MEDICAO DECISIVA (2026-09-11). As duas linhas abaixo existem para separar
  // "o callback entrou" de "o primeiro await voltou". `nativeLog` e sincrono
  // (JSI direto); `markTripTaskRan` grava no storage e portanto depende de
  // promise -- que o JavaTimerManager do React Native SUSPENDE quando a
  // Activity esta em pausa e a tarefa headless do expo-task-manager nao
  // chegou a iniciar. Se no logcat aparecer "entrou" sem o "carimbo ok"
  // seguinte, a causa e fome de timer, nao rede, nem bateria, nem GPS.
  invocacoes += 1;
  const entrouEm = Date.now();
  nativeLog(LOG, `entrou #${invocacoes} (sincrono, antes de qualquer await)`);
  await markTripTaskRan();
  nativeLog(LOG, `carimbo ok #${invocacoes} (+${Date.now() - entrouEm}ms) — timers do JS estao vivos`);
  if (error) {
    nativeLog(LOG, `tarefa invocada com erro: ${String(error)}`);
    return;
  }
  const locations = data?.locations;
  const latest = locations?.[locations.length - 1];
  if (!latest) {
    // A hipotese principal do caso de campo: invocada, sem posicao nenhuma.
    nativeLog(LOG, "tarefa invocada SEM posicao (locations vazio) — nada a enviar");
    return;
  }
  await markTripFixReceived();
  // `timestamp` e opcional no tipo do expo-location: quando o SO nao informa,
  // a idade do fix e desconhecida e o log diz isso em vez de inventar um numero.
  const idade = typeof latest.timestamp === "number" ? `${Date.now() - latest.timestamp}ms` : "desconhecida";
  nativeLog(LOG, `posicao recebida #${invocacoes} idade=${idade}`);

  let session = await readSession();
  if (!session) {
    await stopTripLocationTracking();
    return;
  }
  const ids = await readActiveTripIds();
  if (ids.length === 0) {
    await stopTripLocationTracking();
    return;
  }

  // Economia de bateria: todos os pontos do lote medem o movimento; so o mais novo
  // e enviado, e so quando a regra pede (tripPowerRules).
  const battery = await readBattery();
  const fixes: TripFix[] = (locations ?? []).map((l) => ({
    latitude: l.coords.latitude,
    longitude: l.coords.longitude,
    accuracy: l.coords.accuracy ?? null,
    speed: l.coords.speed ?? null,
    timestamp: typeof l.timestamp === "number" ? l.timestamp : Date.now(),
  }));
  const prevPower = await readPower();
  const decision = decide(prevPower, fixes, battery, Date.now());
  await writePower(decision.state);
  if (decision.restart) {
    const why = `modo ${prevPower.mode} -> ${decision.state.mode} (bateria ${battery.percent ?? "?"}%${battery.charging ? " carregando" : ""})`;
    const err = await startTrackingService(await readNotification(), decision.state.mode, battery);
    if (err) {
      // O sistema continua com o pedido ANTIGO: guarda isso, para tentar de novo no proximo lote.
      await writePower({ ...decision.state, applied: prevPower.applied });
      nativeLog(LOG, `${why}: o sistema RECUSOU o novo pedido (${err}) -- tenta no proximo lote`);
    } else {
      nativeLog(LOG, `${why}: pedido ao sistema trocado`);
    }
  }
  if (!decision.upload) {
    nativeLog(LOG, `ponto guardado, sem envio (modo ${decision.state.mode}, ${fixes.length} no lote)`);
    return;
  }

  const coords: PostCoords = {
    latitude: latest.coords.latitude,
    longitude: latest.coords.longitude,
    accuracy: latest.coords.accuracy ?? undefined,
    capturedAt: latest.timestamp,
    battery,
    nextReportSeconds: decision.nextReportSeconds,
  };
  let algumOk = false;

  const stillActive: string[] = [];
  for (const tripId of ids) {
    let status = await postTripLocation(tripId, session.accessToken, coords);
    if (status === 401) {
      const refreshed = await refreshSession(session);
      if (refreshed) {
        session = refreshed;
        status = await postTripLocation(tripId, session.accessToken, coords);
      }
    }
    if (status >= 200 && status < 300) {
      algumOk = true;
      await markTripPostOk(uploadIntervalMs(decision.state.mode, battery));
      nativeLog(LOG, `POST ok trip=${tripId} modo=${decision.state.mode} proximo=${decision.nextReportSeconds}s (+${Date.now() - entrouEm}ms desde a entrada)`);
    } else {
      nativeLog(LOG, `POST recusado trip=${tripId} status=${status}`);
      await markTripPostFailed(`HTTP ${status}`);
    }
    // Keep the trip unless the server says we can't share (403), it is gone or
    // we are no longer in it (404), or it ended (410). Without the 404 a deleted
    // trip kept the GPS and its notification running until the app was opened.
    // Transient/network failures keep the trip for the next tick.
    if (status !== 403 && status !== 404 && status !== 410) stillActive.push(tripId);
  }

  // Nada chegou ao servidor: o proximo ponto tenta de novo, sem esperar o ciclo todo.
  if (!algumOk) await writePower({ ...decision.state, lastUpload: prevPower.lastUpload });

  if (stillActive.length !== ids.length) {
    // Drop ONLY the trips the server rejected, against a FRESH read of the
    // stored list — never write back our stale snapshot. The app may have
    // registered a brand-new trip while this tick was in flight (close trip A
    // → create trip B): clobbering storage with this tick's leftover (often
    // []) erased the new trip and stopped the whole service, so the new trip
    // never got a single position until the app was reopened.
    const dropped = ids.filter((id) => !stillActive.includes(id));
    const current = await readActiveTripIds();
    const next = current.filter((id) => !dropped.includes(id));
    await writeActiveTripIds(next);
    if (next.length === 0) await stopTripLocationTracking();
  }
});

const BATTERY_OPT_ASKED_KEY = "wardyou_battery_opt_asked";

/**
 * Ask Android to exempt WardYou from battery optimization while a trip is being
 * tracked. Aggressive OEM power managers (Xiaomi/MIUI, Samsung, etc.) kill the
 * foreground location service of battery-optimized apps as soon as the user
 * swipes the app away — which showed up as "stops sending location when the
 * app is closed" even with the "Allow all the time" permission granted.
 * Prompts the system dialog at most once per install; best-effort.
 */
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
    /* best-effort — never block tracking on this */
  }
}

/**
 * So VERIFICA a permissao -- nunca pede.
 *
 * Esta funcao era chamada de `ensureTripLocationTracking`, que roda dentro de um
 * `useEffect` montado na raiz (useTripLocationBroadcast). Pedir localizacao ali,
 * principalmente a de SEGUNDO PLANO, e o que a Play proibe (GP-16): o pedido
 * saia sem nenhuma tela de divulgacao e sem gesto do usuario. Agora o pedido
 * (com a divulgacao `backgroundLocation`) vive em `requestLocationAlways()`,
 * chamado ao entrar/criar a viagem ou pelo cartao de compartilhamento
 * (diagnostics: `locationPermission` / `locationBackground`).
 *
 * Segundo plano ainda e o que faz o rastreamento sobreviver ao app fechado; sem
 * ele o servico inicia mesmo assim (funciona com o app aberto) e o diagnostico
 * mostra `locationBackground` com o botao que pede, de forma explicada.
 */
async function requestPermissions(): Promise<boolean> {
  const fg = await Location.getForegroundPermissionsAsync();
  return fg.status === "granted";
}

/**
 * Ensure the foreground-service location task is running for the given active
 * trips. Persists the trip list for the headless task and (re)starts the service
 * if needed. Call with an empty list to stop.
 */
export async function ensureTripLocationTracking(
  tripIds: string[],
  notification: TrackingNotification,
): Promise<void> {
  if (tripIds.length === 0) {
    await stopTripLocationTracking();
    return;
  }
  await writeActiveTripIds(tripIds);
  await storage.setItem(NOTIFICATION_KEY, JSON.stringify(notification));
  // Recomeca "andando": ao abrir o app a familia recebe um ponto fresco na hora, e a
  // regra volta ao modo parado sozinha em 3 min se nada se mexer.
  await writePower(INITIAL_TRIP_POWER);

  if (!(await requestPermissions())) return;
  await ensureBatteryOptimizationExemption();
  await markTripTrackingArmed();
  const err = await startTrackingService(notification);
  if (err) nativeLog(LOG, `armar o rastreamento falhou: ${err}`);
}

/** (Re)start the OS location task. Shared by the interactive path above and the
 *  headless push-resume path below (which must never prompt for anything). */
async function startTrackingService(
  notification: TrackingNotification,
  mode: TripPowerMode = "moving",
  battery?: TripBattery,
): Promise<string | null> {
  const req = requestFor(mode, battery);
  // Always (re)start, even if the task is already running: startLocationUpdatesAsync
  // on a running task just swaps its options in place (the native consumer restarts
  // the fused request). An "already started? return" guard here would pin devices
  // to whatever cadence the OLD app version registered — forever.
  const start = () => Location.startLocationUpdatesAsync(TASK_NAME, {
    // A cadencia vem de tripPowerRules: GPS de verdade so andando; parado ou com
    // bateria baixa, Wi-Fi/rede (Balanced) e poucos pontos. Antes era High a cada
    // 10 s sempre, com envio a cada ponto: o celular nao aguentava uma viagem longa.
    // Andando, o sistema junta os pontos (deferredUpdatesInterval) e o app acorda
    // so na hora de enviar. distanceInterval continua 0: com ele o sistema para de
    // entregar pontos quando o celular para, e o servidor acharia que ele sumiu.
    accuracy: req.accuracy === "high" ? Location.Accuracy.High : Location.Accuracy.Balanced,
    timeInterval: req.timeIntervalMs,
    distanceInterval: 0,
    deferredUpdatesInterval: req.deferredMs,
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
    return null;
  } catch {
    // One retry: (re)starting can fail transiently (e.g. the OS still tearing
    // down a service stopped milliseconds ago when closing trip A → creating
    // trip B). Never leave tracking silently dead on the first hiccup.
    await new Promise((r) => setTimeout(r, 1_500));
    try {
      await start();
      return null;
    } catch (e) {
      // Devolve o motivo: quem chama loga o RESULTADO, nao a intencao.
      return e instanceof Error ? e.message.slice(0, 160) : String(e).slice(0, 160);
    }
  }
}

export async function stopTripLocationTracking(): Promise<void> {
  await writeActiveTripIds([]);
  // Sem rastreamento armado nao ha entrega a cobrar -- deixar o carimbo velho
  // faria o diagnostico acusar uma falha de algo que nao deveria estar rodando.
  await clearTripDelivery();
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(TASK_NAME);
    if (started) await Location.stopLocationUpdatesAsync(TASK_NAME);
  } catch {
    /* nothing to stop */
  }
}

interface TripListItem {
  id: string;
  isSharing: boolean;
}

/**
 * Headless "resume tracking": invoked by the background push task when the
 * server notices this member stopped transmitting on a trip someone is
 * watching (silent high-priority FCM data message `type: trip-resume`).
 * Re-derives the active trip list straight from the API (the stored one may be
 * stale/empty — e.g. the OS killed the service) and restarts the location
 * service. Everything is non-interactive: no permission prompts, fixed pt-BR
 * notification copy (i18next isn't initialized in a headless context).
 */
export async function resumeTripTrackingFromPush(): Promise<void> {
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (fg.status !== "granted") return;

    let session = await readSession();
    if (!session) return;

    const fetchTrips = (token: string) =>
      fetch(`${env.apiBaseUrl}/api/v1/travels`, { headers: { Authorization: `Bearer ${token}` } });
    let res = await fetchTrips(session.accessToken);
    if (res.status === 401) {
      const refreshed = await refreshSession(session);
      if (!refreshed) return;
      session = refreshed;
      res = await fetchTrips(session.accessToken);
    }
    if (!res.ok) return;

    const trips = (await res.json()) as TripListItem[];
    const activeIds = trips.filter((t) => t.isSharing).map((t) => t.id);
    if (activeIds.length === 0) {
      await stopTripLocationTracking();
      return;
    }
    await writeActiveTripIds(activeIds);
    await writePower(INITIAL_TRIP_POWER);
    const err = await startTrackingService(await readNotification());
    // O JS so sabe que PEDIU: quem diz se o servico subiu e o LocationTaskConsumer
    // (patch nosso), que loga "INICIADO" ou "RECUSADO". Antes este log afirmava
    // "rastreamento de volta" enquanto o Android recusava em silencio (2026-12-22).
    nativeLog(LOG, err ? `retomada por push: o sistema recusou (${err})` : "retomada por push: pedido feito ao sistema");
  } catch {
    /* best-effort — the next nudge retries */
  }
}

/**
 * A tarefa de rastreamento de viagem esta REALMENTE rodando agora?
 *
 * Pergunta ao SO (`hasStartedLocationUpdatesAsync`), nao a um booleano que o
 * app lembrou de uma tentativa passada. A diferenca importa: `ensureTripLocation
 * Tracking` engolia a falha de `requestPermissions()` e de `startTrackingService`
 * (`.catch(() => {})` em ambos os lados), entao "tentei iniciar" nunca foi prova
 * de "esta rodando" -- e era exatamente por isso que o viajante podia estar numa
 * viagem ativa, vendo o mapa, sem transmitir posicao nenhuma.
 *
 * `null` = nao foi possivel medir. NAO e o mesmo que `false`: ver o mesmo
 * criterio em AppBlockModule.accessibilityStatus (nunca afirmar ausencia de
 * protecao sem ter verificado).
 */
export async function isTripTrackingRunning(): Promise<boolean | null> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(TASK_NAME);
  } catch {
    return null;
  }
}
