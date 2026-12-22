import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MAP_CENTER, defaultMapCenter } from "./mapCenter.ts";

test("pais conhecido usa a cidade do pais", () => {
  assert.equal(defaultMapCenter("pt").latitude, 38.7223);
  assert.equal(defaultMapCenter("US").longitude, -74.006);
});

test("desconhecido ou vazio cai em Sao Paulo", () => {
  assert.deepEqual(defaultMapCenter("ZZ"), DEFAULT_MAP_CENTER);
  assert.deepEqual(defaultMapCenter(null), DEFAULT_MAP_CENTER);
});

test("coordenadas validas", () => {
  for (const r of ["BR", "PT", "ES", "FR", "DE", "IT", "GB", "US", "CA", "MX", "AR", "AU", "JP", "IN"]) {
    const c = defaultMapCenter(r);
    assert.ok(Math.abs(c.latitude) <= 90 && Math.abs(c.longitude) <= 180, r);
  }
});
