import { test } from "node:test";
import assert from "node:assert/strict";
import { agoParts } from "./timeAgo.ts";

const NOW = new Date(2026, 8, 11, 22, 0, 0);
const iso = (msAgo: number) => new Date(NOW.getTime() - msAgo).toISOString();

test("sem data ou data invalida: null", () => {
  assert.equal(agoParts(null, NOW), null);
  assert.equal(agoParts("nao-e-data", NOW), null);
});

test("menos de 1 minuto: agora", () => {
  assert.deepEqual(agoParts(iso(20_000), NOW), { unit: "now", value: 0 });
});

test("minutos, horas e dias", () => {
  assert.deepEqual(agoParts(iso(3 * 60_000), NOW), { unit: "minutes", value: 3 });
  assert.deepEqual(agoParts(iso(59 * 60_000), NOW), { unit: "minutes", value: 59 });
  assert.deepEqual(agoParts(iso(2 * 3_600_000), NOW), { unit: "hours", value: 2 });
  assert.deepEqual(agoParts(iso(3 * 24 * 3_600_000), NOW), { unit: "days", value: 3 });
});

test("relogio do aparelho atrasado (data no futuro) nao vira negativo", () => {
  assert.deepEqual(agoParts(iso(-5 * 60_000), NOW), { unit: "now", value: 0 });
});
