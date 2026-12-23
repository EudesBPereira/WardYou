import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectProtectionDrops,
  deviceStatusPatch,
  isQuietHour,
  isSilentNow,
  mergeProtection,
  parseStoredProtection,
  sameProtection,
  type ProtectionStatus,
} from "./protectionStatus.js";

const on: ProtectionStatus = { a11y: "running", deviceAdmin: true, usageAccess: true };

test("primeiro relato nunca alerta (nao ha estado anterior)", () => {
  assert.deepEqual(detectProtectionDrops(null, { a11y: "not_granted", deviceAdmin: false, usageAccess: false }), []);
});

test("running -> not_granted alerta uma vez; continuar desligado nao repete", () => {
  const off = { ...on, a11y: "not_granted" as const };
  assert.deepEqual(detectProtectionDrops(on, off), ["accessibility"]);
  assert.deepEqual(detectProtectionDrops(off, off), []);
});

test("running -> granted_not_running e queda 'parou' (nao 'desligou')", () => {
  assert.deepEqual(detectProtectionDrops(on, { ...on, a11y: "granted_not_running" }), ["accessibility_stopped"]);
});

test("deviceAdmin true -> false alerta; false -> false nao", () => {
  assert.deepEqual(detectProtectionDrops(on, { ...on, deviceAdmin: false }), ["device_admin"]);
  assert.deepEqual(detectProtectionDrops({ ...on, deviceAdmin: false }, { ...on, deviceAdmin: false }), []);
});

test("as duas quedas juntas geram os dois motivos", () => {
  assert.deepEqual(detectProtectionDrops(on, { a11y: "not_granted", deviceAdmin: false, usageAccess: true }), ["accessibility", "device_admin"]);
});

test("a11y 'unknown' herda o anterior: nao conta como queda nem como volta", () => {
  const merged = mergeProtection(on, { ...on, a11y: "unknown" });
  assert.equal(merged.a11y, "running");
  assert.deepEqual(detectProtectionDrops(on, merged), []);
  // anterior desconhecido -> desligado nao e transicao comprovada
  const prevUnknown: ProtectionStatus = { ...on, a11y: "unknown" };
  assert.deepEqual(detectProtectionDrops(prevUnknown, { ...on, a11y: "not_granted" }), []);
});

test("religou e desligou de novo: alerta de novo (rearma)", () => {
  const off = { ...on, a11y: "not_granted" as const };
  assert.deepEqual(detectProtectionDrops(off, on), []);
  assert.deepEqual(detectProtectionDrops(on, off), ["accessibility"]);
});

test("sameProtection e parseStoredProtection", () => {
  assert.equal(sameProtection(on, { ...on }), true);
  assert.equal(sameProtection(on, { ...on, usageAccess: false }), false);
  assert.equal(sameProtection(null, on), false);
  assert.deepEqual(parseStoredProtection({ deviceId: "d", a11y: "running", deviceAdmin: true, usageAccess: false }), {
    a11y: "running",
    deviceAdmin: true,
    usageAccess: false,
  });
  assert.equal(parseStoredProtection({ a11y: "banana" }), null);
  assert.equal(parseStoredProtection(null), null);
});

test("silencio: janela de 6 h a 7 dias; abandonada nao alerta", () => {
  const now = new Date("2026-12-06T15:00:00Z");
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
  assert.equal(isSilentNow(ago(5.9), now), false);
  assert.equal(isSilentNow(ago(6), now), true);
  assert.equal(isSilentNow(ago(24 * 7 - 1), now), true);
  assert.equal(isSilentNow(ago(24 * 7 + 1), now), false);
  assert.equal(isSilentNow(null, now), false);
});

test("madrugada (22:00-07:00) nao manda aviso de silencio", () => {
  for (const h of ["22:00", "23:59", "00:00", "03:30", "06:59"]) assert.equal(isQuietHour(h), true, h);
  for (const h of ["07:00", "12:00", "21:59"]) assert.equal(isQuietHour(h), false, h);
});

test("ficha do aparelho: servico parado grava acessibilidade DESLIGADA e renova o visto", () => {
  const now = new Date("2026-12-23T06:09:34Z");
  assert.deepEqual(deviceStatusPatch({ ...on, a11y: "granted_not_running" }, now), {
    LastSeenAt: now,
    HasUsageAccess: true,
    HasAccessibility: false,
  });
  assert.equal(deviceStatusPatch({ ...on, a11y: "not_granted" }, now).HasAccessibility, false);
  assert.equal(deviceStatusPatch(on, now).HasAccessibility, true);
});

test("ficha do aparelho: a11y 'unknown' nao mexe em HasAccessibility", () => {
  const patch = deviceStatusPatch({ ...on, a11y: "unknown", usageAccess: false }, new Date(0));
  assert.equal("HasAccessibility" in patch, false);
  assert.equal(patch.HasUsageAccess, false);
});
