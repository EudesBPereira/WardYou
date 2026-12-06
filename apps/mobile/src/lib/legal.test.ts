import { test } from "node:test";
import assert from "node:assert/strict";
import { legalUrl, parseBirthYear, approxAge, roleFromInviteCode } from "./legal.ts";

test("legalUrl usa o slug do idioma e cai para ingles", () => {
  assert.equal(legalUrl("terms", "pt"), "https://wardyou.com/termos-de-uso/");
  assert.equal(legalUrl("privacy", "pt-BR"), "https://wardyou.com/politica-de-privacidade/");
  assert.equal(legalUrl("terms", "en"), "https://wardyou.com/en/terms-of-use/");
  assert.equal(legalUrl("privacy", "es"), "https://wardyou.com/es/politica-de-privacidad/");
  assert.equal(legalUrl("terms", "fr"), "https://wardyou.com/fr/conditions-d-utilisation/");
  assert.equal(legalUrl("terms", "de"), "https://wardyou.com/en/terms-of-use/");
});

test("parseBirthYear valida 4 digitos e faixa", () => {
  const now = new Date("2026-12-06T00:00:00Z");
  assert.equal(parseBirthYear("1990", now), 1990);
  assert.equal(parseBirthYear(" 2026 ", now), 2026);
  assert.equal(parseBirthYear("2027", now), null);
  assert.equal(parseBirthYear("1899", now), null);
  assert.equal(parseBirthYear("90", now), null);
  assert.equal(parseBirthYear("abcd", now), null);
});

test("approxAge", () => {
  assert.equal(approxAge(2010, new Date("2026-12-06T00:00:00Z")), 16);
});

test("roleFromInviteCode le o prefixo so em codigos de 11 caracteres", () => {
  assert.equal(roleFromInviteCode("CABCDEFGHJK"), "child");
  assert.equal(roleFromInviteCode("eabcdefghjk"), "elder");
  assert.equal(roleFromInviteCode("MABCDEFGHJK"), "member");
  assert.equal(roleFromInviteCode("GABCDEFGHJK"), "guardian");
  assert.equal(roleFromInviteCode("CABCDEFGHJ"), null); // 10 = sem papel
  assert.equal(roleFromInviteCode("XABCDEFGHJK"), null);
  assert.equal(roleFromInviteCode(null), null);
});
