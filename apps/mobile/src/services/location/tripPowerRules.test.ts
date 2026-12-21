import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decide,
  distanceM,
  INITIAL_TRIP_POWER,
  requestFor,
  requestKey,
  STILL_AFTER_MS,
  type TripBattery,
  type TripFix,
  type TripPowerState,
} from "./tripPowerRules.ts";

const T0 = 1_800_000_000_000;
const FULL: TripBattery = { percent: 80, charging: false };
// ~0.0009 grau de latitude = ~100 m
const at = (sec: number, northM = 0, extra: Partial<TripFix> = {}): TripFix => ({
  latitude: -23.55 + northM / 111_195,
  longitude: -46.63,
  accuracy: 10,
  speed: 0,
  timestamp: T0 + sec * 1000,
  ...extra,
});

/** Simula o servico: pontos de `every` em `every` segundos, entregues em lotes de `batch`. */
function run(state: TripPowerState, fixes: TripFix[], battery = FULL) {
  let s = state;
  const uploads: number[] = [];
  const modes: string[] = [];
  for (const f of fixes) {
    const d = decide(s, [f], battery, f.timestamp);
    s = d.state;
    if (d.upload) uploads.push((f.timestamp - T0) / 1000);
    modes.push(s.mode);
  }
  return { s, uploads, modes };
}

test("distancia: 100 m para o norte medem ~100 m", () => {
  const d = distanceM(at(0), at(0, 100));
  assert.ok(Math.abs(d - 100) < 1, String(d));
});

test("andando: envia o primeiro ponto e depois a cada 30 s, nao a cada ponto", () => {
  const fixes = Array.from({ length: 9 }, (_, i) => at(i * 15, i * 20, { speed: 1.4 }));
  const { uploads, s } = run(INITIAL_TRIP_POWER, fixes);
  assert.deepEqual(uploads, [0, 30, 60, 90, 120]);
  assert.equal(s.mode, "moving");
});

test("parado por 3 min: troca para 'still' e o pedido ao sistema deixa de usar GPS", () => {
  const fixes = Array.from({ length: 14 }, (_, i) => at(i * 15, (i % 2) * 8));
  const { s, modes } = run(INITIAL_TRIP_POWER, fixes);
  assert.equal(s.mode, "still");
  assert.equal(modes.indexOf("still"), STILL_AFTER_MS / 15_000);
  assert.equal(requestFor("still").accuracy, "balanced");
  assert.ok(requestFor("still").timeIntervalMs >= 120_000);
});

test("parado: envia so a cada 5 min (prova de vida) ou se andou 75 m", () => {
  const still: TripPowerState = { mode: "still", anchor: { latitude: at(0).latitude, longitude: at(0).longitude, at: T0 }, lastUpload: { latitude: at(0).latitude, longitude: at(0).longitude, at: T0 } };
  const fixes = [at(120, 20, { accuracy: 40 }), at(240, 10, { accuracy: 40 }), at(300, 30, { accuracy: 40 }), at(420, 0, { accuracy: 40 })];
  const { uploads } = run(still, fixes);
  assert.deepEqual(uploads, [300]);
});

test("parado e o erro do Wi-Fi (60 m com precisao de 50 m) NAO vira 'andando'", () => {
  const still: TripPowerState = { mode: "still", anchor: { latitude: at(0).latitude, longitude: at(0).longitude, at: T0 }, lastUpload: null };
  const d = decide(still, [at(120, 60, { accuracy: 50 })], FULL, T0 + 120_000);
  assert.equal(d.state.mode, "still");
});

test("parado e voltou a andar: troca para 'moving', envia na hora e reinicia o pedido", () => {
  const anchor = { latitude: at(0).latitude, longitude: at(0).longitude, at: T0 };
  const still: TripPowerState = { mode: "still", anchor, lastUpload: { ...anchor, at: T0 + 100_000 }, applied: requestKey("still") };
  const d = decide(still, [at(120, 250, { accuracy: 30 })], FULL, T0 + 120_000);
  assert.equal(d.state.mode, "moving");
  assert.equal(d.upload, true);
  assert.equal(d.restart, true);
  assert.equal(d.nextReportSeconds, 30);
});

test("velocidade confiavel tira do 'parado' mesmo sem 100 m", () => {
  const anchor = { latitude: at(0).latitude, longitude: at(0).longitude, at: T0 };
  const still: TripPowerState = { mode: "still", anchor, lastUpload: anchor };
  assert.equal(decide(still, [at(120, 20, { speed: 8, accuracy: 15 })], FULL, T0 + 120_000).state.mode, "moving");
  // Velocidade com precisao ruim nao conta.
  assert.equal(decide(still, [at(120, 20, { speed: 8, accuracy: 200 })], FULL, T0 + 120_000).state.mode, "still");
});

test("bateria em 15 %: modo economia; so sai com 20 % ou na tomada", () => {
  let d = decide(INITIAL_TRIP_POWER, [at(0)], { percent: 15, charging: false }, T0);
  assert.equal(d.state.mode, "saver");
  assert.equal(d.nextReportSeconds, 300);
  d = decide(d.state, [at(200)], { percent: 18, charging: false }, T0 + 200_000);
  assert.equal(d.state.mode, "saver", "histerese");
  d = decide(d.state, [at(400)], { percent: 18, charging: true }, T0 + 400_000);
  assert.equal(d.state.mode, "moving");
});

test("andando com bateria abaixo de 30 %: envia a cada 60 s e o sistema junta pontos por 60 s", () => {
  const low: TripBattery = { percent: 25, charging: false };
  const fixes = Array.from({ length: 9 }, (_, i) => at(i * 15, i * 20, { speed: 1.4 }));
  const { uploads } = run(INITIAL_TRIP_POWER, fixes, low);
  assert.deepEqual(uploads, [0, 60, 120]);
  assert.equal(requestFor("moving", low).deferredMs, 60_000);
});

test("lote de pontos: o movimento no meio do lote conta, e o pedido so reinicia quando muda", () => {
  const fixes = [at(0, 0, { speed: 1.4 }), at(15, 20, { speed: 1.4 }), at(30, 40, { speed: 1.4 })];
  const d = decide(INITIAL_TRIP_POWER, fixes, FULL, T0 + 30_000);
  assert.equal(d.state.mode, "moving");
  assert.equal(d.restart, false);
});

test("ao parar: envia na hora dizendo 'proximo em 300 s', para o servidor nao achar que sumiu", () => {
  const fixes = Array.from({ length: 13 }, (_, i) => at(i * 15, (i % 2) * 8));
  const { s } = run(INITIAL_TRIP_POWER, fixes.slice(0, 12));
  const d = decide(s, [fixes[12]], FULL, fixes[12].timestamp);
  assert.equal(d.state.mode, "still");
  assert.equal(d.upload, true);
  assert.equal(d.nextReportSeconds, 300);
  assert.equal(d.restart, true);
});
