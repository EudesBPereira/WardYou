import { test } from "node:test";
import assert from "node:assert/strict";
import { ADULT_CONTENT_SENTINEL, parseBlockedWebsites, serializeBlockedWebsites } from "./websiteList.js";

test("coluna vazia: nada bloqueado, filtro adulto desligado", () => {
  assert.deepEqual(parseBlockedWebsites(null), { domains: [], blockAdultContent: false });
  assert.deepEqual(parseBlockedWebsites(""), { domains: [], blockAdultContent: false });
});

test("o token do filtro adulto nunca aparece como dominio", () => {
  const parsed = parseBlockedWebsites(`${ADULT_CONTENT_SENTINEL},example.com,g1.com.br`);
  assert.deepEqual(parsed, { domains: ["example.com", "g1.com.br"], blockAdultContent: true });
});

test("linhas antigas (so dominios) continuam lendo igual", () => {
  assert.deepEqual(parseBlockedWebsites("example.com,,g1.com.br"), {
    domains: ["example.com", "g1.com.br"],
    blockAdultContent: false,
  });
});

test("ida e volta preserva dominios e o filtro", () => {
  const list = { domains: ["example.com"], blockAdultContent: true };
  assert.deepEqual(parseBlockedWebsites(serializeBlockedWebsites(list)), list);
});

test("so o filtro adulto ligado, sem dominios, ainda grava", () => {
  assert.equal(serializeBlockedWebsites({ domains: [], blockAdultContent: true }), ADULT_CONTENT_SENTINEL);
  assert.equal(serializeBlockedWebsites({ domains: [], blockAdultContent: false }), null);
});

test("um token reenviado como dominio nao duplica nem liga o filtro", () => {
  assert.equal(
    serializeBlockedWebsites({ domains: [ADULT_CONTENT_SENTINEL, "a.com"], blockAdultContent: false }),
    "a.com",
  );
});
