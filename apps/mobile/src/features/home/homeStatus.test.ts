import { test } from "node:test";
import assert from "node:assert/strict";
import { computeHomeStatus, NO_SIGNAL_THRESHOLD_MS, type HomeStatusInput } from "./homeStatus.ts";

const NOW = new Date(2026, 8, 11, 22, 0, 0);
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const H = 3_600_000;

function input(over: Partial<HomeStatusInput> = {}): HomeStatusInput {
  return {
    hasFamily: true,
    myUserId: "me",
    incomingSos: [],
    members: [
      { userId: "me", name: "Eu", status: "online", lastSeenAt: ago(60_000) },
      { userId: "u1", name: "Ana", status: "online", lastSeenAt: ago(60_000) },
    ],
    children: [],
    now: NOW,
    ...over,
  };
}

test("tudo certo: ok, sem prometer seguranca, conta so os outros", () => {
  const s = computeHomeStatus(input());
  assert.equal(s.kind, "ok");
  assert.equal(s.tone, "ok");
  assert.equal(s.sharing, 1);
  assert.equal(s.total, 1);
});

test("sem familia nunca e 'ok'", () => {
  assert.equal(computeHomeStatus(input({ hasFamily: false, members: [] })).kind, "noFamily");
});

test("familia so com o proprio usuario: alone", () => {
  const s = computeHomeStatus(input({ members: [{ userId: "me", name: "Eu", status: "online", lastSeenAt: null }] }));
  assert.equal(s.kind, "alone");
});

test("todos offline recentes: nobodySharing, nao ok", () => {
  const s = computeHomeStatus(
    input({ members: [{ userId: "u1", name: "Ana", status: "offline", lastSeenAt: ago(10 * 60_000) }] }),
  );
  assert.equal(s.kind, "nobodySharing");
});

test("SOS vence tudo e traz o nome", () => {
  const s = computeHomeStatus(
    input({
      incomingSos: [{ id: "s1", triggeredByName: "Ana", triggeredAt: ago(120_000), acknowledgedAt: null }],
      children: [{ userId: "c1", fullName: "Pedro", isConnected: true, lastSeenAt: null, hasUsageAccess: false, hasAccessibility: false }],
    }),
  );
  assert.equal(s.kind, "sos");
  assert.equal(s.name, "Ana");
  assert.equal(s.tone, "danger");
  assert.equal(s.acknowledged, false);
});

test("com varios SOS, prefere o ainda sem ninguem a caminho", () => {
  const s = computeHomeStatus(
    input({
      incomingSos: [
        { id: "novo", triggeredByName: "Ana", triggeredAt: ago(60_000), acknowledgedAt: ago(30_000) },
        { id: "antigo", triggeredByName: "Leo", triggeredAt: ago(600_000), acknowledgedAt: null },
      ],
    }),
  );
  assert.equal(s.sosId, "antigo");
});

test("crianca sem acessibilidade: protecao desligada (amarelo) antes de sem sinal", () => {
  const s = computeHomeStatus(
    input({
      children: [{ userId: "c1", fullName: "Pedro", isConnected: true, lastSeenAt: ago(1000), hasUsageAccess: true, hasAccessibility: false }],
      members: [{ userId: "u1", name: "Ana", status: "offline", lastSeenAt: ago(20 * H) }],
    }),
  );
  assert.equal(s.kind, "childProtectionOff");
  assert.equal(s.name, "Pedro");
});

test("crianca com acessibilidade mas sem acesso de uso: parcial", () => {
  const s = computeHomeStatus(
    input({ children: [{ userId: "c1", fullName: "Pedro", isConnected: true, lastSeenAt: ago(1000), hasUsageAccess: false, hasAccessibility: true }] }),
  );
  assert.equal(s.kind, "childProtectionPartial");
});

test("crianca que nunca conectou: childNotSetUp", () => {
  const s = computeHomeStatus(
    input({ children: [{ userId: "c1", fullName: "Pedro", isConnected: false, lastSeenAt: null, hasUsageAccess: false, hasAccessibility: false }] }),
  );
  assert.equal(s.kind, "childNotSetUp");
});

test("membro offline ha mais que o limite: noSignal; abaixo do limite nao", () => {
  const longe = computeHomeStatus(
    input({ members: [{ userId: "u1", name: "Ana", status: "offline", lastSeenAt: ago(NO_SIGNAL_THRESHOLD_MS + 60_000) }, { userId: "u2", name: "Leo", status: "online", lastSeenAt: ago(1000) }] }),
  );
  assert.equal(longe.kind, "noSignal");
  assert.equal(longe.name, "Ana");
  const perto = computeHomeStatus(
    input({ members: [{ userId: "u1", name: "Ana", status: "offline", lastSeenAt: ago(NO_SIGNAL_THRESHOLD_MS - 60_000) }, { userId: "u2", name: "Leo", status: "online", lastSeenAt: ago(1000) }] }),
  );
  assert.equal(perto.kind, "ok");
});

test("o proprio usuario offline nao acusa 'sem sinal'", () => {
  const s = computeHomeStatus(
    input({ members: [{ userId: "me", name: "Eu", status: "offline", lastSeenAt: ago(30 * H) }, { userId: "u1", name: "Ana", status: "online", lastSeenAt: ago(1000) }] }),
  );
  assert.equal(s.kind, "ok");
});
