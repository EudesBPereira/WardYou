import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planGeofences,
  planSignature,
  shouldRegisterGeofences,
  enterRadius,
  exitRadius,
  exitMargin,
  MAX_FENCES,
  type PlanZone,
} from "./geofencePlan.ts";

// Espelho de apps/api/src/lib/zoneRules.ts -- se o servidor mudar, este teste
// precisa quebrar para lembrar de mudar geofencePlan.ts.
const serverNextInside = (wasInside: boolean | null, distanceM: number, radiusM: number) =>
  wasInside === true ? distanceM <= radiusM + Math.max(50, radiusM * 0.2) : distanceM <= radiusM;

const zone = (over: Partial<PlanZone> = {}): PlanZone => ({
  id: "z1",
  latitude: -23.5,
  longitude: -46.6,
  radiusMeters: 200,
  isActive: true,
  memberUserIds: [],
  ...over,
});

test("duas cercas por zona: entrada menor que o raio, saida maior que raio + margem do servidor", () => {
  for (const r of [50, 100, 200, 500, 2000, 20000]) {
    const inR = enterRadius(r);
    const outR = exitRadius(r);
    // Disparo na borda da cerca de ENTRADA: o servidor tem que dizer "dentro".
    assert.equal(serverNextInside(false, inR + 5, r), true, `entrada r=${r}`);
    // Disparo na borda da cerca de SAIDA: o servidor, que estava dentro, tem que dizer "fora".
    assert.equal(serverNextInside(true, outR - 5, r), false, `saida r=${r}`);
    assert.ok(inR < r && outR > r + exitMargin(r));
  }
});

test("plano: ids, transicoes e raios para uma zona de 200 m", () => {
  const plan = planGeofences([zone()], "u1");
  assert.equal(plan.length, 2);
  assert.deepEqual(plan.map((f) => [f.id, f.transition]), [["z1|in", "enter"], ["z1|out", "exit"]]);
  assert.equal(plan[0].radius, 180); // 200 - clamp(20,10,40)
  assert.equal(plan[1].radius, 270); // 200 + max(50,40) + 20
});

test("zona restrita a outros membros nao entra; vazia vale para todos; inclusa entra", () => {
  assert.equal(planGeofences([zone({ memberUserIds: ["outro"] })], "u1").length, 0);
  assert.equal(planGeofences([zone({ memberUserIds: [] })], "u1").length, 2);
  assert.equal(planGeofences([zone({ memberUserIds: ["u1", "x"] })], "u1").length, 2);
});

test("inativa, coordenada/raio invalidos e sem usuario nao geram cerca", () => {
  assert.equal(planGeofences([zone({ isActive: false })], "u1").length, 0);
  assert.equal(planGeofences([zone({ latitude: 91 })], "u1").length, 0);
  assert.equal(planGeofences([zone({ longitude: Number.NaN })], "u1").length, 0);
  assert.equal(planGeofences([zone({ radiusMeters: 0 })], "u1").length, 0);
  assert.equal(planGeofences([zone()], null).length, 0);
});

test("zona repetida (duas familias) conta uma vez e a ordem e estavel", () => {
  const a = planGeofences([zone({ id: "b" }), zone({ id: "a" }), zone({ id: "b" })], "u1");
  const b = planGeofences([zone({ id: "a" }), zone({ id: "b" })], "u1");
  assert.equal(a.length, 4);
  assert.equal(planSignature(a), planSignature(b));
});

test("corta em 100 cercas (50 zonas), sem deixar uma zona com so metade", () => {
  const many = Array.from({ length: 80 }, (_, i) => zone({ id: `z${String(i).padStart(3, "0")}` }));
  const plan = planGeofences(many, "u1");
  assert.equal(plan.length, MAX_FENCES);
  assert.equal(plan.filter((f) => f.transition === "enter").length, 50);
  assert.equal(plan.filter((f) => f.transition === "exit").length, 50);
});

test("assinatura muda quando o centro ou o raio mudam", () => {
  const base = planSignature(planGeofences([zone()], "u1"));
  assert.notEqual(base, planSignature(planGeofences([zone({ radiusMeters: 300 })], "u1")));
  assert.notEqual(base, planSignature(planGeofences([zone({ latitude: -23.6 })], "u1")));
  assert.equal(base, planSignature(planGeofences([zone()], "u1")));
});

test("portao: so registra com sessao + consentimento + 'o tempo todo'", () => {
  const ok = { enabled: true, consentActive: true, permission: "always" as const };
  assert.equal(shouldRegisterGeofences(ok), true);
  assert.equal(shouldRegisterGeofences({ ...ok, enabled: false }), false);
  assert.equal(shouldRegisterGeofences({ ...ok, consentActive: false }), false);
  assert.equal(shouldRegisterGeofences({ ...ok, permission: "foreground" }), false);
  assert.equal(shouldRegisterGeofences({ ...ok, permission: null }), false);
});
