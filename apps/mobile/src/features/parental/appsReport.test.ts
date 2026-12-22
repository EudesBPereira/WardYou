import { test } from "node:test";
import assert from "node:assert/strict";
import { appsSentRecord, canSkipAppsReport, APPS_RESEND_MS } from "./appsReport.ts";

const T = 1_800_000_000_000;

test("lista igual enviada ha pouco: pula", () => {
  assert.equal(canSkipAppsReport(appsSentRecord("46:123", T), "46:123", T + 60_000), true);
});

test("lista igual mas enviada ha mais de 24 h: reenvia (servidor pode ter perdido)", () => {
  assert.equal(canSkipAppsReport(appsSentRecord("46:123", T), "46:123", T + APPS_RESEND_MS), false);
});

test("lista mudou: envia", () => {
  assert.equal(canSkipAppsReport(appsSentRecord("46:123", T), "47:999", T + 1), false);
});

test("formato antigo, sem data: reenvia uma vez", () => {
  assert.equal(canSkipAppsReport("46:123", "46:123", T), false);
});

test("nada gravado ou relogio voltou: envia", () => {
  assert.equal(canSkipAppsReport(null, "46:123", T), false);
  assert.equal(canSkipAppsReport(appsSentRecord("46:123", T), "46:123", T - 1), false);
});
