import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveCapturedAt } from "./locationService.js";

const now = new Date("2026-12-21T16:00:00Z");

test("resolveCapturedAt: guarda o instante real de uma leitura antiga", () => {
  assert.equal(resolveCapturedAt("2026-12-21T15:42:00Z", now).toISOString(), "2026-12-21T15:42:00.000Z");
});

test("resolveCapturedAt: ausente, invalido, no futuro ou velho demais vira agora", () => {
  for (const at of [undefined, "ontem", "2026-12-21T16:00:01Z", "2026-12-19T16:00:00Z"]) {
    assert.equal(resolveCapturedAt(at, now), now);
  }
});
