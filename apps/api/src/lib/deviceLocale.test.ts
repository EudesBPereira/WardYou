import test from "node:test";
import assert from "node:assert/strict";
import { encodeDeviceLocale, mergeDeviceLocale, parseDeviceLocale, pickUserZones } from "./deviceLocale.js";

test("parse: valor legado (so idioma) nao tem fuso", () => {
  assert.deepEqual(parseDeviceLocale("pt"), { language: "pt", timeZone: null });
  assert.deepEqual(parseDeviceLocale(null), { language: null, timeZone: null });
});

test("parse/encode: idioma|fuso, e fuso invalido e descartado", () => {
  assert.deepEqual(parseDeviceLocale("pt|America/Sao_Paulo"), { language: "pt", timeZone: "America/Sao_Paulo" });
  assert.deepEqual(parseDeviceLocale("en|Nope/Zone"), { language: "en", timeZone: null });
  assert.equal(encodeDeviceLocale({ language: "fr", timeZone: "Europe/Paris" }), "fr|Europe/Paris");
  assert.equal(encodeDeviceLocale({ language: "fr", timeZone: "bogus" }), "fr");
  assert.equal(encodeDeviceLocale({ language: null, timeZone: "Europe/Paris" }), "|Europe/Paris");
});

test("merge: so devolve valor quando algo mudou; preserva o que nao veio", () => {
  assert.equal(mergeDeviceLocale(null, { language: "pt", timeZone: "Europe/Lisbon" }), "pt|Europe/Lisbon");
  assert.equal(mergeDeviceLocale("pt|Europe/Lisbon", { language: "pt", timeZone: "Europe/Lisbon" }), null); // sem escrita
  assert.equal(mergeDeviceLocale("pt|Europe/Lisbon", { timeZone: "Europe/Paris" }), "pt|Europe/Paris");
  assert.equal(mergeDeviceLocale("pt|Europe/Lisbon", { language: "en" }), "en|Europe/Lisbon");
  assert.equal(mergeDeviceLocale("pt|Europe/Lisbon", { timeZone: "garbage" }), null); // invalido ignorado
  assert.equal(mergeDeviceLocale("pt", { timeZone: undefined }), null);
});

test("pickUserZones: vence o aparelho visto por ultimo que tem fuso", () => {
  const zones = pickUserZones([
    { UserId: "u1", PushLanguage: "pt|America/Sao_Paulo", LastSeenAt: new Date("2026-12-01T00:00:00Z") },
    { UserId: "u1", PushLanguage: "pt|Europe/Lisbon", LastSeenAt: new Date("2026-12-20T00:00:00Z") },
    { UserId: "u1", PushLanguage: "pt", LastSeenAt: new Date("2026-12-21T00:00:00Z") }, // sem fuso: ignora
    { UserId: "u2", PushLanguage: "en", LastSeenAt: null },
  ]);
  assert.equal(zones.get("u1"), "Europe/Lisbon");
  assert.equal(zones.has("u2"), false);
});
