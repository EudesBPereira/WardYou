import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldRunPresenceTracking } from "./presenceTrackingRules.ts";

const BASE = {
  enabled: true,
  consentActive: true,
  permission: "always" as const,
  hasActiveTrip: false,
};

test("todos os portoes abertos: roda", () => {
  assert.equal(shouldRunPresenceTracking(BASE), true);
});

test("sessao nao pronta (mocks ou deslogado): nao roda", () => {
  assert.equal(shouldRunPresenceTracking({ ...BASE, enabled: false }), false);
});

test("membro desligou o compartilhamento: nao roda -- unico jeito de desarmar", () => {
  assert.equal(shouldRunPresenceTracking({ ...BASE, consentActive: false }), false);
});

test("permissao do SO nao e 'o tempo todo': nao roda (evita fabricar rastreamento sem entrega)", () => {
  assert.equal(shouldRunPresenceTracking({ ...BASE, permission: "foreground" }), false);
  assert.equal(shouldRunPresenceTracking({ ...BASE, permission: "denied" }), false);
});

test("permissao ainda nao lida (null): nao roda -- nao assume antes de medir", () => {
  assert.equal(shouldRunPresenceTracking({ ...BASE, permission: null }), false);
});

test("viagem ativa: pausa -- a transmissao de viagem ja cobre com folga", () => {
  assert.equal(shouldRunPresenceTracking({ ...BASE, hasActiveTrip: true }), false);
});

test("viagem termina com o resto favoravel: volta a rodar", () => {
  assert.equal(shouldRunPresenceTracking({ ...BASE, hasActiveTrip: false }), true);
});
