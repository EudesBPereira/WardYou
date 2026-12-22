import test from "node:test";
import assert from "node:assert/strict";
import { composeLocaleTag } from "./localeTag.ts";

test("idioma do app + regiao do aparelho", () => {
  assert.equal(composeLocaleTag("en", "GB"), "en-GB");
  assert.equal(composeLocaleTag("pt", "pt"), "pt-PT");
  assert.equal(composeLocaleTag("pt", "BR"), "pt-BR");
  assert.equal(composeLocaleTag("es", "MX"), "es-MX");
  assert.equal(composeLocaleTag("fr-FR", "CA"), "fr-CA");
});

test("sem regiao valida, so o idioma", () => {
  assert.equal(composeLocaleTag("en", null), "en");
  assert.equal(composeLocaleTag("pt", ""), "pt");
  assert.equal(composeLocaleTag("pt", "BRA"), "pt");
  assert.equal(composeLocaleTag(undefined, undefined), "en");
});

test("en-GB formata dia/mes, en-US mes/dia", () => {
  const d = new Date(2026, 4, 12);
  const opts = { day: "2-digit", month: "2-digit" } as const;
  assert.equal(d.toLocaleDateString(composeLocaleTag("en", "GB"), opts), "12/05");
  assert.equal(d.toLocaleDateString(composeLocaleTag("en", "US"), opts), "05/12");
});
