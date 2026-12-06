import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DISCLOSURE_VERSION,
  acceptCovers,
  isDisclosureKind,
  markSynced,
  mayHaveRestrictedSettings,
  parseAccept,
  serializeAccept,
  storageKeyFor,
} from "./disclosureRules.ts";

test("aceite gravado na versao atual cobre o texto", () => {
  const raw = serializeAccept("accessibility", new Date("2026-12-06T10:00:00Z"));
  const rec = parseAccept(raw);
  assert.equal(rec?.v, DISCLOSURE_VERSION.accessibility);
  assert.equal(rec?.at, "2026-12-06T10:00:00.000Z");
  assert.equal(acceptCovers("accessibility", rec), true);
});

test("texto mais novo que o aceite: a divulgacao reaparece", () => {
  const velho = { v: DISCLOSURE_VERSION.backgroundLocation - 1, at: "2026-01-01T00:00:00.000Z" };
  assert.equal(acceptCovers("backgroundLocation", velho), false);
});

test("sem aceite, aceite corrompido ou de outro formato: nao vale", () => {
  assert.equal(acceptCovers("usageAccess", null), false);
  assert.equal(parseAccept(null), null);
  assert.equal(parseAccept(""), null);
  assert.equal(parseAccept("not json"), null);
  assert.equal(parseAccept('{"v":"1","at":2}'), null);
  assert.equal(parseAccept('{"v":1}'), null);
});

test("cada divulgacao grava em chave propria (acessibilidade nao vale pelo antifurto)", () => {
  assert.notEqual(storageKeyFor("deviceAdmin"), storageKeyFor("antifurtoDeviceAdmin"));
  assert.notEqual(storageKeyFor("accessibility"), storageKeyFor("usageAccess"));
});

test("priming e guia nao sao divulgacao (nao gravam aceite)", () => {
  assert.equal(isDisclosureKind("pushPriming"), false);
  assert.equal(isDisclosureKind("locationPriming"), false);
  assert.equal(isDisclosureKind("restrictedSettings"), false);
  assert.equal(isDisclosureKind("accessibility"), true);
});

test("configuracao restrita: so Android 13+", () => {
  assert.equal(mayHaveRestrictedSettings("android", 33), true);
  assert.equal(mayHaveRestrictedSettings("android", 34), true);
  assert.equal(mayHaveRestrictedSettings("android", 32), false);
  assert.equal(mayHaveRestrictedSettings("android", 31), false);
  assert.equal(mayHaveRestrictedSettings("ios", 33), false);
  assert.equal(mayHaveRestrictedSettings("android", "34"), true);
  assert.equal(mayHaveRestrictedSettings("android", "abc"), false);
});

test("marca de envio ao servidor: preservada no parse, ausente num aceite novo", () => {
  const rec = parseAccept(serializeAccept("deviceAdmin", new Date("2026-12-06T10:00:00Z")));
  assert.equal(rec?.s, undefined);
  const synced = parseAccept(markSynced(rec!));
  assert.equal(synced?.s, true);
  assert.equal(synced?.v, rec?.v);
  assert.equal(synced?.at, rec?.at);
  // continua cobrindo o texto: a marca nao muda o significado do aceite
  assert.equal(acceptCovers("deviceAdmin", synced), true);
  // lixo no campo nao vira "enviado"
  assert.equal(parseAccept(JSON.stringify({ v: 1, at: "x", s: "sim" }))?.s, undefined);
});
