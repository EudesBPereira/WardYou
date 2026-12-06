import { test } from "node:test";
import assert from "node:assert/strict";
import { computeFirstSteps } from "./firstSteps.ts";

const protegida = { isConnected: true, hasAccessibility: true, hasUsageAccess: true };

test("sem familia: o proximo passo e criar", () => {
  const s = computeFirstSteps({ hasFamily: false, otherMembersCount: 0, children: [] });
  assert.equal(s.next, "createFamily");
  assert.equal(s.complete, false);
});

test("familia criada, ninguem adicionado: proximo e adicionar", () => {
  const s = computeFirstSteps({ hasFamily: true, otherMembersCount: 0, children: [] });
  assert.equal(s.next, "addMember");
  assert.deepEqual(s.steps.map((x) => x.done), [true, false, false]);
});

test("crianca entrou mas o celular nao esta configurado: proximo e configurar", () => {
  const s = computeFirstSteps({
    hasFamily: true,
    otherMembersCount: 1,
    children: [{ isConnected: true, hasAccessibility: false, hasUsageAccess: true }],
  });
  assert.equal(s.next, "setupPhone");
});

test("conectada sem acessibilidade NAO conta como configurada", () => {
  const s = computeFirstSteps({
    hasFamily: true,
    otherMembersCount: 1,
    children: [{ isConnected: true, hasAccessibility: false, hasUsageAccess: false }],
  });
  assert.equal(s.complete, false);
});

test("tudo pronto: complete", () => {
  const s = computeFirstSteps({ hasFamily: true, otherMembersCount: 1, children: [protegida] });
  assert.equal(s.complete, true);
  assert.equal(s.next, null);
});
