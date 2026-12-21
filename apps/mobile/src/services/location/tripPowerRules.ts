/**
 * Como o rastreamento da viagem gasta bateria: regra pura, sem React Native,
 * testada em tripPowerRules.test.ts.
 *
 * O PROBLEMA (medido em 2026-12-21): a viagem pedia GPS de alta precisao a cada
 * 10 s, parado ou andando, e enviava cada ponto na hora. O chip de GPS nunca
 * desligava e o radio do celular nunca descansava (cada envio o mantem em alta
 * potencia por varios segundos). Num app cujo valor e acompanhar o viajante, um
 * celular que morre no meio da viagem e o pior resultado possivel.
 *
 * A REGRA: gastar onde a informacao muda.
 *  - Andando ("moving"): GPS de verdade, um ponto a cada 15 s, mas o app so acorda
 *    e envia a cada 30 s (60 s com bateria abaixo de 30 %). Os pontos do meio
 *    ficam juntos no sistema (deferredUpdatesInterval) e servem para medir o
 *    movimento.
 *  - Parado ("still"): sem GPS. Wi-Fi/rede a cada 2 min, envio so se andou 75 m
 *    ou a cada 5 min, para a familia saber que o celular esta vivo. Voltar a
 *    andar (100 m, ou velocidade confiavel) troca para "moving" e envia na hora.
 *  - Economia ("saver"): bateria em 15 % ou menos, fora da tomada. Sem GPS, ponto
 *    a cada 3 min, envio a cada 5 min ou 200 m. O servidor avisa os companheiros
 *    (ver routes/trips.ts) e, se o celular apagar, mostra a ultima posicao.
 *
 * Cada envio diz ao servidor quando vem o proximo (`nextReportSeconds`), para o
 * servidor nao achar que um viajante parado sumiu.
 */

export type TripPowerMode = "moving" | "still" | "saver";

export interface TripFix {
  latitude: number;
  longitude: number;
  /** metros; null quando o sistema nao informa */
  accuracy: number | null;
  /** m/s; null quando o sistema nao informa */
  speed: number | null;
  /** ms epoch da observacao */
  timestamp: number;
}

export interface TripBattery {
  /** 0..100, ou null se desconhecido */
  percent: number | null;
  charging: boolean;
}

interface Point {
  latitude: number;
  longitude: number;
  at: number;
}

export interface TripPowerState {
  mode: TripPowerMode;
  /** Onde o celular "esta" desde `anchor.at`: base para dizer se parou. */
  anchor: Point | null;
  lastUpload: Point | null;
  /** `requestKey` do pedido que esta valendo no sistema. */
  applied?: string;
}

export interface TripRequest {
  accuracy: "high" | "balanced";
  timeIntervalMs: number;
  /** Quanto tempo o sistema junta pontos antes de acordar o app. */
  deferredMs: number;
}

export const INITIAL_TRIP_POWER: TripPowerState = {
  mode: "moving",
  anchor: null,
  lastUpload: null,
  applied: "high:15000:30000",
};

/** Parado ha este tempo dentro do raio de ancora = "still". */
export const STILL_AFTER_MS = 3 * 60_000;
const SAVER_ENTER_PERCENT = 15;
/** Histerese: sai da economia so com folga, para nao alternar a cada ponto. */
const SAVER_LEAVE_PERCENT = 20;
const LOW_BATTERY_PERCENT = 30;
/** Velocidade que conta como movimento, so com precisao boa. */
const MOVING_SPEED_MS = 1.5;
const SPEED_TRUST_ACCURACY_M = 50;

const REQUESTS: Record<TripPowerMode, TripRequest> = {
  moving: { accuracy: "high", timeIntervalMs: 15_000, deferredMs: 30_000 },
  still: { accuracy: "balanced", timeIntervalMs: 2 * 60_000, deferredMs: 0 },
  saver: { accuracy: "balanced", timeIntervalMs: 3 * 60_000, deferredMs: 0 },
};

export function requestFor(mode: TripPowerMode, battery?: TripBattery): TripRequest {
  const r = REQUESTS[mode];
  if (mode === "moving" && isLow(battery)) return { ...r, deferredMs: 60_000 };
  return r;
}

/** Intervalo entre envios, que tambem e o `nextReportSeconds` dito ao servidor. */
export function uploadIntervalMs(mode: TripPowerMode, battery?: TripBattery): number {
  if (mode === "moving") return isLow(battery) ? 60_000 : 30_000;
  return 5 * 60_000;
}

function isLow(b?: TripBattery): boolean {
  return !!b && !b.charging && b.percent != null && b.percent <= LOW_BATTERY_PERCENT;
}

/** Distancia em metros (haversine). */
export function distanceM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function saverWanted(current: TripPowerMode, b: TripBattery): boolean {
  if (b.charging || b.percent == null) return false;
  return current === "saver" ? b.percent < SAVER_LEAVE_PERCENT : b.percent <= SAVER_ENTER_PERCENT;
}

function point(f: TripFix): Point {
  return { latitude: f.latitude, longitude: f.longitude, at: f.timestamp };
}

/** Raio que o erro do proprio ponto nao atravessa sozinho. */
function noiseRadius(f: TripFix, min: number, factor: number): number {
  return Math.max(min, (f.accuracy ?? min) * factor);
}

function trustedSpeed(f: TripFix): boolean {
  return f.speed != null && f.speed >= MOVING_SPEED_MS && f.accuracy != null && f.accuracy <= SPEED_TRUST_ACCURACY_M;
}

/** Um ponto atualiza a ancora e decide entre "moving" e "still". */
function step(state: TripPowerState, f: TripFix): TripPowerState {
  const anchor = state.anchor;
  if (!anchor) return { ...state, anchor: point(f) };
  const away = distanceM(anchor, f);
  if (state.mode === "still") {
    // Rede/Wi-Fi erra muito: so sai do "parado" com deslocamento claro.
    if (away > noiseRadius(f, 100, 2) || trustedSpeed(f)) return { ...state, mode: "moving", anchor: point(f) };
    return state;
  }
  if (away > noiseRadius(f, 60, 1) || trustedSpeed(f)) return { ...state, anchor: point(f) };
  if (state.mode === "moving" && f.timestamp - anchor.at >= STILL_AFTER_MS) return { ...state, mode: "still" };
  return state;
}

export interface TripPowerDecision {
  state: TripPowerState;
  /** Enviar o ponto mais novo agora. */
  upload: boolean;
  /** O pedido ao sistema mudou: reiniciar o servico com `requestFor(state.mode)`. */
  restart: boolean;
  nextReportSeconds: number;
}

/**
 * Processa um lote de pontos (em ordem) entregue pelo sistema. Nunca recebe lote
 * vazio: o chamador ja tratou "invocada sem posicao".
 */
export function decide(prev: TripPowerState, fixes: TripFix[], battery: TripBattery, now: number): TripPowerDecision {
  let s = prev;
  const before = prev.mode;
  for (const f of fixes) s = step(s, f);
  const latest = fixes[fixes.length - 1];

  if (saverWanted(s.mode, battery)) s = { ...s, mode: "saver" };
  else if (s.mode === "saver") s = { ...s, mode: "moving", anchor: point(latest) };

  const interval = uploadIntervalMs(s.mode, battery);
  const last = s.lastUpload;
  let upload: boolean;
  if (!last) upload = true;
  // Mudou de modo: envia na hora. Comecou a andar = a familia ve a saida ja;
  // parou = o servidor aprende o novo ritmo (nextReportSeconds) e nao toma os
  // 5 min de silencio por "celular parou", o que acordaria o GPS a toa.
  else if (s.mode !== before) upload = true;
  else if (s.mode === "moving") upload = now - last.at >= interval - 2_000;
  else upload = now - last.at >= interval - 2_000 || distanceM(last, latest) > (s.mode === "saver" ? 200 : 75);

  if (upload) s = { ...s, lastUpload: { latitude: latest.latitude, longitude: latest.longitude, at: now } };
  const key = requestKey(s.mode, battery);
  const restart = key !== prev.applied;
  s = { ...s, applied: key };
  return { state: s, upload, restart, nextReportSeconds: Math.round(interval / 1000) };
}

/** Identifica o pedido ao sistema; mudou = reiniciar o servico. */
export function requestKey(mode: TripPowerMode, battery?: TripBattery): string {
  const r = requestFor(mode, battery);
  return `${r.accuracy}:${r.timeIntervalMs}:${r.deferredMs}`;
}
