import test from "node:test";
import assert from "node:assert/strict";
import { WORLD_CENTER, defaultMapCenter, defaultMapDelta } from "./mapCenter.ts";

test("pais conhecido usa a cidade do pais", () => {
  assert.equal(defaultMapCenter("pt").latitude, 38.7223);
  assert.equal(defaultMapCenter("US").longitude, -74.006);
});

test("desconhecido ou vazio mostra o mundo, nao um pais", () => {
  assert.deepEqual(defaultMapCenter("ZZ"), WORLD_CENTER);
  assert.deepEqual(defaultMapCenter(null), WORLD_CENTER);
  assert.equal(defaultMapDelta("ZZ"), 90);
  assert.equal(defaultMapDelta("br"), 0.09);
});

test("coordenadas validas", () => {
  for (const r of ["BR", "PT", "ES", "FR", "DE", "IT", "GB", "US", "CA", "MX", "AR", "AU", "JP", "IN"]) {
    const c = defaultMapCenter(r);
    assert.ok(Math.abs(c.latitude) <= 90 && Math.abs(c.longitude) <= 180, r);
  }
});
